<script lang="ts">
  import {
    personneMoraleSansSiretErrors,
    type PersonneMoraleSansSiretForm,
    type PersonneMoraleSansSiretField,
  } from "./personneMoraleSansSiret.ts";
  let {
    personneMorale,
    showErrors = false,
    disabled = false,
    idPrefix = "personne-morale-sans-siret",
  }: {
    personneMorale: PersonneMoraleSansSiretForm;
    showErrors?: boolean;
    disabled?: boolean;
    idPrefix?: string;
  } = $props();
  const errors = $derived(showErrors ? personneMoraleSansSiretErrors(personneMorale) : {});
</script>

<p class="fr-hint-text">
  Pour rattacher un établissement, sélectionnez « Personne morale avec SIRET » et renseignez son
  SIRET.
</p>

{#snippet textField(
  field: PersonneMoraleSansSiretField,
  label: string,
  required = false,
  hint?: string,
)}
  <div class="fr-input-group" class:fr-input-group--error={errors[field]}>
    <label class="fr-label" for={`${idPrefix}-${field}`}
      >{label}{required ? " *" : ""}{#if hint}<span class="fr-hint-text">{hint}</span>{/if}</label
    >
    <input
      class="fr-input"
      id={`${idPrefix}-${field}`}
      {disabled}
      {required}
      inputmode={field === "siren" ? "numeric" : undefined}
      aria-invalid={errors[field] ? true : undefined}
      aria-describedby={errors[field] ? `${idPrefix}-${field}-error` : undefined}
      bind:value={personneMorale[field]}
    />
    {#if errors[field]}<p class="fr-error-text" id={`${idPrefix}-${field}-error`}>
        {errors[field]}
      </p>{/if}
  </div>
{/snippet}

{@render textField("name", "Nom", true)}
{@render textField("address", "Adresse")}
{@render textField("siren", "SIREN", false, "9 chiffres, facultatif")}
