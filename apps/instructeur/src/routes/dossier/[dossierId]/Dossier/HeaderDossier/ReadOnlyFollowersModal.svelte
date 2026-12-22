<script lang="ts">
  import { onMount } from "svelte";
  import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";

  type Props = {
    dossierName: DossierFull["name"];
    followers: string[];
    onClose: () => void;
  };

  let { dossierName, followers, onClose }: Props = $props();
  let dialog: HTMLDialogElement;
  const titleId = $props.id();

  onMount(() => dialog.showModal());
</script>

<dialog
  bind:this={dialog}
  class="pitchou-dialog w-[min(32rem,calc(100vw-2rem))] border-0 fr-p-3w"
  style="margin: auto;"
  aria-labelledby={titleId}
  onclose={onClose}
>
  <h2 id={titleId} class="fr-h4 fr-mb-1w">Suivi du dossier</h2>
  <p>{dossierName}</p>
  <h3 class="fr-h6">Instructeur·ice(s) suivant le dossier</h3>
  <ul class="list-none fr-m-0 fr-p-0 border border-[color:var(--border-default-grey)]">
    {#each followers as email (email)}
      <li
        class="fr-py-1w fr-px-2w [overflow-wrap:anywhere] border-b border-[color:var(--border-default-grey)] last:border-b-0"
      >
        {email}
      </li>
    {/each}
  </ul>
  <form method="dialog" class="flex justify-end fr-mt-3w">
    <button class="fr-btn" type="submit">Fermer</button>
  </form>
</dialog>
