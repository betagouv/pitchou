import type ImpactEspece from "@pitchou/types/database/public/ImpactEspece.ts";
import type File from "@pitchou/types/database/public/File.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type { Knex } from "knex";

type SpeciesDossier = Pick<Dossier, "id" | "demarche_numerique_number" | "especes_impactees">;

// Compare the locked dossier pointers with the size-checked DN files in one lookup.
export async function findSpeciesRepairs(
  dossiers: SpeciesDossier[],
  incoming: ReadonlyMap<number, File["id"] | null>,
  db: Knex.Transaction | Knex,
) {
  const pairs = dossiers.flatMap(
    ({ id, demarche_numerique_number, especes_impactees: previous }) => {
      const next = incoming.get(Number(demarche_numerique_number));
      return previous && next && previous !== next ? [{ id, previous, next }] : [];
    },
  );
  const repairs = new Set<Dossier["id"]>();
  if (pairs.length === 0) return repairs;
  const fileIds = new Set(pairs.flatMap(({ previous, next }) => [previous, next]));
  const files: Pick<File, "id" | "name" | "media_type" | "demarche_numerique_checksum" | "size">[] =
    await db("file")
      .select("id", "name", "media_type", "demarche_numerique_checksum", "size")
      .whereRaw("id = ANY(?::uuid[])", [[...fileIds]]);
  const byId = new Map(files.map((file) => [file.id, file]));
  for (const { id, previous, next } of pairs) {
    const old = byId.get(previous);
    const replacement = byId.get(next);
    if (
      old?.demarche_numerique_checksum &&
      old.demarche_numerique_checksum === replacement?.demarche_numerique_checksum &&
      old.name === replacement.name &&
      old.media_type === replacement.media_type &&
      old.size !== replacement.size
    )
      repairs.add(id);
  }
  return repairs;
}

type ImpactValues = Pick<
  ImpactEspece,
  | "cd_ref"
  | "classification"
  | "impact_type"
  | "impact_methode"
  | "impact_moyen_de_poursuite"
  | "nombre_individus"
  | "nids"
  | "oeufs"
  | "surface_habitat_detruit"
>;

export function changedImpactTypes(
  before: ImpactValues[],
  after: ImpactValues[],
): (string | null)[] {
  const snapshots = [before, after].map((rows) => {
    const groups = new Map<string | null, string[]>();
    for (const row of rows) {
      const key = row.impact_type ?? null;
      const values = groups.get(key) ?? [];
      values.push(
        JSON.stringify([
          row.cd_ref,
          row.classification,
          row.impact_methode ?? null,
          row.impact_moyen_de_poursuite ?? null,
          row.nombre_individus ?? null,
          row.nids ?? null,
          row.oeufs ?? null,
          row.surface_habitat_detruit ?? null,
        ]),
      );
      groups.set(key, values);
    }
    // Keep duplicates: removing one of two identical impact rows is still a change.
    return new Map([...groups].map(([key, values]) => [key, JSON.stringify(values.sort())]));
  });
  const [previous, current] = snapshots;
  return [...new Set([...previous.keys(), ...current.keys()])].filter(
    (key) => previous.get(key) !== current.get(key),
  );
}
