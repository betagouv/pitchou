<script lang="ts">
  import type { PageData } from "./$types";
  import { departementLabel } from "@pitchou/common/departements.ts";
  import SearchableSelect from "../dossiers/SearchableSelect.svelte";
  import { departementFilterOptions, matchesDepartement } from "./departementFilter.ts";
  import { statutBadges } from "./labels.ts";

  let { data }: { data: PageData } = $props();

  const onglets = [
    { id: "a_examiner", label: "À examiner" },
    { id: "decides", label: "Décidés" },
    { id: "tous", label: "Tous" },
  ] as const;
  let onglet = $state<(typeof onglets)[number]["id"]>("a_examiner");
  let departement = $state("");

  const inOnglet = (statut: string, id: string) =>
    id === "tous" || (id === "a_examiner") === (statut === "a_examiner");
  let filtres = $derived(data.projets.filter((p) => matchesDepartement(p, departement)));
  const count = (id: string) => filtres.filter((p) => inOnglet(p.statut, id)).length;
  let projets = $derived(filtres.filter((p) => inOnglet(p.statut, onglet)));
  let departementOptions = $derived(
    departementFilterOptions(data.projets.filter((p) => inOnglet(p.statut, onglet))),
  );
</script>

<div class="flex flex-col gap-6">
  <p class="m-0 max-w-3xl">
    Les projets Onagre ci-dessous n’ont pas été importés parce qu’ils ressemblent à des dossiers
    déjà dans Pitchou.<br />Pour chaque projet Onagre, décider s’il possède une demande
    correspondant à un dossier Pitchou.
  </p>

  <div
    role="group"
    aria-label="Filtrer les projets"
    class="flex w-fit gap-1 rounded-lg bg-[var(--background-alt-grey)] p-1"
  >
    {#each onglets as item (item.id)}
      <button
        type="button"
        aria-pressed={onglet === item.id}
        class={[
          "rounded-md px-4 py-1.5 text-sm font-medium",
          onglet === item.id && "bg-[var(--background-default-grey)] shadow-sm",
        ]}
        onclick={() => (onglet = item.id)}
      >
        {item.label}
        <span class="font-normal text-[var(--text-mention-grey)]">{count(item.id)}</span>
      </button>
    {/each}
  </div>

  <div class="flex max-w-xl items-center gap-4 max-[768px]:flex-col max-[768px]:items-stretch">
    <label class="fr-label mb-0 shrink-0" id="filtre-departement-label" for="filtre-departement">
      Département
    </label>
    <div class="flex-auto">
      <SearchableSelect
        id="filtre-departement"
        labelledBy="filtre-departement-label"
        options={departementOptions}
        value={departement}
        onChange={(value) => (departement = value)}
      />
    </div>
  </div>

  {#if projets.length === 0}
    <p class="m-0 text-[var(--text-mention-grey)]">Aucun projet dans cette liste.</p>
  {:else}
    <div class="overflow-x-auto rounded-xl border border-[var(--border-default-grey)]">
      <table class="w-full border-collapse text-sm">
        <caption class="sr-only">Projets Onagre à rapprocher de dossiers Pitchou</caption>
        <thead class="bg-[var(--background-alt-grey)] text-left text-[var(--text-mention-grey)]">
          <tr>
            <th scope="col" class="px-4 py-2 font-medium">Action</th>
            <th scope="col" class="px-4 py-2 font-medium">Nom du projet</th>
            <th scope="col" class="px-4 py-2 font-medium">Numéro du projet Onagre</th>
            <th scope="col" class="px-4 py-2 font-medium">Départements</th>
            <th scope="col" class="px-4 py-2 font-medium">Nb de demandes</th>
            <th scope="col" class="px-4 py-2 font-medium">Statut</th>
          </tr>
        </thead>
        <tbody>
          {#each projets as projet (projet.onagreProjetId)}
            {@const badge = statutBadges[projet.statut]}
            <tr class="border-t border-[var(--border-default-grey)]">
              <td class="px-4 py-3">
                <a
                  class="fr-btn fr-btn--sm fr-btn--secondary"
                  href={`/rapprochement-onagre/${encodeURIComponent(projet.onagreProjetId)}`}
                  aria-label={`${projet.statut === "a_examiner" ? "Examiner" : "Voir"} le projet ${projet.nom}`}
                >
                  {projet.statut === "a_examiner" ? "Examiner" : "Voir"}
                </a>
              </td>
              <th scope="row" class="px-4 py-3 text-left font-medium">{projet.nom}</th>
              <td class="px-4 py-3">{projet.onagreProjetId}</td>
              <td class="px-4 py-3">
                {projet.departements.map(departementLabel).join(", ") || "Non renseigné"}
              </td>
              <td class="px-4 py-3">{projet.demandes}</td>
              <td class="px-4 py-3">
                <span class={["fr-badge fr-badge--sm fr-badge--no-icon", badge.className]}>
                  {badge.label}
                </span>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
