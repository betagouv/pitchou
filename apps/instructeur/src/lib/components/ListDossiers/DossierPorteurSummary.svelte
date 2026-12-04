<script lang="ts">
  import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";
  import { applicant } from "./presentation.ts";
  let { dossier, unread }: { dossier: DossierSummary; unread: boolean } = $props();
  const dossierApplicant = $derived(applicant(dossier));
</script>

<p
  class="dossier-text fr-mb-0 truncate {unread ? 'font-bold' : 'font-normal'}"
  title={dossierApplicant.name}
>
  <span class="fr-sr-only">{dossierApplicant.role}&nbsp;:</span>
  {dossierApplicant.name}
</p>

<style>
  .dossier-text {
    font-size: 0.875rem;
    line-height: 1.5rem;
  }
</style>
