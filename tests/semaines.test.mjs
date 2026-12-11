// Lancer avec : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWeekFromDate, decalerSemaine, getCurrentWeek, peutAvancer, libelleDates } from '../app/utils/weekCalculator.ts';
import { DEFAULT_OBJECTIFS, PROFILS } from '../app/types/kpi.ts';
import { lireSemaineServeur, fusionner, construireEnvoi, brouillonValide, resumeDetails, construireCsv } from '../app/utils/weekData.ts';

const CODES = ['appels', 'rdv_pris', 'conversion', 'rdv_faits', 'besoins'];

// Forme réellement renvoyée par n8n : un objet "details", pas "details_json"
const ligne = {
  appels: 80, rdv_pris: 4, conversion: 5, rdv_faits: 1, besoins: null,
  commentaire_general: 'note générale',
  details: {
    rdv_pris: [{ id: 'a', entreprise: 'ACME', contact: 'X' }],
    _commentaires: { appels: 'bonne semaine' },
  },
};

const vide = () => ({ valeurs: {}, commentaires: {}, details: {}, commentaireGeneral: '' });

test('relit les détails et les commentaires renvoyés par n8n', () => {
  const s = lireSemaineServeur(ligne, CODES);
  assert.equal(s.valeurs.appels, 80);
  assert.equal(s.details.rdv_pris[0].entreprise, 'ACME');
  assert.equal(s.commentaires.appels, 'bonne semaine');
  assert.equal(s.commentaireGeneral, 'note générale');
});

test('relit aussi l\'ancien format details_json', () => {
  const s = lireSemaineServeur({ appels: 1, details_json: JSON.stringify(ligne.details) }, CODES);
  assert.equal(s.details.rdv_pris[0].entreprise, 'ACME');
});

test('une semaine sans saisie donne null', () => {
  assert.equal(lireSemaineServeur(null, CODES), null);
  assert.equal(lireSemaineServeur(undefined, CODES), null);
});

test('des champs vides n\'écrasent jamais une semaine remplie', () => {
  const local = vide();
  local.valeurs = { appels: null, rdv_pris: null };
  local.details = { rdv_pris: [{ id: 'z', entreprise: '', contact: '' }] };
  local.commentaires = { appels: '  ' };
  const s = fusionner(lireSemaineServeur(ligne, CODES), local);
  assert.equal(s.valeurs.appels, 80);
  assert.equal(s.valeurs.rdv_pris, 4);
  assert.equal(s.details.rdv_pris[0].entreprise, 'ACME');
  assert.equal(s.commentaires.appels, 'bonne semaine');
  assert.equal(s.commentaireGeneral, 'note générale');
});

test('une nouvelle valeur, y compris 0, remplace l\'ancienne', () => {
  const local = vide();
  local.valeurs = { appels: 0, rdv_pris: 6 };
  const s = fusionner(lireSemaineServeur(ligne, CODES), local);
  assert.equal(s.valeurs.appels, 0);
  assert.equal(s.valeurs.rdv_pris, 6);
});

test('l\'envoi contient les commentaires et recalcule la conversion', () => {
  const s = lireSemaineServeur(ligne, CODES);
  s.valeurs.appels = 40;
  const envoi = construireEnvoi(s);
  assert.equal(envoi.conversion, 10);
  assert.equal(envoi.commentaire_general, 'note générale');
  const d = JSON.parse(envoi.details_json);
  assert.equal(d._commentaires.appels, 'bonne semaine');
  assert.equal(d.rdv_pris.length, 1);
});

test('l\'envoi ne garde que le nombre de détails annoncé, sans les lignes vides', () => {
  const s = vide();
  s.valeurs = { rdv_pris: 2, rdv_faits: 0 };
  s.details = {
    rdv_pris: [{ id: '1', entreprise: 'A' }, { id: '2', entreprise: '' }, { id: '3', entreprise: 'C' }],
    rdv_faits: [{ id: '4', entreprise: 'D' }],
  };
  const d = JSON.parse(construireEnvoi(s).details_json);
  assert.deepEqual(d.rdv_pris.map((x) => x.entreprise), ['A']);
  assert.equal(d.rdv_faits, undefined);
});

test('un brouillon plus ancien que la donnée enregistrée est ignoré', () => {
  assert.equal(brouillonValide('2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z'), false);
  assert.equal(brouillonValide('2026-11-03T10:00:00Z', '2026-11-02T10:00:00Z'), true);
  assert.equal(brouillonValide('2026-11-03T10:00:00Z', undefined), true);
});

