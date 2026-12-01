<script lang="ts">
  import type { NiveauAARRI } from "@pitchou/types/API_Pitchou.ts";
  import { AARRI_COLORS } from "@pitchou/ui/aarriColors.ts";
  import { NIVEAU_LABELS } from "./utilisateursList.ts";

  type Props = {
    niveau: NiveauAARRI;
  };

  let { niveau }: Props = $props();
</script>

<p
  class="fr-badge fr-badge--sm"
  style:background-color={AARRI_COLORS[niveau]}
  style:color="#161616"
>
  {NIVEAU_LABELS[niveau]}
</p>
