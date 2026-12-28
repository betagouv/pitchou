import { randomUUID } from "node:crypto";
import { expect, onTestFinished, test, vi } from "vitest";
import type { ChampFormulaire88444 } from "@pitchou/types/API_Pitchou.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import { synchronizeFichiersPiecesJointesPetitionnaireFromDS88444 as synchronize } from "@pitchou/server/database/edge_dossier__fichier_pieces_jointes_petitionnaire.ts";
import { db } from "../setup/db.ts";
import { getTestS3 } from "../setup/s3.ts";
import { createDossier } from "../factories/dossier.ts";
import { createFichierS3 } from "../factories/fichier.ts";
import { s3HasKey } from "../helpers/fileStorage.ts";
import { getPiecesJointesPetitionnaire88444 } from "../../../../libs/worker/synchronization-ds/synchronization-dossier-88444.ts";

test.each([
  { status: 403, bytes: 0, withExtra: false },
  { status: 403, bytes: 0, withExtra: true },
  { status: 200, bytes: 15, withExtra: true },
  { status: 200, bytes: 17, withExtra: false },
  { status: 200, bytes: 16, withExtra: false, declaredLength: "15" },
  { status: 206, bytes: 16, withExtra: false },
])(
  "keeps the previous attachment on HTTP $status with $bytes bytes (extra file: $withExtra)",
  async ({ status, bytes, withExtra, declaredLength }) => {
    const a = (await createDossier(db)).id as DossierId;
    const b = (await createDossier(db)).id as DossierId;
    const previous = await createFichierS3(db, await getTestS3());
    await db("file")
      .where({ id: previous.id })
      .update({ demarche_numerique_checksum: randomUUID() });
    const edges = "edge_dossier__fichier_pieces_jointes_petitionnaire";
    await db(edges).insert([a, b].map((dossier) => ({ dossier, fichier: previous.id })));

    const fields: ChampFormulaire88444[] = ["Diagnostic écologique", "Plan des installations"];
    const mapping = new Map(fields.map((field) => [field, field]));
    const attachment = (filename: string) => ({
      filename,
      contentType: "application/pdf",
      byteSizeBigInt: "16",
      checksum: randomUUID(),
      createdAt: "2026-01-01",
      url: `https://example.invalid/${filename}`,
    });
    const replacement = attachment("replacement.pdf");
    const extra = withExtra ? [attachment("extra.pdf")] : [];
    const descriptions = [
      {
        number: 1,
        champs: [
          { id: fields[0], label: fields[0], files: extra },
          { id: fields[1], label: fields[1], files: [...extra, replacement] },
        ],
        annotations: [],
      },
      { number: 2, champs: [], annotations: [] },
    ] as unknown as DossierDS88444[];
    const ids = new Map([
      [1, a],
      [2, b],
    ]);
    const sync = async () => {
      const files = await getPiecesJointesPetitionnaire88444(descriptions, mapping, fields, db);
      const candidates = new Map([...files].map(([number, files]) => [ids.get(number)!, files]));
      return synchronize(candidates, descriptions, ids, mapping, fields, db);
    };
    let retry = false;
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.stubGlobal("fetch", async (request: Request) => {
      if (!retry && request.url === replacement.url)
        return new Response(new ArrayBuffer(bytes), {
          status,
          headers: declaredLength ? { "Content-Length": declaredLength } : undefined,
        });
      return new Response(new ArrayBuffer(16));
    });
    const changed = await sync();
    expect(await db(edges).where({ fichier: previous.id }).pluck("dossier")).toEqual([a]);
    expect(await s3HasKey(previous.key)).toBe(true);
    expect(await db("file").where({ name: replacement.filename })).toHaveLength(0);
    expect(changed).toEqual(new Set(withExtra ? [a, b] : [b]));
    expect(await db("action_dossier").where({ dossier: a }).pluck("type")).toEqual(
      withExtra ? ["piece_jointe_importee"] : [],
    );

    retry = true;
    expect(await sync()).toEqual(new Set([a]));
    expect(await sync()).toEqual(new Set());
    const names = await db(edges)
      .join("file", "file.id", "fichier")
      .where({ dossier: a })
      .pluck("file.name");
    expect(names.sort()).toEqual([...extra, replacement].map(({ filename }) => filename).sort());
    expect(await db("action_dossier").where({ dossier: a, type: "champ_modifie" })).toHaveLength(1);
    await expect.poll(() => s3HasKey(previous.key)).toBe(false);
  },
);

