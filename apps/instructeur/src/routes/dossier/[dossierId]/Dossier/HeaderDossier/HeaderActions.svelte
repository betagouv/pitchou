<script lang="ts">
  import DossierActionsMenu from "#lib/components/DossierFollowerAssignment/DossierActionsMenu.svelte";
  import {
    instructeurFollowsDossier,
    instructeurLeavesDossier,
  } from "#lib/dossier/suiviDossier.ts";
  import { readOnlyMode } from "../readOnly.ts";

  import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

  type Props = {
    dossier: DossierFull;
    email: string;
    followersLabel: string;
    followedByCurrentInstructeur: boolean | undefined;
    onOpenFollowers?: () => void;
    onAddPieceJointe: () => void;
    /** Switches the dossier to read-only mode. */
    onEnterReadOnly: () => void;
  };

  let {
    dossier,
    email,
    followersLabel,
    followedByCurrentInstructeur,
    onOpenFollowers,
    onAddPieceJointe,
    onEnterReadOnly,
  }: Props = $props();

  const readOnly = readOnlyMode();
</script>

<div class="flex flex-wrap items-center gap-4">
  {#if onOpenFollowers}
    <button
      type="button"
      aria-haspopup="dialog"
      class="fr-link fr-text--sm followers-label followers-trigger"
      onclick={onOpenFollowers}>{followersLabel}</button
    >
  {:else}
    <p class="fr-mb-0 fr-text--sm followers-label">{followersLabel}</p>
  {/if}

  {#if typeof followedByCurrentInstructeur === "boolean"}
    {#if followedByCurrentInstructeur}
      <button
        onclick={() => instructeurLeavesDossier(email, dossier.id)}
        type="button"
        class="fr-btn fr-btn--secondary follow-button fr-icon-star-fill fr-btn--icon-left"
        >Vous suivez ce dossier</button
      >
    {:else}
      <button
        onclick={() => instructeurFollowsDossier(email, dossier.id)}
        type="button"
        class="fr-btn fr-btn--secondary follow-button fr-icon-star-line fr-btn--icon-left"
        >Suivre ce dossier</button
      >
    {/if}
  {/if}

  {#if !readOnly.current}
    <DossierActionsMenu
      dossierId={dossier.id}
      dossierName={dossier.name}
      showDeadline={false}
      outlined
      extraItems={[
        {
          label: "Ajouter une pièce jointe",
          icon: "fr-icon-attachment-line",
          onClick: onAddPieceJointe,
        },
        {
          label: "Voir le dossier en lecture seule",
          icon: "fr-icon-eye-line",
          onClick: onEnterReadOnly,
        },
      ]}
    />
  {/if}
</div>

<style>
  .followers-label {
    overflow-wrap: anywhere;
  }

  .followers-trigger {
    display: inline-flex;
    align-items: center;
    min-height: 40px;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .follow-button {
    --border-action-high-blue-france: var(--blue-france-main-525, #6a6af4);
    --hover: transparent;
    --active: transparent;
    min-height: 40px;
    padding: 8px 16px;
    border-radius: 4px;
    font-size: 1rem;
    line-height: 1.5rem;
  }

  .follow-button::before {
    color: var(--blue-france-main-525, #6a6af4);
  }

  .follow-button:hover {
    --border-action-high-blue-france: #000091;
  }
</style>
