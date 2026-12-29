# Onagre import reference

## Current project and demande model

Each Onagre demande becomes a separate Pitchou dossier. A project groups those dossiers for navigation. Each dossier has its own routing, manual overrides and individual grants. The selector shows only dossiers the current user can read.

The local importer accepts version 2 project files: `identity` identifies the Onagre `projet`, `proposal.name` is its shared title, and `demandes` contains the independently prepared demandes. Each demande retains its version 1 identity, source rows, evidence, mapping decisions, issues and related records, plus a `label` for the selector. Its `proposal.dossier` no longer contains `name`: the importer derives that from the project title. Selector labels use the original Onagre code followed by the prepared location. `omittedDemandes` lists known siblings outside the prepared sample set; it does not authorize their import or deletion.

See [the structural schema](project.schema.json). `validateProjects` additionally verifies cross-project identities, duplicate demands, prepared records and the existing field/reference allowlists before writing. Keep the original version 1 files. The conversion command writes new files and refuses to overwrite an existing project:

```sh
# On the feat/onagre-workspace branch:
node scripts/onagre/group-projects.mjs .fleet/onagre/migration/projects .fleet/onagre/migration/dossiers/example.json
```

Review edits now belong in the project files. To rerun legacy preparation helpers, generate a new candidate directory and reconcile its changes with those reviewed project files. Do not regenerate over manual decisions or reset the database. The original team-rule snapshots remain intact; the project file records the owner's later grouping decision as an explicit override.

## Compatibility after the group-assignment merge

The importer now uses the shared application routing and access services in the same Knex transaction as its prepared SQL writes. It acquires the access lock before resolving the reviewer, links selected demandes to their projects and calls `recalculateAssignments` with `silent: true` after the complete batch. It neither calls the removed `pitchou_can_instruct` function nor writes effective group edges directly.

After routing, a demande left without any instructor group falls back to the group of its Onagre service: the service of the demande creator (`demandes.acteursid` → `acteurs.servicesid`), or `projet.servicecoordinateurid` for an initial demande. The owner-validated correspondence is `groupNameByService` in `local-import/serviceGroups.mjs`; it applies only to groupless demandes. The creator's type is not considered: a national administrator follows their service like any other creator. Unmapped services (DGALN, DOSE, and DREAL Bretagne whose group is archived) stay without a group; DDPP 22 uses the DDTM 22 group and TAAF the `TAAF` group. The importer creates a permanent `dossier_group_override` (`include`, `instruct`) and records it in the identity ledger as `dossier_group_override`. The importer resolves the service independently for every demande, regardless of the order in which the project was received. A project never holds a Démarche Numérique dossier: a project with any candidate is not imported. Once created for a demande, the override is never recreated, even after an admin removes it. An existing override for the same pair is left as is. A renamed source service or a missing active group stops the import. The report gives `serviceGroup` with the reason (`unmapped_service`, `override_removed`, `existing_override`…) for demandes left without their own group.

`dossier.service_coordinateur_dau` holds the name of the service coordinating the DAU, as written in Onagre: `demandes.servicecoordinateurdauid` → `services.nomservice`. It stays null for an initial demande and for a demande without such a service, even when `demandes.dau` is true. The importer stops when the referenced service has no name in the source rows. A replay fills the field of dossiers imported before it existed, and accepts a value already set to the same name; a different name is a conflict.

Existing group rules and overrides determine the assignment on every import. Supplying a reviewer adds a direct instruction grant for local review. Following a dossier is a separate, manual action. Replay with a reviewer refuses to recreate that reviewer's changed or revoked grant. Explicit group overrides and human edits are retained. See [the transaction contract](../../documentation/application-routing.md). Ask the owner about unresolved mapping or selection decisions.

Local databases that applied an intermediate version of the assignment branch may have a different schema despite recording similarly named migrations. Check migration history and actual tables before running migrations; a successful code merge does not upgrade the database.

## Run locally

`local-import.mjs` imports JSON proposals into the existing development database without resetting it. It accepts only `NODE_ENV=development`, the `dev` database user and `localhost:<port>/especes_pro_3731` or `127.0.0.1:<port>/especes_pro_3731`. The port defaults to 5434; set `ONAGRE_LOCAL_DB_PORT` to use another one (for example 5432 with `compose.dev.yml`). `DATABASE_URL` must use exactly that port. It rejects staging and connection-string overrides. This is a local review tool, not the production migration runner.

Run from the repository root with explicit sample files:

```sh
node --env-file=.env --import tsx scripts/onagre/local-import.mjs backups/onagre/migration/full/projects/example.json
node --env-file=.env --import tsx scripts/onagre/local-import.mjs --apply backups/onagre/migration/full/projects/example.json
```

To add an individual review grant, pass the email of an active local instructeur before the project files. Group routing also runs when the email is omitted.

Without `--apply`, the transaction rolls back. PostgreSQL sequences can still advance during a dry run. With `--apply`, all selected dossiers commit together. `ONAGRE_LOCAL_REPORT` optionally writes a private JSON report; point it inside the ignored workspace.

## Reconcile existing records before importing

An existing Pitchou record may have come through Démarche Numérique and still represent an Onagre demande. Its `source` value is not proof that it is safe to import again. The reference can contain a demande code, a project code, several codes, surrounding text or typographical differences.

Generate a read-only report against the pinned local development database:

```sh
node --env-file=.env --import tsx scripts/onagre/reconcile.mjs \
  .fleet/onagre/migration/full/projects .fleet/onagre/reconciliation.json
```

