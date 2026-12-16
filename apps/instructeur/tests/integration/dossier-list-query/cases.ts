/**
 * Expected demandes per list URL, as indexes into the `seedList` fixture's dossiers.
 * Without an explicit sort, the list orders by deposit date (DDEP day for Onagre), most recent
 * first, unknown dates last, then by id.
 */

/** The 32 demandes in the user's territories (0-31), in the default order. */
export const VISIBLE = [
  20, 27, 26, 25, 24, 23, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 31, 2, 30, 1,
  29, 0, 28, 21, 22,
];
/** France entière adds the read-only demandes 32 and 33, and 34 whose deposit date is unknown. */
const FRANCE = [...VISIBLE.slice(0, 21), 33, 4, 32, ...VISIBLE.slice(22), 34];

const where = (keep: (index: number) => boolean) => VISIBLE.filter(keep);
const except = (...removed: number[]) => where((index) => !removed.includes(index));
const odd = (index: number) => index % 2 === 1;
const even = (index: number) => index % 2 === 0;
/** Ascending indexes, the id tie-break of demandes sharing a sort date (or having none). */
const byId = (keep: (index: number) => boolean) => VISIBLE.toSorted((a, b) => a - b).filter(keep);
const unknownLastModified = byId((index) => ![4, 6, 7, 8].includes(index));
/** Échéances fall later for higher indexes; demandes without one come last in both orders. */
const withDueDate = byId((index) => index % 3 !== 0);
const withoutDueDate = byId((index) => index % 3 === 0);