test("the same attachment in two DN fields creates one history entry per dossier", async () => {
  const file = await createFichierS3(db, await getTestS3());
  const checksum = randomUUID();
  await db("file").where({ id: file.id }).update({ demarche_numerique_checksum: checksum });
  const a = (await createDossier(db)).id as DossierId;
  const b = (await createDossier(db)).id as DossierId;
  const fields: ChampFormulaire88444[] = ["Diagnostic écologique", "Plan des installations"];
  const mapping = new Map(fields.map((field) => [field, field]));
  const attachment = {
    filename: file.name,
    contentType: "application/pdf",
    checksum,
    byteSizeBigInt: String(file.bytes.byteLength),
  };
  const descriptions = [1, 2].map((number) => ({
    number,
    champs: fields.map((id) => ({ id, label: id, files: [attachment] })),
    annotations: [],
  })) as unknown as DossierDS88444[];
  const ids = new Map([
    [1, a],
    [2, b],
  ]);
  const sync = async () => {
    const files = await getPiecesJointesPetitionnaire88444(descriptions, mapping, fields, db);
    const candidates = new Map([
      [a, files.get(1)!],
      [b, files.get(2)!],
    ]);
    return synchronize(candidates, descriptions, ids, mapping, fields, db);
  };

  expect(await sync()).toEqual(new Set([a, b]));
  expect(await sync()).toEqual(new Set());
  const actions = await db("action_dossier")
    .where({ type: "piece_jointe_importee" })
    .orderBy("dossier");
  expect(actions.map(({ dossier }) => dossier)).toEqual([a, b]);
  for (const action of actions) {
    expect(action.data).toMatchObject({
      notification: true,
      notification_field: `piece:${file.id}`,
    });
  }
});

test("keeps a deduplicated file transferred from dossier A to B in one sync batch", async () => {
  const a = (await createDossier(db)).id as DossierId;
  const b = (await createDossier(db)).id as DossierId;
  const file = await createFichierS3(db, await getTestS3());
  const checksum = randomUUID();
  await db("file").where({ id: file.id }).update({ demarche_numerique_checksum: checksum });
  await db("edge_dossier__fichier_pieces_jointes_petitionnaire").insert({
    dossier: a,
    fichier: file.id,
  });
  const candidates = new Map([[b, [file.id]]]);
  const descriptions = [
    { number: 1, champs: [{ id: "pj", label: "PJ", files: [] }], annotations: [] },
    {
      number: 2,
      champs: [{ id: "pj", label: "PJ", files: [{ checksum }] }],
      annotations: [],
    },
  ] as unknown as DossierDS88444[];
  const field = "Joindre les pièces justifiant de la finalité de la demande";
  const sync = () =>
    synchronize(
      candidates,
      descriptions,
      new Map([
        [1, a],
        [2, b],
      ]),
      new Map([[field, "pj"]]),
      [field],
      db,
    );

  expect(await sync()).toEqual(new Set([a, b]));
  expect(await db("file").where({ id: file.id })).toHaveLength(1);
  expect(
    await db("edge_dossier__fichier_pieces_jointes_petitionnaire")
      .select("dossier", "fichier")
      .where({ fichier: file.id }),
  ).toEqual([{ dossier: b, fichier: file.id }]);
  expect(await s3HasKey(file.key)).toBe(true);
  const actions = await db("action_dossier").whereIn("dossier", [a, b]);
  expect(actions.map(({ dossier, type }) => ({ dossier, type }))).toEqual(
    expect.arrayContaining([
      { dossier: a, type: "champ_modifie" },
      { dossier: b, type: "piece_jointe_importee" },
    ]),
  );
  expect(actions).toHaveLength(2);
  expect(await sync()).toEqual(new Set());
  expect(await db("action_dossier").whereIn("dossier", [a, b])).toHaveLength(2);
});
