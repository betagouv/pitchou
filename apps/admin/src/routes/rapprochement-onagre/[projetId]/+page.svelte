<script lang="ts">
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import type { ActionData, PageData } from "./$types";
  import { statutBadges } from "../labels.ts";
  import DemandeRapprochement from "./DemandeRapprochement.svelte";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let projet = $derived(data.projet);
  let badge = $derived(statutBadges[projet.statut]);
  // A demande without duplicate joins the project of a linked sibling when there is one.
  let dossierLieDuProjet = $derived(
    projet.demandes.find((demande) => demande.dossierLie !== null)?.dossierLie ?? null,
  );

  $effect(() => {
    pageHeader.setTitle(projet.nom);
    return () => pageHeader.clearTitle();
  });
</script>

<div class="flex flex-col gap-6">
  <section class="flex flex-wrap items-start justify-between gap-4">
    <p class="m-0 text-[var(--text-mention-grey)]">Projet Onagre n° {projet.onagreProjetId}</p>
    <span class={["fr-badge fr-badge--no-icon", badge.className]}>{badge.label}</span>
  </section>

  <div class="fr-alert fr-alert--info fr-alert--sm">
    <p>
      Aucune action faite sur cette page n’a d’incidence sur Pitchou. Ici, vous faites simplement
      une décision qui sera relue par l’équipe Tech.
    </p>
  </div>

  {#if form?.message}
    <p class="fr-alert fr-alert--error fr-alert--sm" role="alert">{form.message}</p>
  {/if}

  {#each projet.demandes as demande (demande.onagreDemandeId)}
    <DemandeRapprochement {demande} {projet} candidats={projet.candidats} {dossierLieDuProjet} />
  {/each}
</div>