export const searches: [search: string, expected: number[]][] = [
  ["", VISIBLE],
  ["localisation=france", FRANCE],
  ["localisation=france&page=999&pageSize=10", FRANCE],
  [
    "sort=depositDate&order=asc",
    [21, 0, 28, 1, 29, 2, 30, 3, 31, ...byId((i) => i >= 4 && i <= 19), 23, 24, 25, 26, 27, 20, 22],
  ],
  ["sort=nextDueDate", [...withDueDate.toReversed(), ...withoutDueDate]],
  ["sort=nextDueDate&order=asc", [...withDueDate, ...withoutDueDate]],
  ["sort=lastModified", [8, 7, 6, 4, ...unknownLastModified]],
  ["sort=lastModified&order=asc", [4, 6, 7, 8, ...unknownLastModified]],
  ["phase=Instruction", [5, 4]],
  ["phase=invalide", []],
  ["phase=Instruction&phase=Accompagnement amont", VISIBLE],
  ["activite=carrieres", [8, 6]],
  // Unknown raw activities fall into the « autre » catch-all; 10 has no activity at all.
  ["activite=autre", except(6, 8, 10)],
  ["activite=carrieres&activite=autre", except(10)],
  ["espece=12345", [4]],
  ["espece=missing", []],
  ["espece=12345&espece=missing", [4]],
  ["actionInstructeur=1", where(odd)],
  // 12 awaits nobody and 14 the CNPN/CSRPN.
  ["action=Pétitionnaire", where((index) => even(index) && index !== 12 && index !== 14)],
  ["action=Instructeur", where(odd)],
  ["action=CNPN/CSRPN", [14]],
  ["action=Pétitionnaire&action=Instructeur", except(12, 14)],
  ["enjeu=1", where((index) => index % 3 === 0)],
  ["nouveaute=oui", [7, 5, 4, 1]],
  ["nouveaute=oui&sort=lastModified", [7, 4, 1, 5]],
  ["nouveaute=non&dateField=lastModified&from=2025-03-05", [8, 6]],
  ["dateField=lastModified", VISIBLE],
  ["dateField=phaseStart", VISIBLE],
  ["nouveaute=non", except(7, 5, 4, 1)],
  // 15 is only followed by an account without email, which does not count as an instructeur.
  ["instructeur=sans-instructeur", except(0, 1, 4, 5)],
  ["instructeur=colleague@example.org", [4, 0]],
  // Read-only demandes never count as unassigned: 34 is unfollowed yet excluded.
  ["localisation=france&instructeur=sans-instructeur", except(0, 1, 4, 5)],
  ["instructeur=sans-instructeur&instructeur=élise@example.org", except(0)],
  ["departement=24", where(odd)],
  ["departements=none", []],
  ["departements=custom", []],
  ["departements=all&departement=24", VISIBLE],
  // 18 has no département and 24 a JSON null: only « all » keeps them in the user's territories.
  ["departement=24&departement=33", except(18, 24)],
  ["departement=33", where((index) => even(index) && index !== 18 && index !== 24)],
  // 16 spans Gironde and Lot-et-Garonne: either one selects it.
  ["departement=47", [16]],
  ["departement=24&departement=47", where((index) => odd(index) || index === 16)],
  ["localisation=france&departements=none", []],
  ["localisation=france&departement=24", FRANCE.filter(odd)],
  ["localisation=france&instructeur=colleague@example.org", [4, 0]],
  ["decision=arrete", [4]],
  ["decisionAbsente=1", except(4)],
  // 7 only has a CSRPN avis without file; 11 has a CNPN one without file and a CSRPN one with it.
  ["avisManquant=1", except(4, 11)],
  ["especesAbsente=1", except(4)],
  // 4's latest phase event has no timestamp, so its phase start date is unknown.
  ["dateField=phaseStart&from=2025-01-01", except(4)],
  ["dateField=lastModified&from=2025-03-05", [8, 7, 6]],
  ["dateField=nextDue&to=2026-01-15", where((index) => index % 3 !== 0 && index <= 14)],
  ["to=2025-01-10", [9, 8, 7, 6, 5, 4, 3, 31, 2, 30, 1, 29, 0, 28, 21]],
  ["from=2025-02-01", [20]],
  ["to=2024-12-31", [21]],
  ["source=onagre&sort=depositDate&order=asc", [21, 20, 22]],
  ["q=éolien", [2, 1, 0]],
  ["q=demande éolienne 1", [1]],
  ["q=RIVIERE precieuse", [4]],
  // Only the latest commentaire is searchable.
  ["q=ancien commentaire", []],
  ["q=Gironde bordeaux 33000 Aquitaine", [4]],
  ["q=Helene Porteuse", [4]],
  ["q=Gerard Mandataire", [4]],
  ["q=2026 0042", [4]],
  ["q=987654321", [4]],
  // Terms match anywhere inside a field.
  ["q=98765", [4]],
  ["q=bordeau", [4]],
  ["q=arret", [4]],
  ["q=dordogne", where(odd)],
  ["q=colleague", [4, 0]],
  ["q=elise example", [5, 4, 1]],
  ["q=heron", [4]],
  ["q=Gironde heron", [4]],
  ["q=ardea mandataire", [4]],
  ["q=heron zzzzz", []],
  ["q=ardea cinerea", [4]],
  ["q=Demande scientifique", where((index) => even(index) && ![6, 8, 10].includes(index))],
  ["q=carrieres", [8, 6]],
  ["q=Activite introuvable", where(odd)],
  ["q=autre", []],
  ["localisation=france&q=confidentiel", []],
  // The search never widens the user's territories.
  ["q=projet 34", []],
  ["localisation=france&q=projet 34", [34]],
  ["q=lucie martin", [21]],
  ["q=martin-durand", [21]],
  ["q=garat joana", [25]],
  ["q=utiliser", []],
  ["q=creator example", []],
  ["localisation=france&q=creatrice", []],
  ["q=zzzz&nouveaute=oui", []],
  ["q=24, activite&enjeu=1&instructeur=sans-instructeur", [27, 15, 9, 3, 21]],
];

/** The followed scope holds the user's personal follows: 1, 4, 5 and the read-only 33. */
export const followedSearches: [search: string, expected: number[]][] = [
  ["", [5, 33, 4, 1]],
  ["localisation=france", [5, 33, 4, 1]],
  ["instructeur=sans-instructeur", []],
  ["q=elise", [5, 33, 4, 1]],
  ["phase=Instruction", [5, 4]],
  ["nouveaute=oui", [5, 33, 4, 1]],
];

/** Demandes 25-30 renamed « Timezone boundary », found on 2025-03-30 per time zone and date. */
export const timeZoneSearches: Record<string, Record<string, number[]>> = {
  UTC: { deposit: [28, 27, 30], phaseStart: [28, 27], lastModified: [28, 27], nextDue: [28, 26] },
  "Europe/Paris": {
    deposit: [27, 26, 30],
    phaseStart: [26, 25],
    lastModified: [27, 26],
    nextDue: [28, 26],
  },
  "America/Guadeloupe": {
    deposit: [29, 28, 27, 30],
    phaseStart: [28, 27],
    lastModified: [29, 28, 27],
    nextDue: [29, 27, 25],
  },
};
