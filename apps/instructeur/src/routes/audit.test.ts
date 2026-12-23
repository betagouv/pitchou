import { describe, expect, it } from "vitest";
import { error } from "@sveltejs/kit";
import {
  avisBody,
  comment,
  event,
  mocks,
  prescriptions,
  uploadedFichier,
} from "./audit.testHelpers.ts";

import { DELETE as deleteControle } from "./controle/[controleId]/+server.ts";
import { DELETE as deletePrescription } from "./prescription/[prescriptionId]/+server.ts";
import {
  POST as addCommentaire,
  PUT as updateCommentaire,
} from "./dossier/[dossierId]/commentaires/+server.ts";
import { POST as updateAvis } from "./avis-expert/+server.ts";
import { DELETE as deleteAvis } from "./avis-expert/[avisExpertId]/+server.ts";
import { DELETE as deleteDecision } from "./decision-administrative/[decisionAdministrativeId]/+server.ts";
import { POST as attachment } from "./attachment-autre/+server.ts";
import { POST as bulk } from "./prescriptions-et-controles/+server.ts";

const databaseRoutes = [
  {
    name: "controle deletion",
    run: () => deleteControle(event()),
    mutation: mocks.deleteControle,
    args: ["controle"],
    status: 204,
  },
  {
    name: "prescription deletion",
    run: () => deletePrescription(event()),
    mutation: mocks.deletePrescription,
    args: ["prescription"],
    status: 204,
  },
  {
    name: "comment creation",
    run: () => addCommentaire(event({ content: comment.content })),
    mutation: mocks.addCommentaire,
    args: [7, 42, "Comment"],
    status: 201,
  },
  {
    name: "comment update",
    run: () => updateCommentaire(event(comment)),
    mutation: mocks.updateCommentaire,
    args: [7, 42, comment.id, "Comment"],
    status: 204,
  },
  {
    name: "avis update without files",
    run: () => updateAvis(event(avisBody())),
    mutation: mocks.updateAvis,
    args: [expect.objectContaining({ id: "avis", dossier: 42 })],
    status: 204,
  },
  {
    name: "bulk prescriptions and controles",
    run: () => bulk(event(prescriptions)),
    mutation: mocks.bulk,
    args: [prescriptions],
    status: 204,
  },
];

describe.each(databaseRoutes)("$name audit", ({ name, run, mutation, args, status }) => {
  it("commits the mutation, author lookup, audit and metric on the same connection", async () => {
    const response = await run();
    expect(response.status).toBe(status);
    if (status === 201) expect(await response.json()).toEqual(comment);
    expect(mutation).toHaveBeenCalledWith(...args, mocks.transaction);
    if (name !== "avis update without files")
      expect(mocks.author).toHaveBeenCalledWith(7, mocks.transaction);
    expect(mocks.transaction.mock.calls).toEqual([
      ...(name === "comment update"
        ? [["commentaire"]]
        : name === "avis update without files"
          ? [["avis_expert"]]
          : []),
      ["action_dossier"],
      ["evenement_metrique"],
    ]);
    expect(mocks.database).not.toHaveBeenCalled();
    expect(mocks.queueNotifications).toHaveBeenCalledWith(mocks.transaction, ["recorded-action"]);
    expect(mocks.commit).toHaveBeenCalledOnce();
    expect(mocks.rollback).not.toHaveBeenCalled();
  });

  it.each(
    name === "avis update without files" ? ["audit", "metric"] : ["author", "audit", "metric"],
  )("rolls back on %s failure", async (stage) => {
    const failure = new Error(`${stage} failed`);
    if (stage === "author") mocks.author.mockRejectedValueOnce(failure);
    else if (stage === "audit") mocks.insert.mockRejectedValueOnce(failure);
    else mocks.insert.mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);
    await expect(run()).rejects.toBeDefined();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledOnce();
  });

  it("rejects unauthorized access before mutating or auditing", async () => {
    mocks.access.mockImplementationOnce(() => error(403, "Forbidden"));
    await expect(run()).rejects.toMatchObject({ status: 403 });
    expect(mutation).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});

it("does not audit a comment update rejected by the ownership check", async () => {
  mocks.updateCommentaire.mockResolvedValueOnce(false);
  await expect(updateCommentaire(event(comment))).rejects.toMatchObject({ status: 403 });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.rollback).toHaveBeenCalledOnce();
});

it.each([
  { decision_administrative: null },
  { decision_administrative: "invalid" },
  { id: "00000000-0000-4000-8000-000000000003" },
  { description: { text: "invalid" } },
  { article_number: "a".repeat(256) },
  { due_date: "2026-02-29" },
  { compensated_surface: 1.5 },
  { avoided_individus: -1 },
  { avoided_nids: 2147483648 },
  { controles: "invalid" },
  { controles: [null] },
  { controles: [{ prescription: "another prescription" }] },
  { controles: [{ comment: "invalid\0text" }] },
  { controles: [{ controle_date: "2026-02-31T12:00:00Z" }] },
])("rejects invalid import fields before starting a transaction: %j", async (fields) => {
  const rows = [...prescriptions, { ...prescriptions[0], ...fields }];
  await expect(bulk(event(rows))).rejects.toMatchObject({ status: 400 });
  expect(mocks.database.transaction).not.toHaveBeenCalled();
});

it.for([new FormData(), {}, [{}], [null]])(
  "rejects malformed batches before taking the write lock: %j",
  async (body) => {
    await expect(bulk(event(body))).rejects.toMatchObject({ status: 400 });
    expect(mocks.database.transaction).not.toHaveBeenCalled();
  },
);

it("does not audit a failed bulk insert", async () => {
  mocks.bulk.mockRejectedValueOnce(new Error("Invalid controle"));
  await expect(bulk(event(prescriptions))).rejects.toMatchObject({ status: 500 });
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.rollback).toHaveBeenCalledOnce();
});

const fileRoutes = [
  { name: "avis upload", run: () => updateAvis(event(avisBody(true))), mutation: mocks.uploadAvis },
  { name: "avis deletion", run: () => deleteAvis(event()), mutation: mocks.deleteAvis },
  { name: "decision deletion", run: () => deleteDecision(event()), mutation: mocks.deleteDecision },
  {
    name: "attachment upload",
    run: () => attachment(event({ dossier: 42, type: "Autre", files: [uploadedFichier] })),
    mutation: mocks.attachment,
  },
];

describe.each(fileRoutes)("$name audit", ({ run, mutation }) => {
  it("commits the file reference and its historique together", async () => {
    const response = await run();
    expect(response.ok).toBe(true);
    if (mutation === mocks.attachment) expect(await response.json()).toEqual(["attachment-id"]);
    expect(mutation).toHaveBeenCalledOnce();
    expect(mutation.mock.calls[0]!.at(-1)).toBe(mocks.transaction);
    expect(mocks.database).not.toHaveBeenCalled();
    expect(mocks.commit).toHaveBeenCalledOnce();
    expect(mocks.rollback).not.toHaveBeenCalled();
  });

  it("rolls back file reference changes if recording their historique fails", async () => {
    const failure = new Error("audit failed");
    mocks.insert.mockRejectedValueOnce(failure);
    await expect(run()).rejects.toBe(failure);
    expect(mutation).toHaveBeenCalledOnce();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledOnce();
  });

  it("rejects unauthorized access before touching files", async () => {
    mocks.access.mockImplementationOnce(() => error(403, "Forbidden"));
    await expect(run()).rejects.toMatchObject({ status: 403 });
    expect(mutation).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
