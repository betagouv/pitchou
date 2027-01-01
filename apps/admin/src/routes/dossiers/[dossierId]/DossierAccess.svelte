<script lang="ts">
  import { onMount } from "svelte";
  import { loadActiviteReferentiel } from "#lib/actions/adminActivites.ts";
  import { dossierListRevision } from "#lib/dossierChanges.ts";
  import type { PageData } from "./$types";
  import DossierAssignments from "./DossierAssignments.svelte";
  import DossierUserAccess from "./DossierUserAccess.svelte";
  import "./DossierAccess/styles.css";
  let {
    dossierId,
    assignments,
    userAccess,
    activityLabels,
    onChanged,
  }: {
    dossierId: number;
    assignments: PageData["assignments"];
    userAccess: PageData["userAccess"];
    activityLabels: Record<string, string>;
    onChanged: () => Promise<void>;
  } = $props();

  // Keep the dossier form mounted even if refreshing access after Back fails.
  let access = $derived({ assignments, userAccess });
  let labels = $state.raw<Record<string, string> | null>(null);
  let failed = $state(false);
  let refreshing = $state(false);
  let requestId = 0;

  async function readAccess(path: string) {
    const response = await fetch(`/api/dossiers/${dossierId}/${path}`);
    if (!response.ok) throw new Error(response.statusText);
    return response.json();
  }

  async function refresh() {
    const id = ++requestId;
    const initial = assignments;
    refreshing = true;
    try {
      const [groups, people, activities] = await Promise.all([
        readAccess("affectations"),
        readAccess("acces-utilisateurs"),
        loadActiviteReferentiel().catch(() => null),
      ]);
      if (id !== requestId) return;
      // A newer save on this dossier can already have replaced the server data.
      if (initial === assignments) access = { assignments: groups, userAccess: people };
      labels = Object.fromEntries(
        (activities?.activites ?? []).map(({ code, label }) => [code, label]),
      );
      failed = false;
    } catch {
      if (id === requestId && initial === assignments) failed = true;
    } finally {
      if (id === requestId) refreshing = false;
    }
  }

  onMount(() => {
    // The initial values came from the page load.
    let first = true;
    return dossierListRevision.subscribe(() => {
      if (!first) void refresh();
      first = false;
    });
  });
</script>

{#if failed}
  <div class="fr-alert fr-alert--warning" role="alert">
    <p>Impossible d'actualiser les accès au dossier.</p>
    <button class="fr-btn fr-btn--secondary fr-btn--sm" disabled={refreshing} onclick={refresh}
      >Réessayer</button
    >
  </div>
{/if}
<div class="dossier-access" style:display={failed ? "none" : undefined} inert={refreshing}>
  <div class="access-introduction">
    <h2>Qui peut accéder à ce dossier ?</h2>
    <p>
      Gérez les accès des groupes ou accordez un accès à une personne, sans changer ses groupes.
    </p>
    <p class="access-footnote">
      Les accès se cumulent : retirer un accès laisse les autres en place. Les permissions du compte
      restent applicables.
    </p>
  </div>
  <DossierAssignments
    {dossierId}
    initial={access.assignments}
    activityLabels={labels ?? activityLabels}
    {onChanged}
  />
  <DossierUserAccess {dossierId} initial={access.userAccess} {onChanged} />
</div>
