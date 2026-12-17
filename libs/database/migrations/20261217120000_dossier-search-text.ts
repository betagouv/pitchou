import type { Knex } from "knex";

// Snapshot for repeatable migrations. If the reference names change, rebuild the
// stored expression in a new migration so existing and fresh databases agree.
const departmentNames = {
  "01": "Ain",
  "02": "Aisne",
  "03": "Allier",
  "04": "Alpes-de-Haute-Provence",
  "05": "Hautes-Alpes",
  "06": "Alpes-Maritimes",
  "07": "Ardèche",
  "08": "Ardennes",
  "09": "Ariège",
  "10": "Aube",
  "11": "Aude",
  "12": "Aveyron",
  "13": "Bouches-du-Rhône",
  "14": "Calvados",
  "15": "Cantal",
  "16": "Charente",
  "17": "Charente-Maritime",
  "18": "Cher",
  "19": "Corrèze",
  "2A": "Corse-du-Sud",
  "2B": "Haute-Corse",
  "21": "Côte-d'Or",
  "22": "Côtes-d'Armor",
  "23": "Creuse",
  "24": "Dordogne",
  "25": "Doubs",
  "26": "Drôme",
  "27": "Eure",
  "28": "Eure-et-Loir",
  "29": "Finistère",
  "30": "Gard",
  "31": "Haute-Garonne",
  "32": "Gers",
  "33": "Gironde",
  "34": "Hérault",
  "35": "Ille-et-Vilaine",
  "36": "Indre",
  "37": "Indre-et-Loire",
  "38": "Isère",
  "39": "Jura",
  "40": "Landes",
  "41": "Loir-et-Cher",
  "42": "Loire",
  "43": "Haute-Loire",
  "44": "Loire-Atlantique",
  "45": "Loiret",
  "46": "Lot",
  "47": "Lot-et-Garonne",
  "48": "Lozère",
  "49": "Maine-et-Loire",
  "50": "Manche",
  "51": "Marne",
  "52": "Haute-Marne",
  "53": "Mayenne",
  "54": "Meurthe-et-Moselle",
  "55": "Meuse",
  "56": "Morbihan",
  "57": "Moselle",
  "58": "Nièvre",
  "59": "Nord",
  "60": "Oise",
  "61": "Orne",
  "62": "Pas-de-Calais",
  "63": "Puy-de-Dôme",
  "64": "Pyrénées-Atlantiques",
  "65": "Hautes-Pyrénées",
  "66": "Pyrénées-Orientales",
  "67": "Bas-Rhin",
  "68": "Haut-Rhin",
  "69": "Rhône",
  "70": "Haute-Saône",
  "71": "Saône-et-Loire",
  "72": "Sarthe",
  "73": "Savoie",
  "74": "Haute-Savoie",
  "75": "Paris",
  "76": "Seine-Maritime",
  "77": "Seine-et-Marne",
  "78": "Yvelines",
  "79": "Deux-Sèvres",
  "80": "Somme",
  "81": "Tarn",
  "82": "Tarn-et-Garonne",
  "83": "Var",
  "84": "Vaucluse",
  "85": "Vendée",
  "86": "Vienne",
  "87": "Haute-Vienne",
  "88": "Vosges",
  "89": "Yonne",
  "90": "Territoire de Belfort",
  "91": "Essonne",
  "92": "Hauts-de-Seine",
  "93": "Seine-Saint-Denis",
  "94": "Val-de-Marne",
  "95": "Val-d'Oise",
  "971": "Guadeloupe",
  "972": "Martinique",
  "973": "Guyane",
  "974": "La Réunion",
  "975": "Saint-Pierre-et-Miquelon",
  "976": "Mayotte",
  "977": "Saint-Barthélemy",
  "978": "Saint-Martin",
  "984": "Terres australes et antarctiques françaises",
  "986": "Wallis-et-Futuna",
  "987": "Polynésie française",
  "988": "Nouvelle-Calédonie",
  "99": "Étranger",
};

// The app runs migrations on startup. Acquire both locks before rewriting either
// table and avoid queuing new reads indefinitely behind a long-running import.
async function lockSearchTables(db: Knex) {
  const { setting } = await db("pg_settings").where({ name: "lock_timeout" }).first("setting");
  // PostgreSQL reports lock_timeout in milliseconds. Keep any stricter limit.
  const capWait = Number(setting) === 0 || Number(setting) > 2000;
  if (capWait) await db.raw("SET LOCAL lock_timeout = '2s'");
  await db.raw("LOCK TABLE dossier, onagre_dossier_note IN ACCESS EXCLUSIVE MODE");
  if (capWait) await db.raw("SELECT set_config('lock_timeout', ?, true)", [setting]);
}

export async function up(db: Knex) {
  const labelsSql = db.raw("?::jsonb", [JSON.stringify(departmentNames)]).toQuery();
  await lockSearchTables(db);

  // Generated expressions cannot contain subqueries. This function only reads its
  // arguments and uses the same accent folding as normalizedSql in dossier/list/params.
  await db.raw(`
    CREATE FUNCTION dossier_search_text(
      title text, activity text, dn_number bigint, onagre_id text,
      departments json, regions json, communes json, department_names jsonb
    ) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
      SELECT lower(regexp_replace(normalize(concat_ws(' ',
        title, activity, dn_number::text, onagre_id,
        (SELECT string_agg(concat_ws(' ', code, department_names->>code), ' ')
         FROM json_array_elements_text(
           CASE WHEN json_typeof(departments) = 'array' THEN departments END
         ) AS dep(code)),
        (SELECT string_agg(region, ' ')
         FROM json_array_elements_text(
           CASE WHEN json_typeof(regions) = 'array' THEN regions END
         ) AS reg(region)),
        (SELECT string_agg(concat_ws(' ', commune->>'name', commune->>'postalCode'), ' ')
         FROM json_array_elements(
           CASE WHEN json_typeof(communes) = 'array' THEN communes END
         ) AS loc(commune))
      ), NFD), '[\u0300-\u036F]', '', 'g'))
    $$;

    ALTER TABLE dossier ADD COLUMN search_text text GENERATED ALWAYS AS (
      dossier_search_text(name, main_activite, demarche_numerique_number,
        onagre_demande_identifier, departments, regions, communes, ${labelsSql})
    ) STORED NOT NULL;
  `);

  // Match onagreDemandeCreatorName. Only the name may participate in search.
  // Escape the question mark in the regex option so Knex leaves it intact.
  await db.raw(String.raw`
    ALTER TABLE onagre_dossier_note ADD COLUMN creator_name text GENERATED ALWAYS AS (
      CASE WHEN kind = 'demande_creator' THEN
        regexp_replace(btrim(substring(content FROM '(\?n)^Nom : (.*)$')),
          '^#+\s*(.*\S)\s*-\s*Ne pas utiliser$', '\1', 'i')
      END
    ) STORED;
  `);
}

export async function down(db: Knex) {
  await lockSearchTables(db);
  await db.raw(`
    ALTER TABLE onagre_dossier_note DROP COLUMN creator_name;
    ALTER TABLE dossier DROP COLUMN search_text;
    DROP FUNCTION dossier_search_text(text, text, bigint, text, json, json, json, jsonb);
  `);
}
