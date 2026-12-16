<script lang="ts">
  import type { DossierFollowerCandidate } from "@pitchou/types/capabilities.ts";
  import AssignmentCombobox from "./AssignmentCombobox.svelte";
  import CurrentDossierFollowers from "./CurrentDossierFollowers.svelte";
  import { followerOption } from "./options.ts";
  type Props = {
    dossierId: number;
    candidates: DossierFollowerCandidate[];
    selected: Set<string>;
    groupsAdded?: boolean;
    saving: boolean;
  };
  let { dossierId, candidates, selected, groupsAdded, saving }: Props = $props();
  const followers = $derived(candidates.filter(({ email }) => selected.has(email)));
  const availableCandidates = $derived(
    candidates.filter(({ email }) => !selected.has(email)).map(followerOption),
  );
</script>

<p id="followers-help-{dossierId}" class="fr-mb-0">
  Ajoutez ou retirez les personnes qui doivent suivre ce dossier.
  {#if groupsAdded}
    Les membres des nouveaux groupes seront disponibles après l’attribution.
  {/if}
</p>
{#if candidates.length === 0}
  <p>Aucun membre n’est disponible dans les groupes instructeurs.</p>
{:else}
  <AssignmentCombobox
    id="dossier-follower-candidate-{dossierId}"
    tab="followers"
    candidates={availableCandidates}
    disabled={saving || availableCandidates.length === 0}
    describedBy="followers-help-{dossierId}"
    onSelect={(email) => selected.add(email)}
  />
  <CurrentDossierFollowers
    {dossierId}
    {followers}
    {saving}
    removeFollower={(email) => selected.delete(email)}
  />
{/if}
