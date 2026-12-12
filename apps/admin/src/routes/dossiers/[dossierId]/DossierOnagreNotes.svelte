<script lang="ts">
  import type { OnagreDossierNote } from "@pitchou/types/onagreDossierNote.ts";

  let { notes }: { notes: OnagreDossierNote[] } = $props();

  // Key order is the display order.
  const kindLabels: Record<OnagreDossierNote["kind"], string> = {
    demande_creator: "Créateur de la demande",
    species_precision: "Espèces et impacts",
  };
  const order = Object.keys(kindLabels);
  const sorted = $derived(notes.toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)));

  // The category heading replaces the "Onagre · …" title line of the imported text.
  const body = (content: string) => content.replace(/^Onagre · [^\n]*\n+/u, "");
</script>

<section>
  <h2>Notes Onagre</h2>
  {#each sorted as note (note.id)}
    <article class="fr-mb-3w">
      <h3 class="fr-h6 fr-mb-1w">{kindLabels[note.kind]}</h3>
      <p class="note-content">{body(note.content)}</p>
    </article>
  {/each}
</section>

<style>
  .note-content {
    white-space: pre-wrap;
  }
</style>
