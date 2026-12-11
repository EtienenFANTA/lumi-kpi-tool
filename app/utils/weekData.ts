// Lecture, fusion et envoi d'une semaine de saisie.
// Règle de base : une valeur vide n'écrase jamais une valeur déjà enregistrée.

export type Details = Record<string, any[]>;

export interface Semaine {
  valeurs: Record<string, number | null>;
  commentaires: Record<string, string>;
  details: Details;
  commentaireGeneral: string;
}

// Les commentaires par KPI sont rangés avec les détails (pas de colonne dédiée dans n8n)
const CLE_COMMENTAIRES = '_commentaires';

const estRemplie = (ligne: any): boolean =>
  Object.entries(ligne ?? {}).some(
    ([champ, v]) => champ !== 'id' && typeof v === 'string' && v.trim() !== ''
  );

const aDuContenu = (liste?: any[]): boolean => Array.isArray(liste) && liste.some(estRemplie);

/** Convertit la ligne renvoyée par n8n. Retourne null si la semaine n'a jamais été saisie. */
export function lireSemaineServeur(saisie: any, codes: string[]): Semaine | null {
  if (!saisie) return null;

  // n8n renvoie "details" (objet) ; on accepte aussi "details_json" (texte)
  let brut: any = saisie.details ?? saisie.details_json ?? {};
  if (typeof brut === 'string') {
    // Un contenu illisible doit provoquer une erreur, surtout pas un écran vide
    brut = brut.trim() ? JSON.parse(brut) : {};
  }
  const { [CLE_COMMENTAIRES]: commentaires, ...details } = brut ?? {};

  return {
    valeurs: Object.fromEntries(codes.map((c) => [c, saisie[c] ?? null])),
    commentaires: commentaires ?? {},
    details,
    commentaireGeneral: saisie.commentaire_general ?? '',
  };
}

/** Ce qui est saisi à l'écran passe devant, sauf quand c'est vide. */
export function fusionner(serveur: Semaine | null, local: Semaine): Semaine {
  if (!serveur) return local;

  const valeurs = { ...serveur.valeurs };
  for (const [c, v] of Object.entries(local.valeurs)) {
    if (v !== null && v !== undefined) valeurs[c] = v;
  }

  const commentaires = { ...serveur.commentaires };
  for (const [c, texte] of Object.entries(local.commentaires)) {
    if (texte?.trim()) commentaires[c] = texte;
  }

  const details = { ...serveur.details };
  for (const [c, liste] of Object.entries(local.details)) {
    if (aDuContenu(liste) || !aDuContenu(details[c])) details[c] = liste;
  }

  return {
    valeurs,
    commentaires,
    details,
    commentaireGeneral: local.commentaireGeneral || serveur.commentaireGeneral,
  };
}

/** Champs envoyés à n8n. */
export function construireEnvoi(semaine: Semaine) {
  const { appels, rdv_pris } = semaine.valeurs;
  const conversion =
    typeof appels === 'number' && appels > 0 && typeof rdv_pris === 'number'
      ? Math.round((rdv_pris / appels) * 100)
      : semaine.valeurs.conversion ?? null;

  const details: Record<string, unknown> = {};
  for (const [c, liste] of Object.entries(semaine.details)) {
    const valeur = semaine.valeurs[c];
    // Autant de détails que la valeur saisie ; une clé sans compteur est conservée telle quelle
    const limite = typeof valeur === 'number' && c !== 'appels' ? valeur : liste?.length ?? 0;
    const gardes = (liste ?? []).slice(0, limite).filter(estRemplie);
    if (gardes.length > 0) details[c] = gardes;
  }

  const commentaires = Object.fromEntries(
    Object.entries(semaine.commentaires).filter(([, texte]) => texte?.trim())
  );
  if (Object.keys(commentaires).length > 0) details[CLE_COMMENTAIRES] = commentaires;

  return {
    ...semaine.valeurs,
    conversion,
    commentaire_general: semaine.commentaireGeneral || null,
    details_json: Object.keys(details).length > 0 ? JSON.stringify(details) : null,
  };
}

