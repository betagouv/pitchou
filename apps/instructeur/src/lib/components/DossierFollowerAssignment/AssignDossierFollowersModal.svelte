<script lang="ts">
  import { onMount } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import { store } from "#lib/state/store.svelte.ts";
  import { loadNotificationByDossierForCurrentInstructeur } from "#lib/shared/main.ts";
  import { queueDossierFollowUpdate } from "#lib/dossier/suiviDossier.ts";
  import AssignmentFollowers from "./AssignmentFollowers.svelte";
  import AssignmentTabs from "./AssignmentTabs.svelte";
  import InstructionGroups from "./InstructionGroups.svelte";
  import type { AssignmentTab } from "./options.ts";
  import { RequestError } from "#lib/shared/http.ts";
  import AssignDossierFollowersFooter from "./AssignDossierFollowersFooter.svelte";
  import type { DossierAssignment } from "@pitchou/types/capabilities.ts";
  import type Dossier from "@pitchou/types/database/public/Dossier.ts";

  type Props = {
    dossierId: Dossier["id"];
    dossierName: Dossier["name"];
    onClose: () => void;
    onSaved?: () => void;
  };

  let { dossierId, dossierName, onClose, onSaved }: Props = $props();

  const titleId = $derived(`assign-dossier-followers-title-${dossierId}`);
  let dialogElement: HTMLDialogElement | undefined = $state();
  let tab = $state<AssignmentTab>("followers");
  let assignment = $state<DossierAssignment>();
  const selectedGroups = new SvelteSet<string>();
  const selectedEmails = new SvelteSet<string>();
  const candidates = $derived(assignment?.followers ?? []);
  const groupsChanged = $derived(
    assignment?.groups.some((g) => g.assigned !== selectedGroups.has(g.id)),
  );
  const followersChanged = $derived(
    candidates.some((person) => person.followsDossier !== selectedEmails.has(person.email)),
  );
  let loading = $state(true);
  let loadFailed = $state(false);
  let saving = $state(false);
  let errorMessage = $state("");

  onMount(() => {
    dialogElement?.showModal();
    void loadCandidates();
  });

  async function loadCandidates() {
    const listCandidates = store.capabilities.getDossierAssignment;
    if (!listCandidates) {
      loading = false;
      loadFailed = true;
      errorMessage = "Vous n’avez pas les droits nécessaires pour attribuer ce dossier.";
      return;
    }

    try {
      assignment = await listCandidates(dossierId);
      for (const group of assignment.groups) if (group.assigned) selectedGroups.add(group.id);
      for (const person of assignment.followers)
        if (person.followsDossier) selectedEmails.add(person.email);
    } catch (error) {
      console.error("Failed to load dossier follower candidates", error);
      loadFailed = true;
      errorMessage = "Impossible de charger les personnes et les groupes instructeurs.";
    } finally {
      loading = false;
    }
  }

  async function submit() {
    const updateFollowers = store.capabilities.updateDossierFollowers;
    if (!updateFollowers || !assignment) {
      errorMessage = "Vous n’avez pas les droits nécessaires pour attribuer ce dossier.";
      return;
    }

    saving = true;
    errorMessage = "";
    try {
      const groups = groupsChanged
        ? { ids: [...selectedGroups], version: assignment.version }
        : undefined;
      const emails = followersChanged ? [...selectedEmails] : undefined;
      if (groups) {
        await queueDossierFollowUpdate(dossierId, () => updateFollowers(dossierId, emails, groups));
        // A transfer can revoke our own access.
        window.location.reload();
        return;
      }
      if (!emails) return dialogElement?.close();
      await queueDossierFollowUpdate(dossierId, () => updateFollowers(dossierId, emails));

      const followRelations = store.followRelations ?? new SvelteMap();
      for (const { email } of candidates) {
        const followedDossierIds = followRelations.get(email) ?? new SvelteSet();
        if (selectedEmails.has(email)) followedDossierIds.add(dossierId);
        else followedDossierIds.delete(dossierId);
        followRelations.set(email, followedDossierIds);
      }
      store.followRelations = followRelations;

      const notificationPromise = onSaved
        ? undefined
        : loadNotificationByDossierForCurrentInstructeur();
      notificationPromise?.catch((error) =>
        console.warn("Failed to reload dossier notifications", error),
      );
      // The metric event is recorded server-side, with the historique entries.
      dialogElement?.close();
      onSaved?.();
    } catch (error) {
      console.error("Failed to update dossier followers", error);
      errorMessage =
        error instanceof RequestError && error.status === 409
          ? "L’attribution a changé. Fermez puis rouvrez la fenêtre pour actualiser les groupes."
          : "L’attribution du dossier a échoué. Veuillez réessayer.";
    } finally {
      saving = false;
    }
  }

  function close() {
    if (!saving) dialogElement?.close();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<dialog
  bind:this={dialogElement}
  class="w-[min(48rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] border-0 fr-p-0 pitchou-dialog"
  style="margin: auto;"
  aria-labelledby={titleId}
  onclose={onClose}
  oncancel={(event) => {
    if (saving) event.preventDefault();
  }}
  onclick={(event) => {
    if (event.target === dialogElement) close();
  }}
>
  <div class="flex h-[min(42rem,calc(100vh-2rem))] max-h-[calc(100vh-2rem)] flex-col">
    <header
      class="flex items-start justify-between gap-4 border-b border-[color:var(--border-default-grey)] fr-p-3w max-sm:!p-4"
    >
      <div>
        <h2 id={titleId} class="fr-m-0 max-sm:text-[1.25rem] max-sm:leading-7">
          Attribuer le dossier
        </h2>
        <p class="fr-mt-1w fr-mb-0 text-[color:var(--text-mention-grey)]">
          {dossierName || `Dossier n°${dossierId}`}
        </p>
      </div>
      <button
        type="button"
        class="fr-btn fr-btn--tertiary-no-outline fr-icon-close-line"
        title="Fermer"
        disabled={saving}
        onclick={close}>Fermer</button
      >
    </header>

    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto fr-p-3w max-sm:!p-4">
      <AssignmentTabs id={titleId} bind:tab />
      <div
        id="{titleId}-panel"
        role="tabpanel"
        aria-labelledby="{titleId}-{tab}"
        class="flex min-h-64 flex-1 flex-col gap-4"
      >
        {#if loading}
          <p role="status">Chargement de l’attribution…</p>
        {:else if assignment && tab === "groups"}
          <InstructionGroups
            id="instruction-groups-{dossierId}"
            groups={assignment.groups}
            selected={selectedGroups}
            {saving}
          />
        {:else if assignment}
          <AssignmentFollowers
            {dossierId}
            {candidates}
            selected={selectedEmails}
            groupsAdded={assignment.groups.some(
              (group) => !group.assigned && selectedGroups.has(group.id),
            )}
            {saving}
          />
        {/if}
      </div>

      {#if errorMessage}
        <p class="fr-error-text fr-mt-2w" role="alert">{errorMessage}</p>
      {/if}
    </div>

    <AssignDossierFollowersFooter {loading} {loadFailed} {saving} {close} {submit} />
  </div>
</dialog>
