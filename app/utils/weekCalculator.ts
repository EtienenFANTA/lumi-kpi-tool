// Calcul précis de la semaine ISO 8601

export interface WeekInfo {
  year: number;
  week: number;
}

export const getCurrentWeek = (): WeekInfo => {
  const date = new Date();
  return getWeekFromDate(date);
};

export const getWeekFromDate = (date: Date): WeekInfo => {
  // Ne garder que le jour : l'heure décalait le numéro de semaine (ex. toute l'année 2027)
  const tempDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

  // Définir au jeudi de la semaine
  tempDate.setUTCDate(tempDate.getUTCDate() + 4 - (tempDate.getUTCDay() || 7));

  // Obtenir le premier janvier de l'année
  const yearStart = Date.UTC(tempDate.getUTCFullYear(), 0, 1);

  // Calculer le nombre de semaines complètes entre les dates
  const weekNo = Math.ceil((((tempDate.getTime() - yearStart) / 86400000) + 1) / 7);

  return {
    year: tempDate.getUTCFullYear(),
    week: weekNo,
  };
};

// Semaine précédente (-1) ou suivante (+1), y compris les années à 53 semaines
export const decalerSemaine = (year: number, week: number, delta: number): WeekInfo => {
  const lundi = getDateRangeForWeek(year, week).start;
  lundi.setDate(lundi.getDate() + delta * 7);
  return getWeekFromDate(lundi);
};

export const isFutureWeek = (year: number, week: number): boolean => {
  const current = getCurrentWeek();
  if (year > current.year) return true;
  if (year === current.year && week > current.week) return true;
  return false;
};

export const isCurrentWeek = (year: number, week: number): boolean => {
  const current = getCurrentWeek();
  return year === current.year && week === current.week;
};

export const getDateRangeForWeek = (year: number, week: number): { start: Date; end: Date } => {
  // Créer une date pour le 4 janvier (toujours dans la semaine 1)
  const jan4 = new Date(year, 0, 4);

  // Trouver le lundi de la semaine 1
  const weekOneMonday = new Date(jan4.getTime());
  weekOneMonday.setDate(jan4.getDate() - (jan4.getDay() || 7) + 1);

  // Calculer le lundi de la semaine demandée
  const weekMonday = new Date(weekOneMonday.getTime());
  weekMonday.setDate(weekOneMonday.getDate() + (week - 1) * 7);

  // Le vendredi de cette semaine
  const weekFriday = new Date(weekMonday.getTime());
  weekFriday.setDate(weekMonday.getDate() + 4);

  return {
    start: weekMonday,
    end: weekFriday,
  };
};

// La flèche "suivante" ne doit jamais mener à une semaine qui n'a pas commencé
export const peutAvancer = (year: number, week: number): boolean => {
  const suivante = decalerSemaine(year, week, 1);
  return !isFutureWeek(suivante.year, suivante.week);
};

// Ex. "du 7 au 11 déc." (lundi au vendredi)
export const libelleDates = (year: number, week: number): string => {
  const { start, end } = getDateRangeForWeek(year, week);
  const mois = (d: Date) => d.toLocaleDateString('fr-FR', { month: 'short' });
  const debut = start.getMonth() === end.getMonth() ? `${start.getDate()}` : `${start.getDate()} ${mois(start)}`;
  return `du ${debut} au ${end.getDate()} ${mois(end)}`;
};
