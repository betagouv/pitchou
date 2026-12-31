<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import { onMount } from "svelte";
  import { createSuccessRedirect } from "#lib/successRedirect.ts";
  import { page } from "$app/state";

  import Loader from "@pitchou/ui/Loader.svelte";
  import EntryEditor from "./EntryEditor.svelte";
  import DeleteEntryModal from "../DeleteEntryModal.svelte";
  import { Autosave } from "./autosave.svelte.ts";
  import { guardDraftNavigation } from "./navigation.ts";
  import { EntryModel, sameSnapshot } from "../entryModel.svelte.ts";
  import { formatDate } from "../format.ts";
  import {
    loadChangelogAdmin,
    saveChangelogEntry,
    deleteChangelogEntry,
    cleanupChangelogMedia,
    type ChangelogEntryPayload,
  } from "#lib/actions/adminChangelog.ts";
  import { AccessDeniedError } from "#lib/actions/errors.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";

  const idParam = page.params.id!;
  const entryId = /^\d+$/u.test(idParam) ? Number(idParam) : null;

  type Etat = "chargement" | "autorise" | "refuse" | "introuvable" | "supprime";
  let etat = $state<Etat>("chargement");
  const canEdit = $derived(etat === "autorise" && can("admin:changelog:update"));
  let loadError = $state<string | null>(null);

  const model = new EntryModel();
  let editorId: string | undefined;
  let saveSequence = 0;

  const autosave = new Autosave<ChangelogEntryPayload>({
    snapshot: () => model.snapshot(),
    equals: sameSnapshot,
    canSave: (snapshot) => canEdit && snapshot.date !== "",
    save: (snapshot) => {
      editorId ??= crypto.randomUUID();
      return saveChangelogEntry(entryId!, snapshot, editorId, ++saveSequence);
    },
    delay: 800,
  });

  async function load() {
    etat = "chargement";
    loadError = null;
    try {
      const entries = await loadChangelogAdmin();
      const entry =
        entryId === null ? undefined : entries.find((candidate) => candidate.id === entryId);
      if (!entry) {
        etat = "introuvable";
        return;
      }
      model.loadFrom(entry);
      autosave.lastSaved = model.snapshot();
      etat = "autorise";
    } catch (e) {
      if (!(e instanceof AccessDeniedError)) {
        loadError = e instanceof Error ? e.message : String(e);
      }
      etat = "refuse";
    }
  }

  onMount(() => {
    void load();
    // Purge media orphaned by a previous session that closed without cleaning up.
    cleanupMedia();
  });

  // The shell header shows what this entry is, following the edited version live.
  $effect(() => {
    if (etat !== "autorise") return;
    const title = model.version === null ? "Brouillon" : `Version ${model.version}`;
    const separator = model.version === null ? " du " : " — ";
    pageHeader.setTitle(model.date ? title + separator + formatDate(model.date) : title);
    return () => pageHeader.clearTitle();
  });

  const redirectOnSuccess = createSuccessRedirect();
  let deleteModalOpen = $state(false);
  let deleting = $state(false);
  let deleteError = $state<string | null>(null);

  // Deleting the entry is the header's action ("trash" at the top right).
  $effect(() => {
    if (etat !== "autorise") return;
    if (!can("admin:changelog:delete")) return;
    pageHeader.setAction({
      label:
        model.version === null ? "Supprimer le brouillon" : `Supprimer la version ${model.version}`,
      icon: "fr-icon-delete-line fr-icon--sm",
      onClick: () => (deleteModalOpen = true),
    });
    return () => pageHeader.clearAction();
  });

  function closeDeleteModal() {
    if (deleting) return;
    deleteModalOpen = false;
    deleteError = null;
  }

  async function confirmDelete() {
    if (deleting) return;
    deleting = true;
    deleteError = null;
    try {
      pageHeader.clearFeedback();
      await deleteChangelogEntry(entryId!);
      etat = "supprime";
      if (resumeAfterDeletion()) return;
      await redirectOnSuccess("/changelog", "Entrée supprimée");
    } catch (e) {
      stayInEditor();
      deleteError = e instanceof Error ? e.message : String(e);
      deleting = false;
    }
  }

  const { stayInEditor, resumeAfterDeletion } = guardDraftNavigation({
    hasUnsavedChanges,
    deleting: () => deleting,
    flush: () => autosave.flush(),
    failed: () => autosave.state === "error",
    missingDate: () => model.date === "",
    cleanupMedia,
  });

  $effect(() => {
    if (etat === "supprime") return;
    // Editing again supersedes an earlier request to leave.
    stayInEditor();
    if (hasUnsavedChanges()) autosave.schedule();
  });

  function hasUnsavedChanges() {
    return canEdit && !autosave.isSaved(model.snapshot());
  }

  function cleanupMedia() {
    // A failed save can leave media referenced only in the editor.
    if (etat === "supprime" || autosave.state === "error") return;
    if (entryId !== null && can("admin:changelog:update")) {
      void cleanupChangelogMedia(entryId).catch(() => {});
    }
  }
</script>

<svelte:window
  onbeforeunload={(event) => {
    if (hasUnsavedChanges()) event.preventDefault();
  }}
/>

<svelte:head>
  <title>Administration - changelog — Pitchou</title>
</svelte:head>

{#if loadError}
  <div class="fr-alert fr-alert--error fr-mb-3w" role="alert">
    <h3 class="fr-alert__title">Erreur lors du chargement du changelog</h3>
    <p>{loadError}</p>
  </div>
{:else if etat === "chargement"}
  <Loader />
{:else if etat === "refuse"}
  <div class="fr-alert fr-alert--error fr-mb-3w" role="alert">
    <h3 class="fr-alert__title">Accès réservé aux administrateurs</h3>
    <p>Cette page est réservée aux administrateurs Pitchou.</p>
  </div>
{:else if etat === "introuvable" || etat === "supprime"}
  <div
    class="mt-2 rounded-lg border border-dashed border-[var(--border-default-grey)] p-8 text-center text-[var(--text-mention-grey)]"
  >
    <p class="fr-mb-1v font-medium">
      {etat === "supprime" ? "Entrée supprimée" : "Entrée introuvable"}
    </p>
    <p class="fr-mb-0 text-sm">
      Cette entrée n'existe pas (ou plus). <a class="fr-link" href="/changelog">Retour à la liste</a
      >
    </p>
  </div>
{:else}
  <EntryEditor {model} {autosave} entryId={entryId!} readOnly={!canEdit} />

  {#if deleteModalOpen}
    <DeleteEntryModal
      entry={model.snapshot()}
      {deleting}
      error={deleteError}
      onCancel={closeDeleteModal}
      onConfirm={confirmDelete}
    />
  {/if}
{/if}
