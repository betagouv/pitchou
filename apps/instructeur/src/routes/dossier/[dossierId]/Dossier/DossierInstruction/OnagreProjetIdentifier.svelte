<script lang="ts">
  import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";
  import { ICON_CLASS, LABEL_CLASS, ROW_CLASS } from "./fieldLayout.ts";

  let { dossier }: { dossier: DossierFull } = $props();
</script>

{#if dossier.source === "onagre" && dossier.onagre_projet_identifier}
  <div class={ROW_CLASS}>
    <p class={LABEL_CLASS}>
      <span class="fr-icon-hashtag {ICON_CLASS}" aria-hidden="true"></span>
      N° de projet Onagre
    </p>
    <p class="fr-m-0">{dossier.onagre_projet_identifier}</p>
  </div>
{/if}