/** Un brouillon local ne compte que s'il est plus récent que la donnée enregistrée. */
export function brouillonValide(brouillonLe?: string, enregistreLe?: string): boolean {
  if (!enregistreLe) return true;
  if (!brouillonLe) return false;
  return new Date(brouillonLe).getTime() > new Date(enregistreLe).getTime();
}

// Champs affichés sur la synthèse, dans l'ordre de lecture
const CHAMPS_DETAIL: Record<string, string[]> = {
  rdv_pris: ['entreprise', 'contact'],
  rdv_faits: ['entreprise', 'contact'],
  rdv_df: ['entreprise', 'contact'],
  prez: ['entreprise', 'candidat'],
  ref: ['entreprise', 'contact', 'candidat'],
  besoins: ['entreprise', 'profilRecherche'],
  signatures: ['entreprise', 'contactClient', 'consultant'],
};

export interface ResumeKPI {
  code: string;
  lignes: string[][];
  manquants: number;
  commentaire: string;
}

/** Détails et commentaires d'une semaine, KPI par KPI, pour la synthèse. */
export function resumeDetails(semaine: Semaine, codes: string[]): ResumeKPI[] {
  return codes
    .map((code) => {
      const champs = CHAMPS_DETAIL[code];
      const nombre = champs ? semaine.valeurs[code] ?? 0 : 0;
      const lignes = champs
        ? (semaine.details[code] ?? [])
            .slice(0, nombre)
            .map((d) => champs.map((c) => String(d?.[c] ?? '').trim()).filter(Boolean))
            .filter((l) => l.length > 0)
        : [];
      return {
        code,
        lignes,
        manquants: Math.max(0, nombre - lignes.length),
        commentaire: semaine.commentaires[code]?.trim() ?? '',
      };
    })
    .filter((r) => r.lignes.length > 0 || r.manquants > 0 || r.commentaire);
}

// Guillemets doublés ; un texte commençant par = + - @ est neutralisé pour qu'Excel ne l'exécute pas
const cellule = (v: unknown): string => {
  let texte = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(texte)) texte = `'${texte}`;
  return `"${texte.replace(/"/g, '""')}"`;
};

export interface LigneExport {
  semaine: number;
  dates: string;
  saisie: any;
}

/** CSV (séparateur ";" pour Excel en français) : une ligne par semaine saisie. */
export function construireCsv(
  personne: string,
  annee: number,
  lignes: LigneExport[],
  kpis: { code: string; libelle: string }[]
): string {
  // Doublons de semaine : on garde l'enregistrement le plus récent
  const parSemaine = new Map<number, LigneExport>();
  for (const l of lignes) {
    if (!l.saisie) continue;
    const gardee = parSemaine.get(l.semaine);
    if (!gardee || String(l.saisie.modifie_le ?? '') >= String(gardee.saisie.modifie_le ?? '')) {
      parSemaine.set(l.semaine, l);
    }
  }

  const codes = kpis.map((k) => k.code);
  const avecDetail = kpis.filter((k) => CHAMPS_DETAIL[k.code]);
  const entetes = [
    'Commercial', 'Année', 'Semaine', 'Dates',
    ...kpis.map((k) => k.libelle),
    ...avecDetail.map((k) => `${k.libelle} - détail`),
    ...kpis.map((k) => `${k.libelle} - commentaire`),
    'Commentaire général',
  ];

  const corps = [...parSemaine.values()]
    .sort((a, b) => a.semaine - b.semaine)
    .map((l) => {
      const s = lireSemaineServeur(l.saisie, codes)!;
      const resume = resumeDetails(s, codes);
      return [
        personne, annee, l.semaine, l.dates,
        ...codes.map((c) => s.valeurs[c]),
        ...avecDetail.map((k) =>
          (resume.find((r) => r.code === k.code)?.lignes ?? []).map((x) => x.join(' - ')).join(' | ')
        ),
        ...codes.map((c) => s.commentaires[c]),
        s.commentaireGeneral,
      ];
    });

  return [entetes, ...corps].map((r) => r.map(cellule).join(';')).join('\r\n');
}
