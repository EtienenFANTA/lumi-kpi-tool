'use client';

import { Suspense, useEffect, useState, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import KPICard from '../components/KPICard';
import WeekSelector from '../components/WeekSelector';
import { KPI_LIST, DEFAULT_OBJECTIFS, Saisie, KPICode } from '../types/kpi';
import { getCurrentWeek } from '../utils/weekCalculator';
import { chargerSemaine, postApi } from '../utils/api';
import { lireSemaineServeur, fusionner, construireEnvoi, brouillonValide, Semaine } from '../utils/weekData';

const CODES = KPI_LIST.map((kpi) => kpi.code);

// Format de l'écran -> format de calcul
const versSemaine = (saisies: Saisie[], details: Record<string, any[]>, commentaireGeneral: string): Semaine => ({
  valeurs: Object.fromEntries(saisies.map((s) => [s.kpi, s.valeur])),
  commentaires: Object.fromEntries(saisies.map((s) => [s.kpi, s.commentaire])),
  details,
  commentaireGeneral,
});

// Format de calcul -> lignes de l'écran
const versSaisies = (semaine: Semaine | null): Saisie[] =>
  KPI_LIST.map((kpi) => ({
    kpi: kpi.code,
    valeur: semaine?.valeurs[kpi.code] ?? null,
    commentaire: semaine?.commentaires[kpi.code] ?? '',
  }));

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [profileName, setProfileName] = useState<string>('');
  const [saisies, setSaisies] = useState<Saisie[]>([]);
  const [details, setDetails] = useState<Record<string, any[]>>({});
  const [currentWeek, setCurrentWeek] = useState({ year: 2026, week: 43 });

  const hasUnsavedChanges = useRef(false); // Saisie non encore enregistrée
  const demandeEnCours = useRef(0); // Pour ignorer la réponse d'une semaine déjà quittée
  const commentaireGeneral = useRef('');
  const [etat, setEtat] = useState<'chargement' | 'pret' | 'erreur'>('chargement');

  // ===== INDICATEUR DE STATUT (T-054) =====
  type SaveStatus = 'idle' | 'draft' | 'saving' | 'saved' | 'error';
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  useEffect(() => {
    const savedProfile = localStorage.getItem('selectedProfile');
    if (!savedProfile) {
      router.push('/');
      return;
    }

    setProfileName(savedProfile);

    // Récupérer les paramètres d'URL ou utiliser la semaine actuelle
    const yearParam = searchParams.get('year');
    const weekParam = searchParams.get('week');

    let targetWeek;
    if (yearParam && weekParam) {
      targetWeek = {
        year: parseInt(yearParam),
        week: parseInt(weekParam)
      };
    } else {
      targetWeek = getCurrentWeek();
    }

    setCurrentWeek(targetWeek);
    loadWeekData(savedProfile, targetWeek.year, targetWeek.week);
  }, [router, searchParams]);

  // Prévenir avant de fermer l'onglet si la saisie n'est pas enregistrée
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // ===== RAFRAÎCHIR LE BADGE "il y a X min" (T-054) =====
  useEffect(() => {
    if (saveStatus === 'saved' && lastSavedAt) {
      const interval = setInterval(() => {
        // Forcer un re-render pour mettre à jour le texte "il y a X min"
        setLastSavedAt(new Date(lastSavedAt));
      }, 60000); // Toutes les minutes

      return () => clearInterval(interval);
    }
  }, [saveStatus, lastSavedAt]);

  // ===== FONCTIONS DE GESTION DU LOCALSTORAGE (T-052) =====

  /**
   * Génère la clé unique pour le localStorage
   * Format : draft_Pierre_2026_S43
   */
  const getDraftKey = (profile: string, year: number, week: number): string => {
    return `draft_${profile}_${year}_S${week}`;
  };

  /**
   * Sauvegarde le brouillon dans localStorage
   */
  const saveDraftToLocalStorage = (saisiesData: Saisie[], detailsData: Record<string, any[]>) => {
    try {
      const key = getDraftKey(profileName, currentWeek.year, currentWeek.week);
      const draft = {
        saisies: saisiesData,
        details: detailsData,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(key, JSON.stringify(draft));
      console.log('💾 Brouillon sauvegardé localement:', key);

      // 🎨 Mettre à jour le statut visuel (T-054)
      setSaveStatus('draft');
    } catch (error) {
      console.error('Erreur sauvegarde localStorage:', error);
    }
  };

  /**
   * Charge le brouillon depuis localStorage
   * Retourne null si pas de brouillon
   */
  const loadDraftFromLocalStorage = (profile: string, year: number, week: number) => {
    try {
      const key = getDraftKey(profile, year, week);
      const stored = localStorage.getItem(key);
      if (stored) {
        const draft = JSON.parse(stored);
        console.log('📂 Brouillon chargé depuis localStorage:', key, draft.savedAt);
        return draft;
      }
    } catch (error) {
      console.error('Erreur chargement localStorage:', error);
    }
    return null;
  };

  /**
   * Supprime le brouillon après sauvegarde réussie vers N8N
   */
  const clearDraftFromLocalStorage = () => {
    try {
      const key = getDraftKey(profileName, currentWeek.year, currentWeek.week);
      localStorage.removeItem(key);
      console.log('🗑️ Brouillon supprimé après sauvegarde N8N:', key);
    } catch (error) {
      console.error('Erreur suppression localStorage:', error);
    }
  };

  // ===== FIN FONCTIONS LOCALSTORAGE =====

  const loadWeekData = async (profile: string, year: number, week: number) => {
    const demande = ++demandeEnCours.current;
    setEtat('chargement');
    setSaisies([]);
    setDetails({});
    setSaveStatus('idle');
    hasUnsavedChanges.current = false;

    try {
      const { saisie } = await chargerSemaine(profile, year, week);
      if (demande !== demandeEnCours.current) return;

      const serveur = lireSemaineServeur(saisie, CODES);
      let semaine = serveur;

      const draft = loadDraftFromLocalStorage(profile, year, week);
      if (draft && brouillonValide(draft.savedAt, saisie?.modifie_le)) {
        semaine = fusionner(serveur, versSemaine(draft.saisies, draft.details || {}, ''));
        hasUnsavedChanges.current = true;
        setSaveStatus('draft');
      }

      commentaireGeneral.current = semaine?.commentaireGeneral ?? '';
      setSaisies(versSaisies(semaine));
      setDetails(semaine?.details ?? {});
      setEtat('pret');
    } catch (error) {
      if (demande !== demandeEnCours.current) return;
      console.error('Erreur chargement semaine:', error);
      setEtat('erreur');
    }
  };

  const handleChangeProfile = () => {
    localStorage.removeItem('selectedProfile');
    router.push('/');
  };

  const handleWeekChange = (year: number, week: number) => {
    setCurrentWeek({ year, week });
    loadWeekData(profileName, year, week);
  };

  const handleSaisieChange = (kpiCode: KPICode, newSaisie: Saisie) => {
    // Ajouter l'info "modifié par" et "modifié le"
    const enrichedSaisie = {
      ...newSaisie,
      modifiePar: profileName,
      modifieLe: new Date(),
    };

    const updatedSaisies = saisies.map((s) =>
      s.kpi === kpiCode ? enrichedSaisie : s
    );

    // Calculer la conversion si nécessaire
    const appels = updatedSaisies.find((s) => s.kpi === 'appels')?.valeur;
    const rdvPris = updatedSaisies.find((s) => s.kpi === 'rdv_pris')?.valeur;

    if (appels !== null && appels !== undefined && rdvPris !== null && rdvPris !== undefined && appels > 0) {
      const conversion = Math.round((rdvPris / appels) * 100);
      const conversionSaisie = updatedSaisies.find((s) => s.kpi === 'conversion');
      if (conversionSaisie) {
        conversionSaisie.valeur = conversion;
        conversionSaisie.modifiePar = profileName;
        conversionSaisie.modifieLe = new Date();
      }
    } else {
      const conversionSaisie = updatedSaisies.find((s) => s.kpi === 'conversion');
      if (conversionSaisie) {
        conversionSaisie.valeur = null;
      }
    }

    setSaisies(updatedSaisies);

    // 💾 SAUVEGARDE LOCALE INSTANTANÉE (T-052)
    saveDraftToLocalStorage(updatedSaisies, details);
    hasUnsavedChanges.current = true;
  };

  const handleDetailsChange = (kpiCode: KPICode, newDetails: any[]) => {
    const updatedDetails = {
      ...details,
      [kpiCode]: newDetails,
    };
    setDetails(updatedDetails);

    // 💾 SAUVEGARDE LOCALE INSTANTANÉE (T-052)
    saveDraftToLocalStorage(saisies, updatedDetails);
    hasUnsavedChanges.current = true;
  };

  const getObjectif = (kpiCode: KPICode): number | null => {
    const objectif = DEFAULT_OBJECTIFS.find(
      (o) => o.personne === profileName && o.kpi === kpiCode
    );
    return objectif?.valeur ?? null;
  };

  // ===== ENREGISTREMENT =====

  /** Retourne null si l'enregistrement a réussi, sinon le message d'erreur. */
  const saveToN8N = async (): Promise<string | null> => {
    setSaveStatus('saving');

    try {
      // Relire juste avant d'écrire : des champs vides n'écrasent pas ce qui existe déjà
      const { saisie } = await chargerSemaine(profileName, currentWeek.year, currentWeek.week);
      const semaine = fusionner(
        lireSemaineServeur(saisie, CODES),
        versSemaine(saisies, details, commentaireGeneral.current)
      );

      const response = await postApi('/api/enregistrer-semaine', {
        annee: currentWeek.year,
        semaine: currentWeek.week,
        personne: profileName,
        env: 'test',
        modifie_par: profileName,
        ...construireEnvoi(semaine),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || `Erreur ${response.status}`);
      }

      clearDraftFromLocalStorage();
      hasUnsavedChanges.current = false;
      setSaveStatus('saved');
      setLastSavedAt(new Date());
      return null;
    } catch (error) {
      console.error('❌ Erreur sauvegarde:', error);
      setSaveStatus('error');
      return error instanceof Error ? error.message : 'Erreur inconnue';
    }
  };

  const handleSave = async () => {
    // ⚠️ VALIDATION NON BLOQUANTE (T-055)
    // Vérifier si des KPI sont manquants, mais NE PAS bloquer l'enregistrement
    const kpisObligatoires = KPI_LIST.filter(kpi => kpi.hasObjectif && !kpi.calcule);
    const kpisManquants = kpisObligatoires.filter(kpi => {
      const saisie = saisies.find(s => s.kpi === kpi.code);
      return saisie?.valeur === null || saisie?.valeur === undefined;
    });

    if (kpisManquants.length > 0) {
      // Avertissement NON bloquant : demander confirmation
      const listeManquants = kpisManquants.map(kpi => `• ${kpi.libelle}`).join('\n');
      const confirmer = confirm(
        `⚠️ Attention : ${kpisManquants.length} KPI manquant(s) :\n\n${listeManquants}\n\nVoulez-vous enregistrer quand même ?`
      );

      if (!confirmer) {
        return; // L'utilisateur annule
      }
    }

    // Sauvegarder vers N8N (même si incomplet)
    const erreur = await saveToN8N();

    if (erreur === null) {
      // Afficher la semaine qui vient d'être enregistrée (et non la semaine en cours)
      router.push(`/visualisation?year=${currentWeek.year}&week=${currentWeek.week}`);
    } else {
      alert(`❌ Votre semaine N'EST PAS enregistrée.\n\nVotre saisie reste gardée sur cet appareil : réessayez dans quelques minutes.\n\nDétail : ${erreur}`);
    }
  };

  // ===== COMPOSANT BADGE DE STATUT (T-054) =====
  const SaveStatusBadge = () => {
    const getTimeAgo = (date: Date): string => {
      const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
      if (seconds < 60) return 'il y a quelques secondes';
      const minutes = Math.floor(seconds / 60);
      if (minutes === 1) return 'il y a 1 minute';
      if (minutes < 60) return `il y a ${minutes} minutes`;
      const hours = Math.floor(minutes / 60);
      if (hours === 1) return 'il y a 1 heure';
      return `il y a ${hours} heures`;
    };

    const badges = {
      idle: null,
      draft: (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-100 text-gray-700 rounded-full text-sm">
          <span className="text-base">💾</span>
          <span>Brouillon sauvegardé</span>
        </div>
      ),
      saving: (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gvert/15 text-black rounded-full text-sm animate-pulse">
          <span className="text-base">⏳</span>
          <span>Enregistrement en cours...</span>
        </div>
      ),
      saved: (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gvert/20 text-black rounded-full text-sm">
          <span className="text-base">✅</span>
          <span>
            Enregistré {lastSavedAt ? getTimeAgo(lastSavedAt) : ''}
          </span>
        </div>
      ),
      error: (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-red-100 text-red-700 rounded-full text-sm">
          <span className="text-base">❌</span>
          <span>Erreur - données en local</span>
        </div>
      ),
    };

    return badges[saveStatus];
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <div className="max-w-7xl mx-auto px-4 py-6">
        {/* Header */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-gray-900">
                  Ma semaine
                </h1>
                <p className="text-gray-600 mt-1">{profileName}</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                {/* Badge de statut de sauvegarde (T-054) */}
                <SaveStatusBadge />
                <button
                  onClick={() => router.push(`/visualisation?year=${currentWeek.year}&week=${currentWeek.week}`)}
                  className="px-4 py-2 bg-white border border-gray-300 text-gray-800 font-medium rounded-lg hover:bg-gray-100"
                >
                  Synthèse et export
                </button>
                <button
                  onClick={handleChangeProfile}
                  className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
                >
                  Changer de profil
                </button>
              </div>
            </div>

            {/* Sélecteur de semaine */}
            <div className="flex justify-center">
              <WeekSelector
                year={currentWeek.year}
                week={currentWeek.week}
                onChange={handleWeekChange}
              />
            </div>
          </div>
        </div>

        {etat === 'chargement' && (
          <p className="text-center text-gray-600 py-12">Chargement de la semaine…</p>
        )}
        {etat === 'erreur' && (
          <div className="bg-red-50 border-2 border-red-300 text-red-800 rounded-lg p-6 text-center mb-6">
            <p className="font-semibold">Impossible de charger cette semaine.</p>
            <p className="text-sm mt-1">Vos données ne sont pas perdues. La saisie est bloquée pour ne rien écraser.</p>
            <button
              onClick={() => loadWeekData(profileName, currentWeek.year, currentWeek.week)}
              className="mt-3 px-4 py-2 bg-red-700 text-white rounded-lg"
            >
              Réessayer
            </button>
          </div>
        )}

        {/* Grille des KPI - Responsive */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6 items-start">
          {KPI_LIST.map((kpi) => {
            const saisie = saisies.find((s) => s.kpi === kpi.code);
            if (!saisie) return null;

            return (
              <KPICard
                key={kpi.code}
                kpi={kpi}
                saisie={saisie}
                objectif={getObjectif(kpi.code)}
                details={details[kpi.code] || []}
                onChange={(newSaisie) => handleSaisieChange(kpi.code, newSaisie)}
                onDetailsChange={(newDetails) => handleDetailsChange(kpi.code, newDetails)}
              />
            );
          })}
        </div>

        {/* Bouton de sauvegarde fixe en bas */}
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 p-4 shadow-lg">
          <div className="max-w-7xl mx-auto">
            <button
              onClick={handleSave}
              disabled={etat !== 'pret' || saveStatus === 'saving'}
              className="w-full bg-gray-900 text-white py-3 px-6 rounded-lg font-semibold hover:bg-gray-700 transition-colors shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Enregistrer ma semaine
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={
      <div className="h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gvert mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    }>
      <DashboardContent />
    </Suspense>
  );
}
