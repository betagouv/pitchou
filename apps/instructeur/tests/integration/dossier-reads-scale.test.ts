import { expect, test } from "vitest";
import {
  getDossiersListPage,
  getDossiersListOptions,
} from "@pitchou/server/database/dossier/list.ts";
import { getRelationSuivis } from "@pitchou/server/database/capabilities.ts";
import { getDossierReviewSnapshot } from "@pitchou/server/database/notification/snapshot.ts";
import { listDossiersForAdmin } from "@pitchou/server/database/dossier_admin/list.ts";
import { createInstructeurWithCapToGroup } from "../factories/index.ts";
import { sessionUserId } from "../helpers/auth.ts";
import { db } from "../setup/db.ts";
import { INTEGRATION_BASE_URL } from "../setup/integration-global.ts";

test.skipIf(process.env.PITCHOU_RUN_PREVIEW_SCALE !== "1")(
  "keeps page and detail responses bounded with 25k Onagre dossiers, 250k impacts and 200k actions",
  async () => {
    const actor = await createInstructeurWithCapToGroup(db);
    const user = sessionUserId(actor.cap);
    await db.raw(`insert into dossier(name,source,primary_department,departments,ddep_depot_date)
      select 'Synthetic '||n, 'onagre','75','["75"]', current_date-(n%3650)
      from generate_series(1,25000)n`);
    await db.raw(
      `insert into edge_groupe_instructeurs__dossier(dossier,groupe_instructeurs,access_level)
      select id, ?, 'instruct' from dossier`,
      [actor.groupeId],
    );
    await db.raw(
      `insert into edge_personne_follows_dossier(dossier,personne)
      select id, ? from dossier where id%4=0`,
      [user],
    );
    await db.raw(`insert into evenement_phase_dossier(dossier,phase,timestamp)
      select id,'Contrôle',now() from dossier`);
    await db.raw(`insert into onagre_dossier_note(dossier,content,source_key,kind)
      select id,'Nom : Example',id::text,'demande_creator' from dossier`);
    await db.raw(`insert into impact_espece(dossier,cd_ref,classification)
      select id,((id+i)%6000+1)::text,'oiseau' from dossier,generate_series(1,10)i`);
    await db.raw(`insert into espece_protegee_reference
      (cd_ref,classification,noms_scientifiques,noms_vernaculaires,cd_type_statuts)
      select n::text,'oiseau',array['Scientifique '||n],array['Oiseau '||n],array['PN']
      from generate_series(1,6000)n`);
    await db.raw(`insert into espece_bdc_statut
      (cd_ref,cd_nom,cd_type_statut,cd_doc,doc_url,full_citation)
      select n::text,n::text,'PN',i::text,'https://example.org/'||i, repeat('Citation ',25)
      from generate_series(1,6000)n,generate_series(1,3)i`);
    await db.raw(`insert into action_dossier(dossier,type,data,author_petitionnaire,created_at)
      select id,'modified',jsonb_build_object('notification',n%4=0,'field','name'),n%2=0,
        now() - n*interval '1 day' from dossier,generate_series(1,8)n`);
    await db.raw("analyze");
    const measurements: Record<string, number> = {};
    async function measure<T>(name: string, run: Promise<T>) {
      const start = performance.now();
      const result = await run;
      measurements[name] = Math.round(performance.now() - start);
      return result;
    }
    const response = await fetch(INTEGRATION_BASE_URL + "/api/especes-protegees?documents=0", {
      headers: { "Accept-Encoding": "gzip" },
    });
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(Number(response.headers.get("content-length"))).toBeLessThan(200_000);
    const species = await response.json();
    expect(species).toHaveLength(6000);
    expect(species[0]).not.toHaveProperty("statuts_protection");
    const page = await measure("page", getDossiersListPage(user, new URLSearchParams(), "all", db));
    expect(page.total).toBe(25000);
    expect(page.items).toHaveLength(10);
    expect(page.items[0].especesImpacteesCD_REF).toHaveLength(10);
    expect(page.notifications).toHaveLength(10);
    const followed = await measure(
      "followed",
      getDossiersListPage(user, new URLSearchParams(), "followed", db),
    );
    expect(followed.total).toBe(6250);
    const id = followed.items[0].id;
    const relations = await measure("followers", getRelationSuivis(user, db, { dossierId: id }));
    expect(relations).toEqual([{ personneEmail: actor.email, followedDossierIds: [id] }]);
    const snapshot = await measure("detail", getDossierReviewSnapshot(id, user, false, db));
    expect(snapshot?.notificationSnapshot?.dossier).toBe(id);
    const options = await measure("options", getDossiersListOptions(user, "all", db));
    expect(options.assignedDepartments).toEqual(["75"]);
    const search = await measure(
      "search",
      getDossiersListPage(user, new URLSearchParams("q=synthetic+57"), "all", db),
    );
    expect(search.items).toHaveLength(10);
    for (const query of ["q=oiseau+scientifique", "sort=lastModified", "nouveaute=oui"]) {
      const result = await measure(
        query,
        getDossiersListPage(user, new URLSearchParams(query), "all", db),
      );
      expect(result.total).toBe(25000);
      expect(result.items).toHaveLength(10);
      expect(result.notifications).toHaveLength(10);
    }
    const admin = await measure("admin", listDossiersForAdmin({ page: 1, pageSize: 50 }, db));
    expect(admin.total).toBe(25000);
    expect(admin.dossiers).toHaveLength(50);
    console.info("Onagre 25k read durations (ms)", measurements);
  },
  120_000,
);