test('numéros de semaine corrects en 2026 et 2027, à toute heure', () => {
  const w = (d) => getWeekFromDate(new Date(d));
  assert.deepEqual(w('2026-12-11T14:00'), { year: 2026, week: 50 });
  assert.deepEqual(w('2026-12-31T14:00'), { year: 2026, week: 53 });
  assert.deepEqual(w('2027-01-03T23:30'), { year: 2026, week: 53 });
  assert.deepEqual(w('2027-01-07T14:00'), { year: 2027, week: 1 });
  assert.deepEqual(w('2027-03-10T14:00'), { year: 2027, week: 10 });
});

test('les flèches ne sautent pas la semaine 53', () => {
  assert.deepEqual(decalerSemaine(2026, 52, 1), { year: 2026, week: 53 });
  assert.deepEqual(decalerSemaine(2026, 53, 1), { year: 2027, week: 1 });
  assert.deepEqual(decalerSemaine(2027, 1, -1), { year: 2026, week: 53 });
  assert.deepEqual(decalerSemaine(2026, 1, -1), { year: 2025, week: 52 });
});

test('on ne peut pas aller dans une semaine future', () => {
  const { year, week } = getCurrentWeek();
  const passee = decalerSemaine(year, week, -1);
  assert.equal(peutAvancer(year, week), false);
  assert.equal(peutAvancer(passee.year, passee.week), true);
});

test('les dates de la semaine sont lisibles', () => {
  assert.equal(libelleDates(2026, 50), 'du 7 au 11 déc.');
  assert.equal(libelleDates(2026, 49), 'du 30 nov. au 4 déc.');
});

test('Thomas, Nicolas et Maximilien ont exactement les objectifs de Pierre', () => {
  const de = (p) => DEFAULT_OBJECTIFS.filter((o) => o.personne === p).map((o) => [o.kpi, o.valeur]);
  assert.equal(de('Pierre').length, 11);
  for (const p of ['Thomas', 'Nicolas', 'Maximilien']) {
    assert.ok(PROFILS.includes(p));
    assert.deepEqual(de(p), de('Pierre'));
  }
});

test('la synthèse liste chaque RDV avec entreprise et contact, et signale les manquants', () => {
  const s = vide();
  s.valeurs = { appels: 80, rdv_pris: 3, rdv_faits: 0, besoins: 1 };
  s.details = {
    rdv_pris: [{ id: '1', entreprise: 'Alpha', contact: 'Anne' }, { id: '2', entreprise: 'Beta', contact: '' }],
    rdv_faits: [{ id: '3', entreprise: 'Ancien', contact: 'X' }],
    besoins: [{ id: '4', entreprise: 'Gamma', profilRecherche: 'Dev Java' }],
  };
  s.commentaires = { appels: 'bonne semaine', rdv_pris: '  ' };
  assert.deepEqual(resumeDetails(s, ['appels', 'rdv_pris', 'rdv_faits', 'besoins']), [
    { code: 'appels', lignes: [], manquants: 0, commentaire: 'bonne semaine' },
    { code: 'rdv_pris', lignes: [['Alpha', 'Anne'], ['Beta']], manquants: 1, commentaire: '' },
    { code: 'besoins', lignes: [['Gamma', 'Dev Java']], manquants: 0, commentaire: '' },
  ]);
});

test("le CSV annuel : une ligne par semaine (la plus récente gagne), détails, commentaires, Excel sûr", () => {
  const kpis = [{ code: 'appels', libelle: 'Appels' }, { code: 'rdv_pris', libelle: 'RDV pris' }];
  const saisie = (appels, le, extra = {}) => ({ appels, rdv_pris: 1, modifie_le: le, details: {}, ...extra });
  const csv = construireCsv('Laura', 2026, [
    { semaine: 45, dates: 'du 2 au 6 nov.', saisie: saisie(70, '2026-11-09T10:00:00Z') },
    { semaine: 44, dates: 'du 26 au 30 oct.', saisie: saisie(0, '2026-11-01T10:00:00Z', { commentaire_general: '=1+1' }) },
    { semaine: 45, dates: 'du 2 au 6 nov.', saisie: saisie(75, '2026-11-10T10:00:00Z', {
      details: { rdv_pris: [{ id: 'a', entreprise: 'Alpha; "SA"', contact: 'Anne' }], _commentaires: { appels: 'ligne 1\nligne 2' } },
    }) },
    { semaine: 46, dates: 'x', saisie: null },
  ], kpis);
  assert.equal(csv, [
    '"Commercial";"Année";"Semaine";"Dates";"Appels";"RDV pris";"RDV pris - détail";"Appels - commentaire";"RDV pris - commentaire";"Commentaire général"',
    '"Laura";"2026";"44";"du 26 au 30 oct.";"0";"1";"";"";"";"\'=1+1"',
    '"Laura";"2026";"45";"du 2 au 6 nov.";"75";"1";"Alpha; ""SA"" - Anne";"ligne 1\nligne 2";"";""',
  ].join('\r\n'));
});
