import { recalculateAssignments } from "../../../libs/server/src/dossierRouting.ts";
import { sharedDossierIds } from "../../../libs/server/src/dossierRouting/projet.ts";
import { projetRow } from "./actors/source.mjs";

// Owner-validated fallback (updated 2026-12-03): Onagre service of the demande creator, or of
// the project coordinator for initial demandes, to a Pitchou instructor group name.
// DGALN, DOSE and DREAL Bretagne (archived group) are deliberately absent. DDT 37, 41 and 45
// groups are inactive, so they use their DREAL.
const groupNameByService = new Map(
  [
    ["1", "DEAL Guadeloupe", "DEAL Guadeloupe"],
    ["2", "DEAL Guyane", "DGTM Guyane"],
    ["3", "DEAL Martinique", "DEAL Martinique"],
    ["4", "DEAL Mayotte", "DEALM Mayotte"],
    ["5", "DEAL Réunion", "DEAL Réunion"],
    ["10", "DTAM 975", "DTAM 975"],
    ["11", "DREAL Alsace", "DREAL Grand Est"],
    ["12", "DREAL Aquitaine", "DREAL Nouvelle-Aquitaine"],
    ["13", "DREAL Auvergne", "DREAL Auvergne-Rhône-Alpes"],
    ["17", "DREAL Centre-Val de Loire", "DREAL Centre Val de Loire"],
    ["18", "DREAL Champagne-Ardennes", "DREAL Grand Est"],
    ["19", "DREAL Corse", "DREAL de Corse et DMLC"],
    ["20", "DREAL Franche Comté", "DREAL BFC"],
    ["22", "DREAL Languedoc-Roussillon", "DREAL Occitanie"],
    ["25", "DREAL Midi-Pyrénées", "DREAL Occitanie"],
    ["26", "DREAL Nord-Pas-de-Calais", "DREAL Hauts-de-France"],
    ["27", "DREAL Provence-Alpes-Côte d'Azur", "DREAL PACA"],
    ["28", "DREAL Pays Loire", "DREAL Pays de la loire"],
    ["30", "DREAL Poitou-Charentes", "DREAL Nouvelle-Aquitaine"],
    ["33", "DRIEE Île-de-France", "DRIEAT IDF"],
    ["37", "DDT 03", "DREAL Auvergne-Rhône-Alpes"],
    ["38", "DDT 04", "DREAL PACA"],
    ["39", "DDT 05", "DREAL PACA"],
    ["40", "DDTM 06", "DREAL PACA"],
    ["47", "DDTM 13", "DREAL PACA"],
    ["55", "DDTM 22", "DDTM 22 - Côtes-d'Armor"],
    ["58", "DDT 25", "DREAL BFC"],
    ["61", "DDT 28", "DREAL Centre Val de Loire"],
    ["70", "DDTM 35", "DDTM 35 - Ille-et-Vilaine"],
    ["71", "DDT 36", "DREAL Centre Val de Loire"],
    ["72", "DDT 37", "DREAL Centre Val de Loire"],
    ["76", "DDT 41", "DREAL Centre Val de Loire"],
    ["79", "DDTM 44", "DREAL Pays de la loire"],
    ["80", "DDT 45", "DREAL Centre Val de Loire"],
    ["84", "DDT 49", "DREAL Pays de la loire"],
    ["88", "DDT 53", "DREAL Pays de la loire"],
    ["91", "DDTM 56", "DDTM 56 - Morbihan"],
    ["94", "DDTM 59", "DDTM 59 - Nord"],
    ["95", "DDT 60", "DDT 60 - Oise"],
    ["97", "DDTM 62", "DDTM 62 - Pas-de-Calais"],
    ["98", "DDT 63", "DREAL Auvergne-Rhône-Alpes"],
    ["107", "DDT 72", "DREAL Pays de la loire"],
    ["111", "DDT 77", "DRIEAT IDF"],
    ["112", "DDT 78", "DRIEAT IDF"],
    ["117", "DDTM 83", "DREAL PACA"],
    ["119", "DDTM 85", "DREAL Pays de la loire"],
    ["125", "DDT 91", "DRIEAT IDF"],
    ["131", "DDPP 22", "DDTM 22 - Côtes-d'Armor"],
    ["202", "DDPP 72", "DREAL Pays de la loire"],
    ["238", "TAAF", "TAAF"],
    ["1013", "DREAL Auvergne-Rhône-Alpes", "DREAL Auvergne-Rhône-Alpes"],
    ["1014", "DREAL Bourgogne-Franche-Comté", "DREAL BFC"],
    ["1015", "DREAL Grand Est", "DREAL Grand Est"],
    ["1016", "DREAL Hauts-de-France", "DREAL Hauts-de-France"],
    ["1017", "DREAL Nouvelle-Aquitaine", "DREAL Nouvelle-Aquitaine"],
    ["1018", "DREAL Occitanie", "DREAL Occitanie"],
    ["1020", "DREAL Normandie", "DREAL Normandie"],
    ["1051", "DML de Corse", "DREAL de Corse et DMLC"],
  ].map(([servicesid, nomservice, groupName]) => [servicesid, { nomservice, groupName }]),
);

