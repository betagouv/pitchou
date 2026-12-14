<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import type {
    RapprochementCandidat,
    RapprochementDemande,
    RapprochementProjet,
  } from "@pitchou/types/onagreRapprochement.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import { candidatsForDemande, formatDate, raisonLabels, statutBadges } from "../labels.ts";
  import InfosOnagre from "./InfosOnagre.svelte";

  let {
    demande,
    projet,
    candidats,
    dossierLieDuProjet,
  }: {
    demande: RapprochementDemande;
    projet: Pick<RapprochementProjet, "onagreProjetId" | "nom" | "codeProjet">;
    candidats: RapprochementCandidat[];
    dossierLieDuProjet: number | null;
  } = $props();

  let saving = $state(false);
  let badge = $derived(statutBadges[demande.statut]);
  let proposes = $derived(candidatsForDemande(candidats, demande.onagreDemandeId));
  let nomDemande = $derived(demande.reference ?? demande.onagreDemandeId);
  // Only the loader decides without a date: an admin whose account was deleted keeps the date.
  let auteur = $derived(
    demande.decideLe
      ? ` par ${demande.decidePar ?? "un compte supprimé"} le ${formatDate(demande.decideLe)}`
      : " : même référence de demande",
  );

  const submit: SubmitFunction = () => {
    pageHeader.clearFeedback();
    saving = true;
    return async ({ result, update }) => {
      saving = false;
      await update({ reset: false });
      if (result.type === "success") pageHeader.showSaved("Décision enregistrée");
    };
  };
</script>

{#snippet decision(
  action: string,
  label: string,
  title: string,
  className: string,
  dossier?: number,
)}
  <form method="POST" use:enhance={submit} class="contents">
    <input type="hidden" name="demande" value={demande.onagreDemandeId} />
    <input type="hidden" name="action" value={action} />
    {#if dossier !== undefined}<input type="hidden" name="dossier" value={dossier} />{/if}
    <button
      type="submit"
      class={["fr-btn fr-btn--sm", className]}
      aria-label={title}
      disabled={saving}
    >
      {label}
    </button>
  </form>
{/snippet}

<section class="flex flex-col gap-4 rounded-xl border border-[var(--border-default-grey)] p-5">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2 class="m-0 text-lg">Demande Onagre {nomDemande}</h2>
    <span class={["fr-badge fr-badge--sm fr-badge--no-icon", badge.className]}>{badge.label}</span>
  </div>
  <div class="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
    <div class="flex flex-col items-start gap-3">
      <dl class="m-0 flex flex-col gap-2 text-sm">
        <div>
          <dt class="text-[var(--text-mention-grey)]">Référence</dt>
          <dd class="m-0">{demande.reference ?? "non renseignée"}</dd>
        </div>
        <div>
          <dt class="text-[var(--text-mention-grey)]">Déposée le</dt>
          <dd class="m-0">{formatDate(demande.dateDepot)}</dd>
        </div>
      </dl>
      <InfosOnagre {demande} {projet} />
    </div>
    <div class="flex flex-col gap-3">
      <h3 class="m-0 text-sm font-bold uppercase text-[var(--text-mention-grey)]">
        Dossiers Pitchou candidats doublons
      </h3>
      {#each proposes as candidat (candidat.dossierId)}
        {@const lie = demande.dossierLie === candidat.dossierId}
        <div
          class={[
            "flex flex-wrap items-center gap-4 rounded-lg p-3",
            lie
              ? "border-2 border-[var(--border-plain-success)] bg-[var(--background-contrast-success)]"
              : "border border-[var(--border-default-grey)]",
          ]}
        >
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <a class="fr-link" href={`/dossiers/${candidat.dossierId}`}>
              {candidat.nom || `Dossier ${candidat.dossierId}`}
            </a>
            <span class="text-xs text-[var(--text-mention-grey)]">
              Dossier n° {candidat.dossierId}
              {#if candidat.demarcheNumeriqueNumber}· DN n° {candidat.demarcheNumeriqueNumber}{/if}
              {#if candidat.reference}· {candidat.reference}{/if}
              {#if candidat.departement}· {candidat.departement}{/if}
              · déposé le {formatDate(candidat.dateDepot)}
            </span>
            <ul class="m-0 flex list-none flex-wrap gap-2 p-0">
              {#each candidat.raisons as raison (raison)}
                <li class="fr-tag fr-tag--sm">{raisonLabels[raison]}</li>
              {/each}
            </ul>
          </div>
          {#if demande.statut === "a_examiner"}
            {@render decision(
              "lier",
              "Lier à ce dossier",
              `Lier à ce dossier : dossier n° ${candidat.dossierId}, demande ${nomDemande}`,
              "",
              candidat.dossierId,
            )}
          {:else if lie}
            <span class="fr-icon-check-line text-[var(--text-default-success)]">Lié</span>
          {/if}
        </div>
      {/each}
      {#if demande.statut === "a_examiner"}
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-sm">Aucun de ces dossiers ne correspond ?</span>
          {@render decision(
            "pas_de_doublon",
            "Pas de doublon",
            `Pas de doublon pour la demande ${nomDemande}`,
            "fr-btn--secondary",
          )}
        </div>
      {:else}
        <div
          class="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--background-alt-grey)] p-3"
        >
          <p class="m-0 flex-1 text-sm">
            {#if demande.statut === "liee"}
              Liée au dossier n° {demande.dossierLie}{auteur}. Elle ne sera pas importée.
            {:else}
              Pas de doublon{demande.decideLe ? auteur : ""}. Sera importée par l’équipe tech
              {dossierLieDuProjet === null
                ? "comme nouveau projet"
                : `dans le projet Pitchou du dossier n° ${dossierLieDuProjet}`}.
            {/if}
          </p>
          {@render decision(
            "annuler",
            "Annuler la décision",
            `Annuler la décision sur la demande ${nomDemande}`,
            "fr-btn--tertiary",
          )}
        </div>
      {/if}
    </div>
  </div>
</section>
