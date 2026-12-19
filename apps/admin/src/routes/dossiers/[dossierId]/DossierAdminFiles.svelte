<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import { maxSpeciesFileBytes, speciesFileError } from "#lib/speciesFile.ts";
  import { uploadSizeError, uploadSizeHint } from "#lib/upload/uploadLimit.svelte.ts";
  import { pageHeader } from "#lib/pageHeader.svelte.ts";
  import {
    uploadPieceJointe,
    deletePieceJointe,
    uploadEspecesImpactees,
    deleteEspecesImpactees,
    type AdminDossierDetail,
  } from "#lib/actions/adminDossiers.ts";

  type Props = {
    detail: AdminDossierDetail;
    onChanged: () => Promise<void>;
    kind: "pieces-jointes" | "especes-impactees";
    title: string;
    allowUpload?: boolean;
    embedded?: boolean;
  };

  let { detail, onChanged, kind, title, allowUpload = true, embedded = false }: Props = $props();

  const canManage = $derived(
    can(kind === "pieces-jointes" ? "admin:dossiers:files" : "admin:dossiers:species"),
  );
  let busy = $state(false);
  let fileError = $state<string | null>(null);
  let pieceJointeInput = $state<HTMLInputElement | undefined>();
  let especesInput = $state<HTMLInputElement | undefined>();

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("fr-FR");
  }

  async function run(action: () => Promise<void>) {
    busy = true;
    fileError = null;
    const confirmSaved = pageHeader.beginSave("Fichiers mis à jour");
    try {
      await action();
      await onChanged();
      confirmSaved();
    } catch (e) {
      fileError = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  function onPieceJointeSelected() {
    const file = pieceJointeInput?.files?.[0];
    if (!file) return;
    run(async () => {
      await uploadPieceJointe(detail.dossier.id, file);
      if (pieceJointeInput) pieceJointeInput.value = "";
    });
  }

  function onEspecesSelected() {
    const file = especesInput?.files?.[0];
    if (!file) return;
    fileError = speciesFileError(file) ?? uploadSizeError([file]);
    if (fileError) {
      if (especesInput) especesInput.value = "";
      return;
    }
    run(async () => {
      await uploadEspecesImpactees(detail.dossier.id, file);
      if (especesInput) especesInput.value = "";
    });
  }
</script>

<section class={embedded ? "" : "fr-pt-3w border-t border-[color:var(--border-default-grey)]"}>
  {#if embedded}<h4>{title}</h4>{:else}<h2>{title}</h2>{/if}

  {#if fileError}
    <div class="fr-alert fr-alert--error fr-alert--sm fr-mb-2w" role="alert">
      <p>{fileError}</p>
    </div>
  {/if}

  {#if kind === "pieces-jointes"}
    {#if detail.piecesJointes.length >= 1}
      <div class="fr-table fr-table--bordered">
        <table>
          <thead>
            <tr>
              <th scope="col">Fichier</th>
              <th scope="col">Ajouté le</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each detail.piecesJointes as pieceJointe (pieceJointe.id)}
              <tr>
                <td>{pieceJointe.name}</td>
                <td>
                  {formatDate(pieceJointe.demarche_numerique_created_at ?? pieceJointe.created_at)}
                </td>
                <td>
                  <button
                    type="button"
                    class="fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-delete-line fr-btn--icon-left"
                    disabled={busy || !canManage}
                    onclick={() => run(() => deletePieceJointe(detail.dossier.id, pieceJointe.id))}
                  >
                    Supprimer
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p>Aucune pièce jointe.</p>
    {/if}

    {#if allowUpload && canManage}
      <div class="fr-upload-group fr-mb-3w">
        <label class="fr-label" for="upload-piece-jointe">
          Ajouter une pièce jointe
          <span class="fr-hint-text"
            >Le fichier apparaîtra dans l'onglet Pièces jointes du dossier.</span
          >
        </label>
        <input
          class="fr-upload"
          id="upload-piece-jointe"
          type="file"
          disabled={busy || !canManage}
          bind:this={pieceJointeInput}
          onchange={onPieceJointeSelected}
        />
      </div>
    {/if}
  {:else}
    {#if detail.especesImpactees}
      <div class="flex items-center gap-4 flex-wrap fr-mb-2w">
        <p class="fr-mb-0">Fichier actuel : {detail.especesImpactees.name}</p>
        <button
          type="button"
          class="fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-delete-line fr-btn--icon-left"
          disabled={busy || !canManage}
          onclick={() => run(() => deleteEspecesImpactees(detail.dossier.id))}
        >
          Supprimer
        </button>
      </div>
    {:else}
      <p>Aucun fichier d'espèces impactées.</p>
    {/if}
    {#if allowUpload && canManage}
      <div class="fr-upload-group">
        <label class="fr-label" for="upload-especes-impactees">
          {detail.especesImpactees ? "Remplacer le fichier" : "Ajouter le fichier"}
          <span class="fr-hint-text">
            Fichier issu de l'outil de saisie des espèces (.ods, .xlsx). Il remplace l'actuel.
            {uploadSizeHint(maxSpeciesFileBytes)}
          </span>
        </label>
        <input
          class="fr-upload"
          id="upload-especes-impactees"
          type="file"
          disabled={busy || !canManage}
          bind:this={especesInput}
          onchange={onEspecesSelected}
        />
      </div>
    {/if}
  {/if}
</section>