The command validates prepared projects and writes private JSON and CSV reports. Empty projects are explicitly listed as skipped. It does not create importer identities, modify business data or upload files. It reports complete normalized references and exact or similar names within a shared department. Name similarity is only a review signal. A missing candidate does not establish that a project is new, particularly when existing references or locations are missing.

The prepared importer blocks unresolved candidates before inserting records. The check covers the whole source project, including known sibling references outside the selected demandes. It runs under a database lock before writes, so concurrent changes cannot bypass it. It includes the candidates in `ONAGRE_LOCAL_REPORT` on failure.

Only the relevant importer's stable identity registry permits replay; `source = 'onagre'` alone never grants ownership. Importer-owned sibling demandes remain independent. No existing Démarche Numérique record is adopted, overwritten or automatically merged. Review must distinguish the same demande, a different demande belonging to the same project, and unrelated projects. Linking an Onagre demande to an existing record is not supported here: a project with any candidate is not imported.

A refused project and its candidates are kept in three places: the reports (`failures[].reconciliation` of each staging or production run report, `projects` of a local report), the archived bundles and project files, which hold the project's full source, and the outputs of `reconcile.mjs`. Importing such a project once its candidates are reviewed as unrelated, or completing the matching Démarche Numérique dossier with its Onagre data, is a development for after the production import, as for the Onagre files: no reviewed dismissal list exists today (the former `excluded_candidate` list and `link-existing` were removed in 6c0b5712). Do not get round the check by editing the prepared names.

To supply original files, set `ONAGRE_ATTACHMENT_MANIFEST` to an ignored JSON
file with entries containing `sourceId` (the Onagre piece ID), `path`, `sha256`
and `mediaType`. The default importer run previews additions and conflicts in
its report. An applied run verifies every supplied checksum before recording and
uploading a file. Unavailable originals are reported separately.

Only the prepared `avis_expert` records are imported. Onagre's service saisines
and optional opinions are not kept.

Prepared demandes leave `proposal.dossier.depot_date` null: the importer derives it from the immutable source rows as the earliest of `projet.datereceptionprojet` and the demande's `ddep_depot_date` (its `demandes.datereception`), stored at midnight UTC. It stays null only when both dates are missing.

Within each demande, `proposal.dossier` contains prepared business fields and `proposal.records` contains related records. Each related record has a stable `sourceKey`, a supported `table` and `values`. Prescriptions also specify an earlier decision's `parentSourceKey`. The importer validates an allowlist of tables and columns. It reads prepared values, never interprets mapping prose or calls an LLM. Reports include both the project UUID and each demande's existing-style dossier ID.

`main_activite` accepts an existing Pitchou activity code or reviewed label. The importer resolves it against the target database's activity referentiel and stores its canonical label, as Pitchou expects. Unknown or ambiguous activities stop the import; it never creates a new activity.

