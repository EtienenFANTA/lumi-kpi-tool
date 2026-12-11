'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KPI_LIST, DEFAULT_OBJECTIFS, KPICode } from '../types/kpi';
import { getCurrentWeek, getWeekFromDate, libelleDates } from '../utils/weekCalculator';
import WeekSelector from '../components/WeekSelector';
import { chargerSemaine } from '../utils/api';
import { lireSemaineServeur, resumeDetails, construireCsv, LigneExport, ResumeKPI } from '../utils/weekData';

interface KPIData {
  code: KPICode;
  label: string;
  valeur: number | null;
  objectif: number | null;
  pourcentage: number | null;
  couleur: string;
  message: string;
}

export default function Visualisation() {
  const router = useRouter();
  const [profileName, setProfileName] = useState<string>('');
  const [currentWeek, setCurrentWeek] = useState({ year: 2026, week: 43 });
  const [kpiData, setKpiData] = useState<KPIData[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState(false);
  const [resume, setResume] = useState<ResumeKPI[]>([]);
  const [exportEnCours, setExportEnCours] = useState(false);

  useEffect(() => {
    const savedProfile = localStorage.getItem('selectedProfile');
    if (!savedProfile) {
      router.push('/');
      return;
    }

    setProfileName(savedProfile);
    const params = new URLSearchParams(window.location.search);
    const cible = params.get('year') && params.get('week')
      ? { year: Number(params.get('year')), week: Number(params.get('week')) }
      : getCurrentWeek();
    setCurrentWeek(cible);

    loadVisualisationData(savedProfile, cible.year, cible.week);
  }, [router]);

  const loadVisualisationData = async (profile: string, year: number, week: number) => {
    setErreur(false);
    try {
      const data = await chargerSemaine(profile, year, week);
      const objectifDe = (code: KPICode): number | null =>
        data.objectifs?.[code] ??
        DEFAULT_OBJECTIFS.find((o) => o.personne === profile && o.kpi === code)?.valeur ??
        null;

        const codes = KPI_LIST.map((kpi) => kpi.code);
        const semaine = lireSemaineServeur(data.saisie, codes);
        setResume(semaine ? resumeDetails(semaine, codes) : []);

        if (data.saisie) {
          const kpiDataArray: KPIData[] = KPI_LIST.filter(kpi => kpi.code !== 'conversion').map((kpi) => {
            const valeur = data.saisie[kpi.code] ?? null;
            const objectif = objectifDe(kpi.code);

            let pourcentage: number | null = null;
            let couleur = 'gray';
            let message = 'Non renseigné';

            if (valeur !== null && objectif !== null && objectif > 0) {
              pourcentage = Math.round((valeur / objectif) * 100);

              if (pourcentage >= 100) {
                couleur = 'green';
                message = 'Atteint';
              } else if (pourcentage >= 75) {
                couleur = 'lightgreen';
                message = 'Proche';
              } else if (pourcentage >= 50) {
                couleur = 'orange';
                message = 'Moyen';
              } else {
                couleur = 'red';
                message = 'En retard';
              }
            }

            return {
              code: kpi.code,
              label: kpi.libelle,
              valeur,
              objectif,
              pourcentage,
              couleur,
              message
            };
          });

          setKpiData(kpiDataArray);
        } else {
          // Pas de saisie pour cette semaine, afficher les KPI vides avec objectifs
          const kpiDataArray: KPIData[] = KPI_LIST.filter(kpi => kpi.code !== 'conversion').map((kpi) => {
            const objectif = objectifDe(kpi.code);

            return {
              code: kpi.code,
              label: kpi.libelle,
              valeur: null,
              objectif,
              pourcentage: null,
              couleur: 'gray',
              message: 'Non renseigné'
            };
          });

          setKpiData(kpiDataArray);
        }
    } catch (error) {
      console.error('Erreur chargement visualisation:', error);
      setKpiData([]);
      setResume([]);
      setErreur(true);
    } finally {
      setLoading(false);
    }
  };

  const handleRetourSaisie = () => {
    router.push(`/dashboard?year=${currentWeek.year}&week=${currentWeek.week}`);
  };

  const handleExport = async () => {
    setExportEnCours(true);
    try {
      const annee = currentWeek.year;
      const nombre = getWeekFromDate(new Date(annee, 11, 28)).week; // 52 ou 53
      const lignes: LigneExport[] = [];
      // Par petits paquets pour ne pas saturer n8n
      for (let debut = 1; debut <= nombre; debut += 4) {
        const paquet = Array.from({ length: Math.min(4, nombre - debut + 1) }, (_, i) => debut + i);
        lignes.push(
          ...(await Promise.all(
            paquet.map(async (semaine) => ({
              semaine,
              dates: libelleDates(annee, semaine),
              saisie: (await chargerSemaine(profileName, annee, semaine)).saisie,
            }))
          ))
        );
      }
      if (!lignes.some((l) => l.saisie)) {
        alert(`Aucune donnée saisie par ${profileName} en ${annee}.`);
        return;
      }
      // Le préfixe BOM permet à Excel d'afficher les accents
      const contenu = '\uFEFF' + construireCsv(profileName, annee, lignes, KPI_LIST);
      const lien = document.createElement('a');
      lien.href = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
      lien.download = `KPI_${profileName}_${annee}.csv`;
      lien.click();
      URL.revokeObjectURL(lien.href);
    } catch (error) {
      console.error('Erreur export CSV:', error);
      // Jamais de fichier incomplet : en cas d'échec on ne télécharge rien
      alert("L'export a échoué, aucun fichier n'a été créé. Réessayez dans un instant.");
    } finally {
      setExportEnCours(false);
    }
  };

  const handleChangeProfile = () => {
    localStorage.removeItem('selectedProfile');
    router.push('/');
  };

  const handleWeekChange = (year: number, week: number) => {
    setCurrentWeek({ year, week });
    setLoading(true);
    loadVisualisationData(profileName, year, week);
  };

  const ACCENTS: Record<string, { bord: string; barre: string }> = {
    green: { bord: 'border-t-gvert', barre: 'bg-gvert' },
    lightgreen: { bord: 'border-t-gvert-clair', barre: 'bg-gvert-clair' },
    orange: { bord: 'border-t-gorange', barre: 'bg-gorange' },
    red: { bord: 'border-t-red-400', barre: 'bg-red-400' },
    gray: { bord: 'border-t-gray-300', barre: 'bg-gray-300' },
  };

  if (loading) {
    return (
      <div className="h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gvert mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    );
  }

  // Calculs pour le message
  const kpisAvecObjectif = kpiData.filter(k => k.objectif !== null && k.valeur !== null);
  const kpisAtteints = kpisAvecObjectif.filter(k => k.pourcentage && k.pourcentage >= 100);
  const pourcentageAtteints = kpisAvecObjectif.length > 0
    ? Math.round((kpisAtteints.length / kpisAvecObjectif.length) * 100)
    : 0;

  let message = '';
  let accent = 'border-l-red-400';

  if (kpisAvecObjectif.length === 0) {
    message = 'Rien de saisi pour cette semaine';
    accent = 'border-l-gray-300';
  } else if (pourcentageAtteints >= 100) {
    message = 'Bravo ! Si tu continues comme ça, les résultats commerciaux vont arriver';
    accent = 'border-l-gvert';
  } else if (pourcentageAtteints >= 81) {
    message = 'Super semaine, on continue !';
    accent = 'border-l-gvert';
  } else if (pourcentageAtteints >= 50) {
    message = 'Bonne semaine, juste quelques petites choses à améliorer';
    accent = 'border-l-gorange';
  } else {
    message = 'Il faut améliorer certains KPI pas atteints cette semaine';
  }

  return (
    <div className="flex-1 bg-gray-50 flex flex-col">
      {/* Header compact */}
      <div className="flex-shrink-0 px-4 py-3 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h1 className="text-xl font-bold text-gray-900">
                Synthèse de {profileName}
              </h1>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleRetourSaisie}
                className="px-4 py-2 text-sm font-medium bg-gray-900 text-white rounded-lg hover:bg-gray-700"
              >
                Modifier
              </button>
              <button
                onClick={handleChangeProfile}
                className="px-4 py-2 text-sm border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-100"
              >
                Profil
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

      {/* Contenu principal - scrollable si nécessaire */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto px-4 py-3 space-y-3">

          {erreur && (
            <div className="bg-red-50 border-2 border-red-300 text-red-800 rounded-lg p-4 text-center font-semibold">
              Impossible de charger cette semaine. Vos données ne sont pas perdues : rechargez la page.
            </div>
          )}

          <div className="flex justify-end">
            <button
              onClick={handleExport}
              disabled={exportEnCours}
              className="w-full sm:w-auto px-4 py-2 text-sm font-medium bg-white border border-gray-300 text-gray-800 rounded-lg hover:bg-gray-100 disabled:opacity-60"
            >
              {exportEnCours ? 'Préparation du fichier…' : `Exporter l'année ${currentWeek.year} (CSV)`}
            </button>
          </div>

          {/* Message d'encouragement EN HAUT */}
          <div hidden={erreur} className={`bg-white border border-gray-200 border-l-4 ${accent} rounded-lg px-4 py-3`}>
            <div className="font-semibold text-gray-900">{message}</div>
            <div className="text-sm text-gray-600">
              {kpisAtteints.length} objectif(s) atteint(s) sur {kpisAvecObjectif.length}
            </div>
          </div>

          {/* Grille compacte des KPI - 4 colonnes */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {kpiData.map((kpi) => (
              <div key={kpi.code} className={`bg-white rounded-lg border border-gray-200 border-t-4 ${ACCENTS[kpi.couleur].bord}`}>
                <div className="px-3 pt-2">
                  <div className="font-semibold text-sm text-gray-800">{kpi.label}</div>
                </div>

                {/* Corps compact */}
                <div className="p-2">
                  {/* Valeurs */}
                  <div className="flex justify-between items-center mb-2">
                    <div>
                      <div className="text-xs text-gray-500">Réalisé</div>
                      <div className="text-2xl font-bold text-gray-900">
                        {kpi.valeur ?? '-'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-gray-500">Obj.</div>
                      <div className="text-lg font-semibold text-gray-600">
                        {kpi.objectif ?? '-'}
                      </div>
                    </div>
                  </div>

                  {/* Barre de progression compacte */}
                  {kpi.pourcentage !== null && (
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-gray-500">{kpi.message}</span>
                        <span className="font-bold">{kpi.pourcentage}%</span>
                      </div>
                      <div className="w-full bg-gray-100 rounded-full h-1.5">
                        <div
                          className={`h-1.5 rounded-full ${ACCENTS[kpi.couleur].barre}`}
                          style={{ width: `${Math.min(kpi.pourcentage, 100)}%` }}
                        ></div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Détail : avec qui, quelle entreprise, commentaires */}
          {resume.length > 0 && (
            <section className="pt-3">
              <h2 className="text-lg font-bold text-gray-900 mb-2">Le détail de la semaine</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                {resume.map((r) => (
                  <div key={r.code} className="bg-white rounded-lg border border-gray-200 p-4">
                    <h3 className="font-semibold text-gray-900 border-b-2 border-gvert/40 pb-1 mb-2">
                      {KPI_LIST.find((k) => k.code === r.code)?.libelle}
                    </h3>
                    <ul className="space-y-1">
                      {r.lignes.map((ligne, i) => (
                        <li key={i} className="text-sm text-gray-800 break-words">
                          <span className="font-medium">{ligne[0]}</span>
                          {ligne.length > 1 && <span className="text-gray-600"> — {ligne.slice(1).join(' — ')}</span>}
                        </li>
                      ))}
                    </ul>
                    {r.manquants > 0 && (
                      <p className="text-sm text-gray-500 italic mt-1">{r.manquants} non détaillé(s)</p>
                    )}
                    {r.commentaire && (
                      <p className="text-sm text-gray-700 bg-gray-50 rounded p-2 mt-2 whitespace-pre-wrap break-words">
                        {r.commentaire}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
