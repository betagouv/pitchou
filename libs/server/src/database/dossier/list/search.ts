import type { Knex } from "knex";
import type { UserId } from "@pitchou/types/permissions.ts";
import { departements } from "@pitchou/common/departements.ts";
import { summaryInvolvements } from "@pitchou/common/dossierActeur.ts";
import { jsonArraySql, normalizedSql } from "./params.ts";
import { visibleFollows } from "./relations.ts";

// Same rule as onagreDemandeCreatorName in libs/common/src/onagre/demandeCreator.ts.
// `\\?` keeps knex from reading the regex option `(?n)` as a binding.
const onagreCreatorNameSql = `select regexp_replace(btrim(substring(note.content from '(\\?n)^Nom : (.*)$')),
    '^#+\\s*(.*\\S)\\s*-\\s*Ne pas utiliser$', '\\1', 'i')
  from onagre_dossier_note note
  where note.dossier = d.id and note.kind = 'demande_creator'
  order by note.created_at, note.id limit 1`;

/** Build one searchable value per dossier inside PostgreSQL, never transfer full summaries. */
export function applySearch(
  query: Knex.QueryBuilder,
  root: Knex.QueryBuilder,
  db: Knex,
  userId: UserId,
  terms: string[],
) {
  if (terms.length === 0) return query;
  const follows = visibleFollows(db, userId)
    .clearSelect()
    .select(db.raw("string_agg(follower.email, ' ')"));
  const acteurs = db("dossier_acteur as actor")
    .join("personne_physique as actor_person", "actor_person.id", "actor.personne_physique")
    .select(
      db.raw("string_agg(concat_ws(' ', actor_person.last_name, actor_person.first_names), ' ')"),
    )
    .whereRaw("actor.dossier = d.id")
    .whereIn("actor.involvement", summaryInvolvements);
  addSpeciesCoverage(root, db, terms);
  // A full match on species alone skips all per-dossier text and private note lookups.
  const allTermsMask = 2 ** terms.length - 1;
  const departments = jsonArraySql("d.departments");
  query
    .leftJoin("species_matches", "species_matches.dossier", "d.id")
    .leftJoin("projet as project", "project.id", "member.projet")
    .leftJoin("porteur_de_projet as porteur", "porteur.id", "d.porteur_de_projet")
    .leftJoin("entreprise as company", "company.siret", "porteur.personne_morale")
    .leftJoin(
      "personne_morale_sans_siret as sans_siret",
      "sans_siret.id",
      "porteur.personne_morale_sans_siret",
    )
    .leftJoin("personne_physique as person", "person.id", "porteur.personne_physique")
    .crossJoin(
      db.raw(
        `lateral (select case when species_matches.terms = ? then '' else ${normalizedSql(`concat_ws(' ',
      d.name, project.name, member.label, d.main_activite, activite.label,
      d.demarche_numerique_number, d.onagre_demande_identifier,
      case when porteur.personne_morale is not null then company.legal_name else person.last_name end,
      case when porteur.personne_morale is not null then company.siret else person.first_names end,
      sans_siret.name, sans_siret.siren,
      (select string_agg(concat_ws(' ', dep.value, ?::jsonb->>dep.value), ' ') from json_array_elements_text(${departments}) dep(value)),
      (select string_agg(reg.value, ' ') from json_array_elements_text(${jsonArraySql("d.regions")}) reg(value)),
      (select string_agg(concat_ws(' ', commune->>'name', commune->>'postalCode'), ' ')
        from json_array_elements(${jsonArraySql("d.communes")}) commune),
      (select string_agg(decision.number, ' ') from decision_administrative decision where decision.dossier = d.id),
      case when access.access <> 'lecture' then
        (select content from commentaire where dossier = d.id order by created_at desc, id desc limit 1) end,
      case when access.access <> 'lecture' then (${onagreCreatorNameSql}) end,
      (?), (?)
    )`)} end as text) searchable`,
        [
          allTermsMask,
          JSON.stringify(Object.fromEntries(departements.map(({ code, name }) => [code, name]))),
          acteurs,
          follows,
        ],
      ),
    );
  query.select("searchable.text as search_text", "species_matches.terms as species_terms");
  root.withMaterialized("searchable_dossiers", query);
  return db("searchable_dossiers")
    .select("id", "sort_date")
    .whereNotExists(
      db("search_terms as term")
        .select(db.raw("1"))
        .whereRaw("strpos(searchable_dossiers.search_text, term.term) = 0")
        .whereRaw("(coalesce(searchable_dossiers.species_terms, 0) & term.mask) = 0"),
    );
}

function addSpeciesCoverage(root: Knex.QueryBuilder, db: Knex, terms: string[]) {
  // Normalize each reference once instead of repeatedly normalizing millions of impact rows.
  root.withMaterialized(
    "search_species",
    db("espece_protegee")
      .select("cd_ref")
      .select(
        db.raw(
          `${normalizedSql("concat_ws(' ', array_to_string(noms_vernaculaires, ' '), array_to_string(noms_scientifiques, ' '))")} as text`,
        ),
      ),
  );
  // The 20-term search limit fits in one integer. Combine matches per species first, then
  // per dossier, so even broad searches produce at most one row per impact.
  root.withMaterialized(
    "search_terms",
    db.raw(
      `select * from (values ${terms.map(() => "(?::text, ?::integer)").join(", ")}) as terms(term, mask)`,
      terms.flatMap((term, index) => [term, 2 ** index]),
    ),
  );
  root.withMaterialized(
    "species_term_matches",
    db("search_species as species")
      .crossJoin(db.raw("search_terms as term"))
      .select("species.cd_ref", db.raw("bit_or(term.mask) as terms"))
      .groupBy("species.cd_ref")
      .whereRaw("strpos(species.text, term.term) > 0"),
  );
  // A single row per dossier keeps both row cardinality and join planning independent of term count.
  root.withMaterialized(
    "species_matches",
    db("impact_espece as impact")
      .join("species_term_matches as matches", "matches.cd_ref", "impact.cd_ref")
      .select("impact.dossier")
      .select(db.raw("bit_or(matches.terms) as terms"))
      .groupBy("impact.dossier"),
  );
}
