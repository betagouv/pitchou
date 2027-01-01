<script lang="ts">
  import ActivitesHelp from "./ActivitesHelp.svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { can } from "#lib/access.svelte.ts";
  import { onMount } from "svelte";
  import Loader from "@pitchou/ui/Loader.svelte";
  import { AccessDeniedError } from "#lib/actions/errors.ts";
  import {
    createActivite,
    loadActiviteReferentiel,
    reloadActiviteReferentiel,
    moveActiviteToGroupe,
    reassignActiviteLabel,
    renameActivite,
    updateActiviteGroupe,
    type ActiviteReferentielAdmin,
  } from "#lib/actions/adminActivites.ts";
  import { refreshAfterDossierEdit } from "#lib/dossierChanges.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import {
    activiteSelectEntries,
    groupeSections,
    groupeSelectOptions,
    labelsToReview,
  } from "./activitesModel.ts";
  import GroupeSection from "./GroupeSection.svelte";
  import ModalAddActivite from "./ModalAddActivite.svelte";
  import ModalEditActivite, { type ActivityEdit } from "./ModalEditActivite.svelte";
  import ReviewAlert from "./ReviewAlert.svelte";

  type Etat = "chargement" | "autorise" | "refuse";
  let etat = $state<Etat>("chargement");
  let referentiel = $state<ActiviteReferentielAdmin>({ groupes: [], activites: [], labels: [] });
  let loadError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  let modalOpen = $state(false);
  // Code of the activity whose edit modal is open, if any.
  let selectedCode = $state<string | null>(null);

  const sections = $derived(groupeSections(referentiel));
  const activiteEntries = $derived(activiteSelectEntries(referentiel));
  const groupeOptions = $derived(groupeSelectOptions(referentiel.groupes));
  const toReview = $derived(labelsToReview(referentiel));
  // Re-derived from the reloaded referentiel, so the open modal reflects every mutation.
  const selectedItem = $derived(
    sections.flatMap((s) => s.activites).find((item) => item.activite.code === selectedCode),
  );
  const selectedColor = $derived(
    referentiel.groupes.find(({ code }) => code === selectedItem?.activite.groupe_code)?.color ??
      "#eeeeee",
  );

  onMount(async () => {
    try {
      // Always fresh: this page is where labels registered by a DN sync get reviewed.
      referentiel = await reloadActiviteReferentiel();
      etat = "autorise";
    } catch (e) {
      if (!(e instanceof AccessDeniedError)) loadError = e instanceof Error ? e.message : String(e);
      etat = "refuse";
    }
  });

  // Always refresh the list, but only report the result for the originating form.
  let refreshId = 0;
  async function apply(mutation: () => Promise<void>, isCurrent: () => boolean) {
    actionError = null;
    const confirmSaved = pageHeader.beginSave();
    try {
      await mutation();
    } catch (e) {
      if (e instanceof AccessDeniedError) {
        etat = "refuse";
        return;
      }
      if (isCurrent()) actionError = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      if (etat === "autorise") {
        try {
          const id = ++refreshId;
          const rows = await loadActiviteReferentiel();
          if (id === refreshId) referentiel = rows;
        } catch {
          // Keep the data already displayed when the reload itself fails.
        }
      }
    }
    if (isCurrent()) confirmSaved();
  }

  // Creating or renaming an activity can also adopt a pending DN label and reroute dossiers.
  function applyLabelChange(mutation: () => Promise<void>, isCurrent: () => boolean) {
    return apply(async () => {
      await mutation();
      await refreshAfterDossierEdit();
    }, isCurrent);
  }

  const pendingEdits = new SvelteSet<string>();
  async function onEdit(code: string, edit: ActivityEdit, isCurrent: () => boolean) {
    if (pendingEdits.has(code)) return;
    pendingEdits.add(code);
    try {
      const save = edit.type === "move" ? apply : applyLabelChange;
      await save(async () => {
        // Keep confirmed changes visible even if the subsequent reload fails.
        if (edit.type === "reassign") {
          await reassignActiviteLabel(edit.label, edit.activiteCode);
          const row = referentiel.labels.find((item) => item.label === edit.label);
          if (row) Object.assign(row, { activite_code: edit.activiteCode, needs_review: false });
          return;
        }
        if (edit.type === "move") await moveActiviteToGroupe(code, edit.groupeCode);
        else await renameActivite(code, edit.label);
        const activity = referentiel.activites.find((item) => item.code === code);
        if (!activity) return;
        if (edit.type === "move") activity.groupe_code = edit.groupeCode;
        else activity.label = edit.label;
      }, isCurrent);
    } finally {
      pendingEdits.delete(code);
    }
  }

  const onUpdateGroupe = (code: string, label: string, color: string, isCurrent: () => boolean) =>
    apply(async () => {
      await updateActiviteGroupe(code, label, color);
      // Reopened drafts need the saved values even if the following reload fails.
      const group = referentiel.groupes.find((item) => item.code === code);
      if (group) Object.assign(group, { label, color });
    }, isCurrent);

  $effect(() => {
    if (etat !== "autorise" || !can("admin:activites:manage")) return;
    pageHeader.setAction({ label: "Ajouter une activité", onClick: () => (modalOpen = true) });
    return () => pageHeader.clearAction();
  });
</script>

<svelte:head>
  <title>Administration - activités — Pitchou</title>
</svelte:head>

{#if loadError}
  <div class="fr-alert fr-alert--error fr-mb-3w" role="alert">
    <h3 class="fr-alert__title">Erreur lors du chargement des activités</h3>
    <p>{loadError}</p>
  </div>
{:else if etat === "chargement"}
  <Loader />
{:else if etat === "refuse"}
  <div class="fr-alert fr-alert--error fr-mb-3w" role="alert">
    <h3 class="fr-alert__title">Accès réservé aux administrateurs</h3>
    <p>Cette page est réservée aux administrateurs Pitchou.</p>
  </div>
{:else}
  <!-- Single column with the same gap as the view padding (p-2 on <main>). -->
  <div class="admin-stack">
    <ActivitesHelp />

    {#if actionError}
      <div
        class="fr-alert fr-alert--error fr-alert--sm rounded-xl border border-solid border-[color:var(--border-plain-error)] !bg-no-repeat ![background-image:linear-gradient(0deg,var(--border-plain-error),var(--border-plain-error))] ![background-position:0_0] ![background-size:2.5rem_100%]"
        role="alert"
      >
        <p>{actionError}</p>
      </div>
    {/if}

    {#if toReview.length > 0}
      <ReviewAlert labels={toReview} onReview={(activiteCode) => (selectedCode = activiteCode)} />
    {/if}

    {#each sections as section (section.groupe.code)}
      <GroupeSection
        {section}
        onSelect={({ activite }) => (selectedCode = activite.code)}
        {onUpdateGroupe}
      />
    {/each}
  </div>

  {#if selectedItem && can("admin:activites:manage")}
    {#key selectedItem.activite.code}
      <ModalEditActivite
        item={selectedItem}
        color={selectedColor}
        {activiteEntries}
        {groupeOptions}
        pending={pendingEdits.has(selectedItem.activite.code)}
        {onEdit}
        onClose={() => (selectedCode = null)}
      />
    {/key}
  {/if}

  {#if modalOpen && can("admin:activites:manage")}
    <ModalAddActivite
      {groupeOptions}
      onClose={() => (modalOpen = false)}
      onCreate={(label, groupeCode, isCurrent) =>
        applyLabelChange(() => createActivite(label, groupeCode), isCurrent)}
    />
  {/if}
{/if}
