<script lang="ts">
  import { tick } from "svelte";
  import type {
    RapprochementDemande,
    RapprochementProjet,
  } from "@pitchou/types/onagreRapprochement.ts";
  import Modal from "#lib/components/Modal.svelte";
  import { formatDate } from "../labels.ts";

  let {
    demande,
    projet,
  }: {
    demande: RapprochementDemande;
    projet: Pick<RapprochementProjet, "onagreProjetId" | "nom" | "codeProjet">;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  // Modal listens to Escape on the window: mount it only while open.
  let ouvert = $state(false);
  let trigger = $state<HTMLButtonElement>();
  let nomDemande = $derived(demande.reference ?? demande.onagreDemandeId);
  let infos = $derived(demande.infos);
  let lignes = $derived<[string, string | null][]>([
    ["Projet Onagre", `${projet.nom} (n° ${projet.onagreProjetId})`],
    ["Code du projet", projet.codeProjet],
    ["Référence de la demande", demande.reference],
    ["Déposée le", demande.dateDepot ? formatDate(demande.dateDepot) : null],
    ["Porteur", infos.porteur ?? null],
    ["Activité principale", infos.activite ?? null],
    ["Motif de dérogation", infos.motifDerogation ?? null],
    ["Départements", infos.departements?.join(", ") || null],
    ["Communes", infos.communes?.join(", ") || null],
    ["Espèces impactées", demande.especes.join(", ") || null],
    ["Description", infos.description ?? null],
    ["Absence de solution alternative", infos.justification ?? null],
  ]);

  async function open() {
    ouvert = true;
    await tick();
    dialog?.showModal();
  }
  function close() {
    dialog?.close();
    ouvert = false;
    trigger?.focus();
  }
</script>

<button
  bind:this={trigger}
  type="button"
  class="fr-btn fr-btn--sm fr-btn--tertiary fr-icon-information-line fr-btn--icon-left"
  aria-label={`Voir les infos Onagre de la demande ${nomDemande}`}
  onclick={open}
>
  Voir les infos Onagre
</button>

<dialog
  bind:this={dialog}
  class="m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 text-[var(--text-default-grey)] backdrop:bg-transparent"
  aria-label={`Demande Onagre ${nomDemande}`}
  oncancel={(event) => {
    event.preventDefault();
    close();
  }}
>
  {#if ouvert}
    <Modal title={`Demande Onagre ${nomDemande}`} onClose={close} size="large" insideNativeDialog>
      <dl class="m-0 flex flex-col gap-3 fr-px-3w fr-py-2w text-sm">
        {#each lignes as [libelle, valeur] (libelle)}
          <div>
            <dt class="font-bold">{libelle}</dt>
            <dd class="m-0 whitespace-pre-line">{valeur ?? "non renseigné"}</dd>
          </div>
        {/each}
      </dl>
    </Modal>
  {/if}
</dialog>
