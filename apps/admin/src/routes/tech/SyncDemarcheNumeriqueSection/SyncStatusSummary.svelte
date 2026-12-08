<script lang="ts">
  import { dateTimeFormat } from "./dates.ts";

  type Props = {
    running: boolean;
    lastRun: {
      startedAt: string;
      failed: boolean;
    } | null;
    results: Array<{ success: boolean; timestamp: string }>;
    diagnostics?: {
      lastModified: string | null;
      exitCode: number | null;
    };
  };

  let { running, lastRun, results, diagnostics }: Props = $props();

  const lastSuccess = $derived(results.find((result) => result.success));
  const lastFailure = $derived(results.find((result) => !result.success));
</script>

<div class="fr-mt-2w text-sm text-[color:var(--text-default-grey)]">
  {#if running && lastRun}
    <p class="my-0">
      Synchronisation lancée le {dateTimeFormat.format(new Date(lastRun.startedAt))}
      {#if diagnostics?.lastModified}
        (dossiers modifiés depuis le {dateTimeFormat.format(new Date(diagnostics.lastModified))})
      {/if}
      …
    </p>
  {/if}
  {#if lastRun?.failed}
    <p class="my-0 text-[color:var(--text-default-error)]">
      Le dernier lancement depuis cette page a échoué{#if diagnostics?.exitCode != null}
        (code {diagnostics.exitCode}){/if}.
    </p>
  {/if}
  {#if lastSuccess}
    <p class="my-0">
      Dernière synchronisation réussie : {dateTimeFormat.format(new Date(lastSuccess.timestamp))}
    </p>
  {/if}
  {#if lastFailure}
    <p class="my-0">
      Dernière synchronisation échouée : {dateTimeFormat.format(new Date(lastFailure.timestamp))}
    </p>
  {/if}
</div>
