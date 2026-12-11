// Appels au serveur de l'application

/** POST avec ouverture de session si elle manque (première visite ou après 30 jours). */
export async function postApi(url: string, body: unknown): Promise<Response> {
  const envoyer = () =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });

  const reponse = await envoyer();
  if (reponse.status !== 401) return reponse;

  await fetch('/api/init-session', { method: 'POST', credentials: 'include' });
  return envoyer();
}

/**
 * Lit une semaine. Lève une erreur si la lecture échoue,
 * pour ne jamais confondre "panne" et "semaine vide".
 */
export async function chargerSemaine(personne: string, annee: number, semaine: number) {
  const reponse = await postApi('/api/lire-semaine', { annee, semaine, personne, env: 'test' });
  const data = await reponse.json();
  if (!reponse.ok || !data.success) {
    throw new Error(data.message || `Lecture impossible (${reponse.status})`);
  }
  return data as { saisie: any; objectifs?: Record<string, number> };
}
