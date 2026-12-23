<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import { onMount } from "svelte";
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";

  import Loader from "@pitchou/ui/Loader.svelte";
  import EntryEditor from "./EntryEditor.svelte";
  import DeleteEntryModal from "../DeleteEntryModal.svelte";
  import { Autosave } from "./autosave.svelte.ts";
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

  type Etat = "chargement" | "autorise" | "refuse" | "introuvable";
  let etat = $state<Etat>("chargement");
  let loadError = $state<string | null>(null);

  const model = new EntryModel();

  const autosave = new Autosave<ChangelogEntryPayload>({
    snapshot: () => model.snapshot(),
    equals: sameSnapshot,
    canSave: (snapshot) => can("admin:changelog:update") && snapshot.date !== "",
    save: (snapshot) => saveChangelogEntry(entryId!, snapshot),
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
    pageHeader.setTitle(
      model.version === null
        ? `Brouillon du ${formatDate(model.date)}`
        : `Version ${model.version} — ${formatDate(model.date)}`,
    );
    return () => pageHeader.clearTitle();
  });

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
      // The entry is gone: mark the draft as saved so the leave-page flush has
      // nothing to send to the deleted entry.
      autosave.lastSaved = model.snapshot();
      await goto("/changelog");
      pageHeader.showSaved("Entrée supprimée");
    } catch (e) {
      deleteError = e instanceof Error ? e.message : String(e);
    } finally {
      deleting = false;
    }
  }

  // Autosave: any edit (re)schedules a debounced save.
  $effect(() => {
    if (hasUnsavedChanges()) autosave.schedule();
  });

  function hasUnsavedChanges() {
    return (
      etat === "autorise" && can("admin:changelog:update") && !autosave.isSaved(model.snapshot())
    );
  }

  // Leaving the page flushes a pending save, then purges media that the saved
  // contenu no longer references. Not purging on every autosave keeps Ctrl+Z
  // working on a just-removed image during the editing session.
  beforeNavigate(({ from, to, willUnload, cancel }) => {
    if (!willUnload && from?.url.pathname === to?.url.pathname) return;
    if (!willUnload && autosave.state === "error" && hasUnsavedChanges()) {
      const message =
        "L’enregistrement a échoué. Quitter cette page sans enregistrer vos modifications ?";
      if (!window.confirm(message)) cancel();
      return;
    }
    // The user can cancel the browser prompt and still undo a media removal.
    if (willUnload && hasUnsavedChanges()) void autosave.flush();
    else void autosave.flush().then(cleanupMedia);
  });

  function cleanupMedia() {
    // After a failed save the stored contenu lags behind the editor: skip the
    // purge rather than risk deleting media a later successful save references.
    if (entryId !== null && can("admin:changelog:update") && autosave.state !== "error") {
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
{:else if etat === "introuvable"}
  <div
    class="mt-2 rounded-lg border border-dashed border-[var(--border-default-grey)] p-8 text-center text-[var(--text-mention-grey)]"
  >
    <p class="fr-mb-1v font-medium">Entrée introuvable</p>
    <p class="fr-mb-0 text-sm">
      Cette entrée n'existe pas (ou plus). <a class="fr-link" href="/changelog">Retour à la liste</a
      >
    </p>
  </div>
{:else}
  <EntryEditor {model} {autosave} entryId={entryId!} readOnly={!can("admin:changelog:update")} />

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
