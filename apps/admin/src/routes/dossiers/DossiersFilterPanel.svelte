<script lang="ts">
  import Select from "@pitchou/ui/Select.svelte";
  import { phases } from "@pitchou/common/phases.ts";

  import type {
    AdminGroupeInstructeurs,
    DossiersFilters,
    DossiersQuery,
  } from "#lib/actions/adminDossierTypes.ts";
  import SearchableSelect from "./SearchableSelect.svelte";
  import { groupeFilterOptions, primaryDepartmentFilterOptions } from "./filterOptions.ts";

  type Props = {
    filters: DossiersFilters;
    /** `null` until the groupes are loaded */
    groupes: AdminGroupeInstructeurs[] | null;
    groupesError: string | null;
    onChange: (updates: Partial<DossiersFilters>) => void;
  };

  let { filters, groupes, groupesError, onChange }: Props = $props();

  const departmentOptions = primaryDepartmentFilterOptions();
  const groupeOptions = $derived(groupeFilterOptions(groupes ?? []));

  const rowClass =
    "flex flex-row items-center gap-4 max-[768px]:flex-col max-[768px]:items-stretch max-[768px]:gap-1 [&_.fr-label]:mb-0 [&_.fr-label]:flex-[0_0_18rem] [&_.fr-label]:max-[768px]:flex-none";
</script>

<fieldset
  id="filter-panel"
  class="border border-[color:var(--border-default-grey)] rounded-[0.25rem] fr-p-2w"
>
  <legend class="text-[1.25rem] fr-text--bold fr-mb-2w fr-p-0">Filtrer les dossiers</legend>
  <div class="flex flex-col gap-3 max-w-[48rem]">
    <div class={rowClass}>
      <label class="fr-label" for="select-phase">Phase</label>
      <Select
        id="select-phase"
        class="flex-auto"
        ariaLabel="Phase choisie"
        options={[
          { value: "", label: "Toutes les phases" },
          ...[...phases].map((phase) => ({ value: phase, label: phase })),
        ]}
        value={filters.phase}
        onChange={(phase) => onChange({ phase })}
      />
    </div>
    <div class={rowClass}>
      <label class="fr-label" for="select-source">Source</label>
      <Select
        id="select-source"
        class="flex-auto"
        ariaLabel="Source choisie"
        options={[
          { value: "", label: "Toutes les sources" },
          { value: "pitchou", label: "Créé dans Pitchou" },
          { value: "dn", label: "Importé de Démarches Numériques" },
          { value: "onagre", label: "Importé d’Onagre" },
          { value: "unknown", label: "Source inconnue" },
        ]}
        value={filters.source}
        onChange={(source) => onChange({ source: source as DossiersQuery["source"] })}
      />
    </div>
    <div class={rowClass}>
      <label class="fr-label" id="select-primary-department-label" for="select-primary-department"
        >Département principal</label
      >
      <div class="flex-auto">
        <SearchableSelect
          id="select-primary-department"
          labelledBy="select-primary-department-label"
          options={departmentOptions}
          value={filters.primaryDepartment}
          onChange={(primaryDepartment) => onChange({ primaryDepartment })}
        />
      </div>
    </div>
    <div class={rowClass}>
      <label class="fr-label" id="select-groupe-label" for="select-groupe">Groupe instructeur</label
      >
      <div class="flex-auto">
        <SearchableSelect
          id="select-groupe"
          labelledBy="select-groupe-label"
          options={groupeOptions}
          value={filters.groupe}
          placeholder={groupes
            ? undefined
            : groupesError
              ? "Groupes indisponibles"
              : "Chargement des groupes…"}
          disabled={!groupes}
          onChange={(groupe) => onChange({ groupe })}
        />
        {#if groupesError}
          <p class="fr-error-text" role="alert">{groupesError}</p>
        {/if}
      </div>
    </div>
  </div>
</fieldset>
