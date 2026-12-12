<script lang="ts">
  import { onMount } from "svelte";
  import TmpStats from "./TmpStats.svelte";
  import { loadDossiers } from "#lib/dossier/dossier.ts";
  import type { DossierSummary } from "@pitchou/types/API_Pitchou.ts";

  // The store may only hold a list page, so the stats always load every dossier.
  let dossiers = $state<DossierSummary[]>([]);

  onMount(() => {
    loadDossiers()
      .then((loaded) => (dossiers = [...loaded.values()]))
      .catch((err) => console.error("Erreur chargement dossiers", err));
  });
</script>

<TmpStats {dossiers} />