/** The Onagre service responsible for a demande, or why none applies. */
export function sourceService(sample) {
  const rows = sample.source?.rows ?? {};
  let servicesid;
  if (sample.identity.sourceTable === "projet") {
    servicesid = projetRow(sample)?.servicecoordinateurid;
  } else {
    const demande = rows.demandes?.find((row) => row.demandesid === sample.identity.sourceId);
    const acteur = rows.acteurs?.find((row) => row.acteursid === demande?.acteursid);
    if (!acteur) return { reason: "missing_acteur" };
    const type = rows.typesacteur?.find((row) => row.typesacteurid === acteur.typesacteurid);
    if (type?.libtypesacteur === "Administrateur national") return { reason: "national_admin" };
    servicesid = acteur.servicesid;
  }
  if (!servicesid) return { reason: "missing_service" };
  const service = rows.services?.find((row) => row.servicesid === servicesid);
  return { servicesid, nomservice: service?.nomservice ?? null };
}

/** Pitchou group name for a demande, or the reason it stays without a group. */
export function serviceGroupName(sample) {
  const service = sourceService(sample);
  if (!service.servicesid) return { reason: service.reason };
  const mapping = groupNameByService.get(service.servicesid);
  if (!mapping) return { reason: "unmapped_service", servicesid: service.servicesid };
  if (service.nomservice === null)
    throw new Error(`Onagre service ${service.servicesid} row is missing from the source rows`);
  if (mapping.nomservice !== service.nomservice)
    throw new Error(`Onagre service ${service.servicesid} name changed; review the group mapping`);
  return { servicesid: service.servicesid, groupName: mapping.groupName };
}

/** Owner rule order: the initial demande, then the earliest received demande, decides first. */
export function byServiceGroupPriority(a, b) {
  const rank = ({ sample }) => [
    sample.identity.sourceTable === "projet" ? 0 : 1,
    sample.proposal?.dossier?.ddep_depot_date ?? "9999-99-99",
    Number(sample.identity.sourceId),
  ];
  const [x, y] = [rank(a), rank(b)];
  for (let index = 0; index < x.length; index++)
    if (x[index] !== y[index]) return x[index] < y[index] ? -1 : 1;
  return 0;
}

async function hasGroup(client, dossierId) {
  return (
    (
      await client.query(
        "SELECT 1 FROM edge_groupe_instructeurs__dossier WHERE dossier=$1 LIMIT 1",
        [dossierId],
      )
    ).rowCount > 0
  );
}

// The group is shared by the whole project, so an override once created for any demande of
// the project counts as decided, even if an admin removed it since.
async function projectAlreadyAssigned(client, dossierId) {
  const shared = await sharedDossierIds(client.trx, [dossierId]);
  return (
    (
      await client.query(
        `SELECT 1 FROM onagre_local_import.identity
         WHERE table_name='dossier_group_override'
           AND split_part(target_id, ':', 1)::integer = ANY($1::integer[]) LIMIT 1`,
        [shared],
      )
    ).rowCount > 0
  );
}

/**
 * Attach groupless imported demandes to the group of their Onagre service.
 * The override is recorded once per project; one later removed by an admin is not recreated.
 */
export async function assignServiceGroups(client, entries) {
  const outcomes = [];
  for (const { sample, dossierId } of [...entries].sort(byServiceGroupPriority)) {
    const key = sample.identity.key,
      sourceKey = `${key}:service-group`;
    if (await hasGroup(client, dossierId)) continue;
    if (await projectAlreadyAssigned(client, dossierId)) {
      outcomes.push({ dossierId, sourceKey, status: "without_group", reason: "override_removed" });
      continue;
    }
    const target = serviceGroupName(sample);
    if (!target.groupName) {
      outcomes.push({ dossierId, sourceKey, status: "without_group", ...target });
      continue;
    }
    const groups = (
      await client.query("SELECT id FROM groupe_instructeurs WHERE name=$1 AND active", [
        target.groupName,
      ])
    ).rows;
    if (groups.length !== 1)
      throw new Error(`Instructor group must resolve to one active group: ${target.groupName}`);
    const values = { groupe_instructeurs: groups[0].id, mode: "include", access_level: "instruct" };
    const inserted = await client.query(
      `INSERT INTO dossier_group_override (groupe_instructeurs, dossier, mode, access_level)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [values.groupe_instructeurs, dossierId, values.mode, values.access_level],
    );
    // An existing override for this pair is an admin decision (typically an exclusion).
    if (inserted.rowCount !== 1) {
      outcomes.push({ dossierId, sourceKey, status: "without_group", reason: "existing_override" });
      continue;
    }
    await client.query(
      "INSERT INTO onagre_local_import.identity VALUES ($1,$2,'dossier_group_override',$3,$4)",
      [key, sourceKey, `${dossierId}:${values.groupe_instructeurs}`, JSON.stringify(values)],
    );
    // Recalculate now so project siblings sharing this group are no longer groupless.
    await recalculateAssignments(client.trx, { dossiers: [dossierId], silent: true });
    outcomes.push({
      dossierId,
      sourceKey,
      table: "dossier_group_override",
      targetId: `${dossierId}:${values.groupe_instructeurs}`,
      status: "created",
      preserved: [],
      servicesid: target.servicesid,
      groupName: target.groupName,
    });
  }
  for (const outcome of outcomes)
    if (outcome.status === "without_group" && (await hasGroup(client, outcome.dossierId)))
      outcome.status = "inherited";
  return outcomes;
}