Supported prepared records include `decision_administrative`, `prescription`, `avis_expert`, `commentaire` and `evenement_phase_dossier`. Optional `proposal.speciesImpacts` entries populate the existing species impact table, without a species spreadsheet: imported impacts have a null `source_file` (see [Repeat imports](#repeat-imports)). Prepared porteurs and contacts use the dedicated structures below. The original-file manifest supplies attachment bytes. Draft proposals are accepted for local review. Approval statuses do not authorize production writes.

Migration constraint: adding a database field, UI field or other extension to Pitchou requires the owner's explicit prior consent. A missing destination for an Onagre value does not authorize extending Pitchou. First consider existing fields, comments or retaining the value only in the private source archive.

Ask the owner about general mapping questions first: they may already know the answer. An answer does not automatically approve a mapping or execute an import: reconcile it with the reviewed project proposals first. Keep real examples in the private workspace, never in committed seed data.

Straightforward mappings and mappings already validated by the team may be implemented directly in existing destinations. Ask the owner to resolve general ambiguities, not each individual match: apply agreed rules on a best-effort basis and retain case-specific evidence and uncertainty privately. Original Onagre attachment binaries are pending delivery from the Onagre team; metadata alone must not be presented as an available file.

## Porteurs and contacts

Prepare identities by reading all relevant source columns together. Name fields can contain organisations or functions; `precisionpetitionnaire` and addresses can identify the actual organisation. Do not mechanically concatenate conflicting identities. Keep the choice, source fields and alternatives in each private JSON's decisions.

The importer then applies the owner's pétitionnaire decision of 25 November 2026 from the retained source rows (`actors/source.mjs`). The branch is `projet.petitionnairesid` → `petitionnaires.categorieid` → `categorie.typepersonne`:

- **Personne Morale**: the prepared porteur applies unchanged. `prenompersonne`/`nompersonne` become a person with the `beneficiaire` involvement, kept as is (even `0` or an organisation name), without role, with `adressepetitionnaire` and `telephoneportablepetitionnaire` or else `telephonepetitionnaire`. Its email is a valid `adressemailpetitionnaire`, otherwise a valid `adressemailchefprojet` only when `nomcoordinateur` is empty.
- **Personne Physique**: the porteur is the person from `prenompersonne`/`nompersonne`, without role, with `adressepetitionnaire`, `telephoneportablepetitionnaire` or else `telephonepetitionnaire`, and a valid `adressemailpetitionnaire`, otherwise `adressemailchefprojet` only when its local part contains the last name and the first name or its initial.
- In both branches, a non-empty `nomcoordinateur` becomes a `personne_contact` with a valid `adressemailchefprojet`. The leading civility is removed, uppercase words form the last name and the other words the first names; without that signal, the last word is the last name.
- An unknown category keeps the prepared porteur and contacts.

Empty values, whitespace and `0` count as empty, except the Bénéficiaire's names. Person fields are limited to 255 characters: an over-long `adressepetitionnaire` is truncated (six demandes in the current files), and any other over-long value is refused at validation. `qualificationpersonne` is not imported. When the decision applies, earlier prepared contacts (`applicant-contact`) are removed on replay; one edited, reassigned or shared since then stops the import for reconciliation instead.

The owner approved importing identifiable people as `personne_contact`, without accounts or access rights. `personneshabilitees` remains excluded, including from comments. A porteur may be a personne physique or a personne morale; the source category and contextual evidence determine which.

- `proposal.contacts` is an optional array of `{ sourceKey, values }`. Each stable source key identifies a prepared person within that demande. Values explicitly contain `first_names`, `last_name`, `email`, `address`, `phone`, `role`, with null for absent data. These create `personne_physique` and `dossier_acteur` records. Identical names across demandes are not automatically merged.
- `proposal.porteur` is optional, or null to clear an imported porteur. For `type: "personne_physique"`, `values` uses the same person fields. For `type: "personne_morale"`, provide `siret`, `values` (`legal_name`, `address`, `postal_code`, `insee_code`, explicitly nullable), and `verification: { status: "verified", reason, sources: [httpsUrl] }`.
- For a personne morale without a verified SIRET, the prepared files use `type: "organisation"` and `values: { name, address, siren, verification_status, source, source_reference, verification_evidence }`. All seven fields are required, with explicit nulls for absent nullable values. The importer writes only `name` (nonblank), `address` and `siren` (null or nine digits) to `personne_morale_sans_siret`; the other fields are ignored. Each demande owns its personne morale sans SIRET, even when another demande has the same name or SIREN.
- Research SIRETs using reliable organisation and establishment evidence, including historical addresses. Do not substitute the current headquarters for a verified historical establishment. Cache registry results and evidence privately for reuse across projects. Keep declarations, missing and ambiguous identifiers explicit in the private preparation decisions. Once a SIRET is verified, replace the prepared organisation porteur with `type: "personne_morale"` and its establishment evidence. Replay replaces the imported porteur relationship; the database then deletes the former personne morale sans SIRET record, and the importer forgets its identity, so a later return to an organisation creates a new record. Sample success is not a full-dump coverage estimate.
- The same SIRET reuses the canonical porteur. Existing unowned enterprises are reused without changing their metadata. Importer-owned enterprises, personnes morales sans SIRET and people use three-way field reconciliation, preserving local edits and rejecting conflicts. A manually replaced porteur survives unchanged replay. A contact removed from the dossier in Pitchou stays removed: replay reports its person and contact as `deleted` and never recreates them. Reassigned contact links, changed porteur relationships and newly shared imported people or personnes morales sans SIRET require reconciliation. Removing a contact from a JSON retains it and reports it, rather than silently deleting it.

No new business tables, UI fields or account privileges are introduced by this mapping.

Owner feedback on a sample applies to every applicable sample and to future preparation. Apply shared rules with `prepare-fields.mjs` (on the `feat/onagre-workspace` branch), refresh all sample JSON proposals, then reimport the review set. Report missing source values separately from mappings awaiting a decision or not yet implemented. Never infer a dossier's location from `projet.communesid`, which may be the applicant's address. Using explicit project-location links as a fallback requires an owner decision.

Demande selector labels use `Onagre code — location`: commune names with department codes when known, otherwise department names and codes, or the code alone when no location is known. Only prepared project locations are used, never applicant addresses. Missing Onagre references require review. Long commune lists fall back to departments to fit the existing label field. This owner decision supersedes the earlier numbered-project-title labels. The original reference also remains in `onagre_demande_identifier`; source IDs still determine import identity because codes can be reused. Each imported demande is named after its project followed by the last three digits of its reference, « Effarouchement oiseaux aéroport 005 » for 2021-01158-041-005 (owner decision, 4 December 2026); a demande without a reference keeps the project name. Replay renames already imported demandes unless their name was edited since.

## Repeat imports

`prepare-species.mjs` (on the `feat/onagre-workspace` branch) resolves source TAXREF identifiers only when the current protected-species reference also recognizes the source scientific name, including synonyms. Impact types are matched on the Onagre label, then on the European code (see below), within the resolved classification. An explicit `impactTypeBySourceKey` choice can select only among the types matched by label. When contextual source evidence clarifies a generic activity, `activityInterpretationBySourceKey` can supply the interpreted label together with a reason and source evidence references. Store these decisions in the private JSON and preserve the raw source unchanged; a scientific purpose alone does not establish immediate release. Unresolved taxa remain in the private review report and are also preserved in Onagre-labelled comments with their original scientific name and activity labels, including broader taxonomic groups and taxa absent from the current catalogue. These comments do not create a structured impact, substitute a species, or imply a protection status. Positive description counts are assigned once, only to a single impact allowing the same unit, with no unknown competing impact or conflicting/missing linked result. Ambiguous counts, zeros, ranges and surface components remain in Onagre-labelled comments and the private review report; results are labelled separately. Specimens are never converted to eggs, and shared capture/release counts are never duplicated. The owner-approved motor-vehicle correspondence is enabled explicitly with `motorVehicleNonBird`; it applies only to non-bird impacts allowing a pursuit criterion. Source methods without an applicable destination remain available for labelled comments. Species notes and male/female counts are preserved as labelled source comments even when the taxon cannot be matched; they do not create a structured impact or a total quantity.

The prepared `…:species-review` comment (« Onagre · Précisions sur les espèces et impacts ») is kept for administrators only (owner decision, 2 December 2026). The importer writes it to `onagre_dossier_note` (`kind = species_precision`), shown in the admin dossier's **Notes Onagre** tab, never in the instructors' comments. Prepared files keep `table: "commentaire"`; `local-import/notes.mjs` redirects the record. A note previously imported as a comment is moved on replay with its creation date, unless the comment was edited.

The importer also writes a `demande_creator` note naming the Onagre actor who created the demande (owner decision, 3 December 2026), shown first in **Notes Onagre** as « Créateur de la demande ». Instructors see only the creator's name, read from this note, as « Créateur de la demande dans Onagre » in **Informations du projet** (owner decision, 9 December 2026); restricted cross-service viewers do not receive it. The importer no longer writes the creator as a comment in the instructors' thread; comments imported before that (`…:creator-comment`) are left as they are and listed in the report's `retainedRemovedRecords` on each replay. It follows `demandes.acteursid` → `acteurs` and lists the name as is (including deactivated `### … - Ne pas utiliser` accounts, which instructors see as the bare name), `mail`, `mailcontact` and `mailcontactinterim` only when they differ from the emails already listed, `services.nomservice` and `typesacteur.libtypesacteur`. Initial demandes prepared from `projet` have no creator and get no note. Already imported demandes receive the note on replay.

Impact types fall back on the European reporting code (owner decision, 4 December 2026). The label match against `impact_type.activites_onagre` comes first; production has its spelling errors fixed. When the label gives no single type, `activites.codeactivites` is compared with `impact_type.code_europeen` within the species classification. An ambiguous label keeps only the candidates sharing that code, so « Capture de spécimens » becomes P-20 (code 20) or P-3 (code 3). A label with no match takes every type of that code, even when the Pitchou wording fits loosely, for example code 40 → P-40 for « Coupe délibérée… ». Codes shared by several types use a default: 2 → P-2-2 and 70 → P-70-3, because the Onagre activities under these codes are transport and trade, and 4 → P-4-1, which at least keeps code 4 for European reporting. A code absent from the species classification, such as a Habitats activity declared for a bird, or an activity without a code (« Autres Faune ») still gives no type. Each type found through the code adds an admin note naming the activity, the code and the chosen type.

When the species is verified but the impact type is ambiguous, unknown or absent, prepare `impact_type: null`. Pitchou already displays these rows under “Type d’impact non renseigné”. Leave type-dependent criteria empty and retain the source activity and unresolved choice in the private JSON. An unresolved species identity remains excluded until it can be matched reliably.

Each species entry has a stable `sourceKey` derived from its source description and activity, and explicit nullable `values`. A description with no activity link uses `activites:unspecified`; do not invent a source activity ID. Resolving the type for an existing source activity updates the same impact identity. Adding source activity links to a previously unlinked description requires reconciling the old unspecified identity, like other removed impact identities. The importer validates references again against the local database. Onagre provides no species file, so imported impacts have a null `source_file` and the dossier has no species attachment: Pitchou offers no original file to download. An earlier version generated an XLSX for each dossier; replay detaches that workbook from the dossier and its impacts and keeps the file record. A species attachment changed locally since the earlier import raises a conflict to reconcile instead. Without a species attachment, an imported dossier is not listed for the GeoMCE declaration, which reads species from that file.

Several Onagre activities can give the same Pitchou impact. The import writes the impacts of a dossier whose values are all identical as one `impact_espece` row, since a unique index refuses duplicates without a source file. Its `onagre_activity` lists the label of each activity once, separated by « ; ». The other source impacts have the status `merged` and the `targetId` of that row, or `deleted` when that row was deleted in Pitchou. Replaying a dossier whose duplicates were deleted keeps the remaining row and adds the missing labels to it. Merging assumes that the Onagre data no longer changes: an impact merged on its first import has no identity of its own, so its removal from the source is not detected.

Only `--apply` uploads Onagre attachment bytes, exclusively to local storage on port 9000 in `pitchou-dev`, after all database checks and before commit. A failed commit can leave an unused local object. Missing objects can be restored by rerunning.

Species imports reject edited impacts, unowned impacts next to imported ones and removed impact identities until explicitly reconciled. This is stricter than ordinary fields, whose unchanged proposals preserve local edits. A species file uploaded in Pitchou replaces every impact of the dossier: once no imported impact remains, the local list wins and replay reports the proposed impacts as `deleted`.

A private `onagre_import.identity` table records project, demande, membership, local review grant and child identities, target IDs and previous imported values in the same transaction as the business records. Demande and child keys remain unchanged from version 1, so grouping existing owned imports does not require recreating them. Existing unowned group memberships are rejected.

- An unchanged proposal reuses the existing dossier and child IDs.
- A changed proposal updates fields that have not been edited locally.
- An unchanged proposal preserves local edits.
- Conflicting changes stop and roll back the entire selected batch.
- A missing managed field is rejected. Use an explicit null to clear it.
- Related records removed from the JSON are retained and listed in the report. No implicit deletions occur.
- A demande omitted from a later project file keeps its data and membership. Changed or deleted memberships require explicit reconciliation.
- An imported record deleted in Pitchou is a local edit: a decision (with its prescriptions, including ones the source adds later), a prescription, an expert opinion, a comment, an admin note, a contact, an attachment, a species impact or a phase event stays deleted, even when the source changes. Replay reports it with the status `deleted` and keeps its identity, so it is never recreated. A phase event whose date was changed in Pitchou counts as deleted. Reassigned records, and deleted dossiers, projects, people or enterprises, still require explicit resolution (see [Resolving a conflict](#resolving-a-conflict)).
- Existing unowned dossiers with the same Onagre code are not automatically adopted. A look-alike dossier created after the import never blocks the replay of an imported demande; a project that would create a new demande is still checked against it.

### Reading the import report

The local report (`ONAGRE_LOCAL_REPORT`) has one entry per demande in `dossiers`, with its Pitchou `dossierId`, its `sourceKey` (`onagre-national:demandes:<id>`) and one outcome per record: `sourceKey`, `table`, `targetId`, `status`, `preserved` and `updated`. The bundle report of a staging or production run (see [RUNBOOK.md](RUNBOOK.md#reports)) groups the same information by demande.

- **Duplicates and duplicate candidates.** A project with look-alike Pitchou dossiers is not imported. The local report then holds `status: "reconciliation_required"` and `projects`; a bundle report has one `failures` entry per project, with `reconciliation`. Each entry gives the Onagre `projectId` and `projectName`, and `candidates`: the Pitchou `dossierId`, its `reference` and `name`, the matched Onagre `demandeIds`, and the `reasons` (`demande_reference`, `project_reference`, `same_name_and_department`, `similar_name_and_department`). `reconcile.mjs` lists the candidates of every project before an import.
- **Updated fields.** A field the source changed and Pitchou did not is written and listed in the outcome's `updated`; a bundle report lists it as `<sourceKey>.<field>` in the demande's `updated`. The import adds no entry to the dossier's history, so this list is the record of what a correction changed.
- **Preserved fields.** A field edited in Pitchou and left unchanged by the source is kept and listed in the outcome's `preserved`; a bundle report lists it as `<sourceKey>.<field>` in the demande's `preserved`. The project's own fields, updated or preserved, appear once, under the project key.
- **Deletions.** A record deleted in Pitchou has the status `deleted`; a bundle report lists its source key in the demande's `deleted`. Records removed from the source but kept in Pitchou are listed in `retainedRemovedRecords`.
- **Unmapped services.** `serviceGroup` describes a demande left without its own instructor group: `without_group` with its `reason` (`unmapped_service`, `override_removed`, `existing_override`…).
- **Attachments.** `enrichment.unavailableAttachments` lists the Onagre pieces (`sourceId`, `name`) with no original file; `enrichment.conflicts` lists pieces not linked because the dossier already has a file of that name.

### Listing what changed in Pitchou since the import

`onagre_import.identity.last_fields` holds the values the import last wrote. This read-only query lists the fields whose Pitchou value now differs, for one table; `_date` fields are compared on their first ten characters, as the importer does:

```sql
SET timezone = 'UTC';
SELECT i.dossier_key, i.source_key, i.target_id, f.key AS field,
  f.value AS imported, to_jsonb(t) -> f.key AS current
FROM onagre_import.identity i
JOIN public.dossier t ON t.id::text = i.target_id
CROSS JOIN LATERAL jsonb_each(i.last_fields) f
WHERE i.table_name = 'dossier'
  AND CASE WHEN f.key LIKE '%\_date'
    THEN left(f.value #>> '{}', 10) IS DISTINCT FROM left(to_jsonb(t) ->> f.key, 10)
    ELSE f.value IS DISTINCT FROM to_jsonb(t) -> f.key END
ORDER BY i.dossier_key, i.source_key, field;
```

Replace `dossier` in both places with `projet`, `decision_administrative`, `prescription`, `avis_expert`, `commentaire`, `onagre_dossier_note`, `personne_physique`, `personne_morale_sans_siret`, `dossier_acteur`, `other_attachment` or `impact_espece`; for `entreprise`, join on `t.siret = i.target_id`. The same table name lists the imported records deleted in Pitchou:

```sql
SELECT i.dossier_key, i.source_key, i.target_id
FROM onagre_import.identity i
WHERE i.table_name = 'decision_administrative'
  AND NOT EXISTS (SELECT 1 FROM public.decision_administrative t WHERE t.id::text = i.target_id);
```

A JSON comparison can report a value the importer considers equal, such as a number stored as text. The authoritative list is a dry run of the last applied bundle (or project files): it changes nothing, and its report lists every field edited in Pitchou as preserved and every deleted record as `deleted`.

### Linking Onagre files later

The original Onagre files can be linked after the import, once delivered. Four things keep that possible:

- the registry `onagre_import.identity`, kept after the import, maps each demande to its dossier: the row with `table_name = 'dossier'` and `source_key = dossier_key = 'onagre-national:demandes:<id>'` has the `dossier.id` as `target_id`;
- the archived project files and bundles keep each demande's `source.rows.piecesjointes`, with the Onagre piece ID `piecesjointesid` and its file name `nompj`;
- the reports list, per demande, the pieces imported without their file in `enrichment.unavailableAttachments` (`sourceId`, `name`);
- replaying the same project files or bundle with `ONAGRE_ATTACHMENT_MANIFEST` creates, for each piece of the manifest, one `file` and one `other_attachment` (« Pièce jointe Onagre ») on its dossier. Their identities (`onagre-national:piecesjointes:<id>:attachment` and `…:file:<sha256>`) prevent duplicates on later replays; an attachment deleted in Pitchou stays deleted, and a piece whose name the dossier already has is reported in `enrichment.conflicts` instead of being linked.

A new manifest changes the progress key of a bundle, so the replay goes through every project again. Current limit: the manifest and the files it lists must be inside the ignored workspace of a Git checkout, which the importer checks with Git. The Scalingo one-off container is not such a checkout, and `scalingo run --file` uploads at most 100 MiB per file, so files cannot yet be linked on staging or production. Loading the files from a bucket is a task for after the production import.

### Resolving a conflict

A replay stops on a project when Pitchou and the source both changed the same data since the last import; its batch writes nothing. `onagre_import.identity.last_fields` holds what the import last wrote. Decide with the owner which side wins, run the matching recipe below in one reviewed transaction on the target database, then replay. These recipes are the only manual changes the registry accepts. `local-import/conflicts.test.mjs` runs each SQL block of this section as written: it reproduces the error on a disposable database, applies the SQL and replays. The CI does not run it, since it needs a test database: before running a recipe in production, run it on the deployed commit with `RUN_ONAGRE_DATABASE_TESTS=disposable node --import tsx --test scripts/onagre/local-import/conflicts.test.mjs` (see [Validation](#validation)).

| Error                                                                  | Recipe                                                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `Conflict for <sourceKey>: <fields>`                                   | [A field changed on both sides](#a-field-changed-on-both-sides)                       |
| `Species impacts were edited locally`, `Unowned species impacts exist` | [Species impacts changed in Pitchou](#species-impacts-changed-in-pitchou)             |
| `Several rows exist for identical species impacts`                     | [Species impacts changed in Pitchou](#species-impacts-changed-in-pitchou)             |
| `Species impact removal requires explicit reconciliation`              | [A species impact removed from the source](#a-species-impact-removed-from-the-source) |
| `Porteur edited locally; reconcile before importing`                   | [A porteur changed on both sides](#a-porteur-changed-on-both-sides)                   |
| `Imported contact was reassigned; reconcile before importing`          | [A reassigned contact](#a-reassigned-contact)                                         |
| `Imported record was deleted: onagre-national:demandes:<id>. …`        | [A deleted dossier](#a-deleted-dossier)                                               |

The recipes use `psql` variables (on staging or in production, open the console as [RUNBOOK.md](RUNBOOK.md#sql-console) explains). First set the key of the demande:

```sql
\set demande 'onagre-national:demandes:123'
```

A report failure gives the `projectKey` and the `message`. Record keys in a message start with their demande's key, except species impact keys (`onagre-national:descriptionsespeces:…`): [their recipe](#a-species-impact-removed-from-the-source) finds their demande. When the message names no record, the project file lists the project's demandes (`demandes[].identity.key`): [the query above](#listing-what-changed-in-pitchou-since-the-import) on `dossier_acteur` finds a reassigned contact, and this one the demandes whose porteur was replaced since the import:

<!-- recipe: porteur-changed -->

```sql
SELECT i.dossier_key, d.id AS dossier FROM onagre_import.identity i
JOIN public.dossier d ON d.id::text = i.target_id
WHERE i.table_name = 'dossier_porteur'
  AND d.porteur_de_projet IS DISTINCT FROM (i.last_fields ->> 'porteurId')::integer;
```

#### A field changed on both sides

To let the source win, realign `last_fields` with the current Pitchou value; the next replay writes the source value. Set the record's source key, and replace the table and the field (`edge_dossier__projet` rows are keyed by `t.dossier`, `entreprise` rows by `t.siret`):

<!-- recipe: field-source-wins -->

```sql
\set record 'onagre-national:demandes:123:prescription'
BEGIN;
UPDATE onagre_import.identity i
SET last_fields = jsonb_set(i.last_fields, '{description}', to_jsonb(t) -> 'description')
FROM public.prescription t
WHERE i.table_name = 'prescription' AND t.id::text = i.target_id
  AND i.dossier_key = :'demande' AND i.source_key = :'record';
COMMIT;
```

To keep the Pitchou value, set the field of `last_fields` to the new source value instead, for example `jsonb_set(i.last_fields, '{description}', '"Source text"')`: the next replay reports it as preserved.

An `entreprise` row is shared, by its SIRET, with every dossier whose porteur it is. Before letting the source win on one, list these dossiers; if any has another source than `onagre`, keep the Pitchou value, which that dossier's next Démarche Numérique sync may rewrite anyway:

<!-- recipe: entreprise-dossiers -->

```sql
\set siret '12345678900012'
SELECT d.id, d.source FROM public.dossier d
LEFT JOIN public.porteur_de_projet p ON p.id = d.porteur_de_projet
WHERE p.personne_morale = :'siret' OR d.demandeur_personne_morale = :'siret'
ORDER BY d.id;
```

#### Species impacts changed in Pitchou

For an edited species impact, realign every field of its `impact_espece` entry, as above. For unowned impacts next to imported ones, delete the rows of the list that loses: the unowned ones (the source wins), or the imported ones, after which the local list wins and replays report the source impacts as `deleted`:

<!-- recipe: species-local-list -->

```sql
BEGIN;
DELETE FROM public.impact_espece WHERE id::text IN (
  SELECT target_id FROM onagre_import.identity
  WHERE dossier_key = :'demande' AND table_name = 'impact_espece');
COMMIT;
```

When several rows remain for identical source impacts, at least one was edited in Pitchou or is still linked to a generated workbook. Choose the row to keep and delete the others from `impact_espece`, but keep their identities. If the kept row was edited, then realign its entry: the next replay overwrites the edit with the source values.

#### A species impact removed from the source

The source no longer lists an impact that an earlier import wrote: a description now linked to its activity (`…:activites:unspecified` becomes `…:activites:<id>`), or a wrongly matched taxon removed. The error ends with the keys of the removed impacts; run the recipe once for each. Deleting the `impact_espece` row is not enough: its identity stays, and the error comes back. Delete both in one transaction; the next replay creates the impacts the source now lists. A local edit of the removed impact is lost: check it first with [the query above](#listing-what-changed-in-pitchou-since-the-import).

Set the impact key; this query then sets `demande` to the demande that holds it. It fails unless exactly one demande does: if several do, run it without `\gset` and set `demande` to the one among the failing project's demandes.

<!-- recipe: impact-demande -->

```sql
\set impact 'onagre-national:descriptionsespeces:456:activites:unspecified'
SELECT dossier_key AS demande FROM onagre_import.identity
WHERE table_name = 'impact_espece' AND source_key = :'impact' \gset
```

<!-- recipe: species-removal -->

```sql
BEGIN;
DELETE FROM public.impact_espece t USING onagre_import.identity i
WHERE i.table_name = 'impact_espece' AND t.id::text = i.target_id
  AND i.dossier_key = :'demande' AND i.source_key = :'impact';
DELETE FROM onagre_import.identity
WHERE table_name = 'impact_espece' AND dossier_key = :'demande' AND source_key = :'impact';
COMMIT;
```

#### A porteur changed on both sides

The porteur was replaced in Pitchou, for example by a SIRET from the admin, and the source porteur changed too. The `last_fields` of the demande's `…:porteur` identity is nested: `proposal` is the porteur last imported, and `porteurId`, `personId`, `siret` and `personneMoraleSansSiretId` describe the `porteur_de_projet` it set.

To keep the Pitchou porteur, record the new source porteur as already imported: replays then report `porteur_de_projet` as preserved, until the source porteur changes again. Print that porteur from the bundle part about to be imported (a bundle harmonises company metadata), or locally from the project file:

```sh
node --import tsx scripts/onagre/porteur-proposal.mjs production bundle-part-1-of-2.json.gz SHA256 onagre-national:demandes:123
node --import tsx scripts/onagre/porteur-proposal.mjs backups/onagre/migration/full/projects/456.json onagre-national:demandes:123
```

and paste its single output line between the `$json$` markers:

<!-- recipe: porteur-pitchou-wins -->

```sql
BEGIN;
UPDATE onagre_import.identity
SET last_fields = jsonb_set(last_fields, '{proposal}', $json$<printed porteur>$json$::jsonb)
WHERE table_name = 'dossier_porteur' AND dossier_key = :'demande'
  AND source_key = :'demande' || ':porteur';
COMMIT;
```

To let the source win, point the registry at the porteur Pitchou has now, and adopt its personne morale sans SIRET, if any (the replacement deleted the imported one); the next replay replaces that porteur with the source's:

<!-- recipe: porteur-source-wins -->

```sql
BEGIN;
UPDATE onagre_import.identity i
SET last_fields = i.last_fields || jsonb_build_object('porteurId', p.id,
  'personId', p.personne_physique, 'siret', p.personne_morale,
  'personneMoraleSansSiretId', p.personne_morale_sans_siret)
FROM public.dossier d LEFT JOIN public.porteur_de_projet p ON p.id = d.porteur_de_projet
WHERE i.table_name = 'dossier_porteur' AND d.id::text = i.target_id
  AND i.dossier_key = :'demande' AND i.source_key = :'demande' || ':porteur';
DELETE FROM onagre_import.identity
WHERE dossier_key = :'demande' AND source_key = :'demande' || ':porteur:personne_morale_sans_siret';
INSERT INTO onagre_import.identity (dossier_key, source_key, table_name, target_id, last_fields)
SELECT i.dossier_key, i.source_key || ':personne_morale_sans_siret', 'personne_morale_sans_siret',
  s.id::text, jsonb_build_object('name', s.name, 'address', s.address, 'siren', s.siren)
FROM onagre_import.identity i
JOIN public.dossier d ON d.id::text = i.target_id
JOIN public.porteur_de_projet p ON p.id = d.porteur_de_projet
JOIN public.personne_morale_sans_siret s ON s.id = p.personne_morale_sans_siret
WHERE i.table_name = 'dossier_porteur' AND i.dossier_key = :'demande'
  AND i.source_key = :'demande' || ':porteur';
COMMIT;
```

#### A reassigned contact

The `dossier_acteur` row of an imported contact now links another person, dossier or involvement. Pitchou's own forms delete and recreate these rows, which replays treat as a deletion, so this follows a manual change. Set the contact's source key, which prefixes its `…:person` and `…:contact` identities (`onagre-national:projet:<id>:beneficiaire` or `…:coordinateur` for the people derived from the pétitionnaire):

```sql
\set contact 'onagre-national:demandes:123:applicant'
```

To keep the link as Pitchou has it, recreate it as a new row: replays then treat the imported link as deleted in Pitchou and never recreate it.

<!-- recipe: contact-pitchou-wins -->

```sql
BEGIN;
WITH released AS (
  DELETE FROM public.dossier_acteur t USING onagre_import.identity i
  WHERE i.table_name = 'dossier_acteur' AND t.id::text = i.target_id
    AND i.dossier_key = :'demande' AND i.source_key = :'contact' || ':contact'
  RETURNING t.dossier, t.personne_physique, t.involvement)
INSERT INTO public.dossier_acteur (dossier, personne_physique, involvement)
SELECT dossier, personne_physique, involvement FROM released;
COMMIT;
```

To let the source win, restore the imported link. First check what it replaces: the query returns one row, the link as Pitchou has it now.

<!-- recipe: contact-source-preview -->

```sql
SELECT t.id, t.dossier, t.personne_physique, t.involvement
FROM public.dossier_acteur t JOIN onagre_import.identity a ON t.id::text = a.target_id
WHERE a.table_name = 'dossier_acteur'
  AND a.dossier_key = :'demande' AND a.source_key = :'contact' || ':contact';
```

Its involvement is `beneficiaire` for a `…:beneficiaire` contact, `personne_contact` otherwise:

<!-- recipe: contact-source-wins -->

```sql
\set involvement 'personne_contact'
BEGIN;
UPDATE public.dossier_acteur t
SET dossier = d.target_id::integer, personne_physique = p.target_id::integer,
  involvement = :'involvement'
FROM onagre_import.identity a, onagre_import.identity p, onagre_import.identity d
WHERE a.table_name = 'dossier_acteur' AND t.id::text = a.target_id
  AND a.dossier_key = :'demande' AND a.source_key = :'contact' || ':contact'
  AND p.dossier_key = :'demande' AND p.source_key = :'contact' || ':person'
  AND d.table_name = 'dossier' AND d.dossier_key = :'demande' AND d.source_key = :'demande';
COMMIT;
```

#### A deleted dossier

An imported dossier was deleted in Pitchou. A replay never recreates a dossier, and no SQL is needed: remove the demande from the `demandes` of its project file, keep the former file in the archive, and write a new bundle. When it was the project's only demande, leave the whole project file out of the new bundle, since a project needs at least one demande; its `projet` stays, without demande. The other demandes of the project replay as before. Keep the registry entries of the deleted dossier: they record what the import wrote.

Imports establish notification baselines without queuing arrival emails. No mail delivery or synchronization workers are started. Source phase events remain business data, not fabricated past revisions.

If the development database was reset while the private identity schema survived, do not bypass missing-target checks. Back up the current database and archive the ledger, verify that its target dossiers are absent, then explicitly reconcile those stale entries. Likewise, missing target species references must be restored from a known reference source or left for review; the importer never invents them.

Pitchou now supports automatic rules using primary department, project communes and activity, plus persistent manual inclusions/exclusions and read/instruct access levels. All matching active groups can receive a dossier. Use the shared application routing service instead of writing effective group edges directly. For Onagre, the agreed department-first correspondence remains the starting point; linked services are a last resort, and the coordinating service’s description is separate from access routing. A group such as DGALN can now receive approved manual exceptions without requiring department-wide coverage.

Comments without source dates retain an explicit note in their prepared content; the database creation date is the import date. Historical phase timestamps require reliable source evidence; otherwise prepare `timestamp: null`. The UI displays “Date inconnue”. An internal, database-generated `recorded_at` orders undated events so subsequent phase changes can supersede them; it is never displayed as the historical transition date. Reimport preserves this recording timestamp and can update the historical date when reliable evidence becomes available.

## Validation

```sh
node_modules/.bin/just test-onagre
RUN_ONAGRE_DATABASE_TESTS=disposable node --import tsx --test 'scripts/onagre/**/*.test.mjs'
for check in verify verify-projects verify-species verify-actors verify-attachments; do
  node --import tsx scripts/onagre/local-import/$check.mjs --disposable
done
node --import tsx scripts/onagre/bundle-import/verify-run.mjs --disposable
node --import tsx scripts/onagre/bundle-import/verify-run.mjs --disposable --production
```

`--disposable` and `RUN_ONAGRE_DATABASE_TESTS=disposable` create a random database on the test PostgreSQL server, run all migrations, seed a synthetic reviewer (and, for species, one synthetic protected species), and drop the database afterwards. They use `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER` and `TEST_DB_PASSWORD`, with the same defaults as the application integration tests, and never use the development database or change the public importer's target restrictions. To run them on the local development database instead, pass the email of a local reviewer instead of `--disposable` and set `RUN_ONAGRE_DATABASE_TESTS=1`, with `node --env-file=.env`.

The database verification scripts use synthetic records and roll back. They check replay, changes, stable IDs, local edits, conflicts, retained removals, locally deleted records, refusal to adopt existing dossiers and replay despite later look-alikes, per-demande routing, silent notifications, explicit exclusions, manual follows and unfollows, and preservation of reviewer-grant revocations. `verify-actors.mjs` checks personnes morales sans SIRET, isolation despite matching names or SIRENs, ownership and local-edit protection, and an upgrade to a verified SIRET that retains contacts and the former record. `verify-species.mjs` never uploads files; it checks that impacts are imported without a species file, impact updates, reference validation, refusal of local edits or removed impacts, a species list replaced locally, and the detachment of a workbook generated by an earlier import. `verify-attachments.mjs` checks that missing originals are reported, linked later without duplicates, and that a deleted attachment stays deleted. `bundle-import/verify-run.mjs` commits on its disposable database: it runs the staging or production bundle runner and checks dry runs, collected failures, resume, per-run reports, and that the import queues no notification or email.

Keep all real sample JSON, mapping exports, screenshots, backups and reports in the ignored `.fleet` workspace. Only reusable code, synthetic tests and this documentation belong in Git.

Projects with no source demande can use one explicitly labelled initial demande. Its
identity is `onagre-national:projet:<project ID>:initial-demande`, with
`sourceTable: "projet"`. Source rows must contain the real project and an empty
`demandes` list; related and omitted demandes must also be empty. The label starts
with `Demande initiale — projet Onagre sans demande`. Its Onagre demande reference
is an empty string (the existing database convention), and its DDEP date is null. No decisions, phase events or species impacts are invented.
This case does not apply to projects whose source demandes were all cancelled.
