<script lang="ts">
  import { can } from "#lib/access.svelte.ts";
  import { onMount } from "svelte";
  import DatePicker from "@pitchou/ui/DatePicker.svelte";

  import {
    INCEPTION_DATE,
    hoursAgo,
    shortcuts,
    toISODate,
    toTimeValue,
  } from "./SyncDemarcheNumeriqueSection/dates.ts";
  import SyncLogPanel from "./SyncDemarcheNumeriqueSection/SyncLogPanel.svelte";
  import SyncStatusSummary from "./SyncDemarcheNumeriqueSection/SyncStatusSummary.svelte";

  type SyncStatus = {
    running: boolean;
    lastRun: {
      startedAt: string;
      finishedAt: string | null;
      failed: boolean;
    } | null;
    results: Array<{ success: boolean; timestamp: string }>;
    diagnostics?: {
      lastModified: string | null;
      exitCode: number | null;
      logChunk: string;
      logOffset: number;
      logTruncated: boolean;
    };
  };

  const POLL_INTERVAL = 2000;

  const defaultDate = hoursAgo(12);
  let dateValue = $state(toISODate(defaultDate));
  let timeValue = $state(toTimeValue(defaultDate));
  let syncStatus = $state<SyncStatus | null>(null);
  let triggerError = $state<string | null>(null);
  let triggering = $state(false);
  let pollTimeout: ReturnType<typeof setTimeout> | undefined;

  let log = $state("");
  let logTruncated = $state(false);
  let logOffset = 0;
  let logRunStartedAt: string | null = null;

  function resetLog(startedAt: string | null) {
    logRunStartedAt = startedAt;
    log = "";
    logTruncated = false;
    logOffset = 0;
  }

  async function refreshSyncStatus(): Promise<void> {
    clearTimeout(pollTimeout);
    try {
      const requestedOffset = logOffset;
      const query = can("admin:sync:run") ? `?logOffset=${requestedOffset}` : "";
      const response = await fetch(`/api/synchronisation-dn${query}`);
      if (response.status === 401 || response.status === 403) {
        syncStatus = null;
        resetLog(null);
      }
      if (!response.ok) return;
      const status: SyncStatus = await response.json();

      // A new run resets the server-side log buffer: restart from offset 0 so
      // the beginning of the log is not skipped.
      const startedAt = status.lastRun?.startedAt ?? null;
      if (!status.diagnostics || startedAt !== logRunStartedAt) {
        resetLog(startedAt);
        if (status.diagnostics && requestedOffset > 0) return await refreshSyncStatus();
      }

      if (status.diagnostics) {
        log += status.diagnostics.logChunk;
        logTruncated = logTruncated || status.diagnostics.logTruncated;
        logOffset = status.diagnostics.logOffset;
      }
      syncStatus = status;
    } finally {
      clearTimeout(pollTimeout);
      if (syncStatus?.running) pollTimeout = setTimeout(refreshSyncStatus, POLL_INTERVAL);
    }
  }

  async function triggerSync() {
    triggerError = null;
    const lastModified = dateValue ? new Date(`${dateValue}T${timeValue || "00:00"}`) : null;
    if (!lastModified || Number.isNaN(lastModified.getTime())) {
      triggerError = "Date invalide.";
      return;
    }

    triggering = true;
    try {
      const response = await fetch("/api/synchronisation-dn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lastModified: lastModified.toISOString() }),
      });
      if (!response.ok) {
        triggerError = (await response.json().catch(() => null))?.message ?? response.statusText;
        return;
      }
      await refreshSyncStatus();
    } catch (fetchError) {
      triggerError = String(fetchError);
    } finally {
      triggering = false;
    }
  }

  onMount(() => {
    refreshSyncStatus();
    return () => clearTimeout(pollTimeout);
  });
</script>

<section class="admin-panel">
  <h2 class="my-0 text-base font-semibold">Synchronisation Démarches Numériques</h2>
  {#if can("admin:sync:run")}
    <p class="mb-4 text-sm text-[var(--text-mention-grey)]">
      Mettre à jour les dossiers modifiés depuis la date choisie.
    </p>

    <div class="fr-mb-2w">
      <label class="fr-label" for="sync-date">Dossiers modifiés depuis le</label>
      <div class="mt-2 flex flex-wrap items-center gap-3">
        <div class="flex w-56">
          <DatePicker
            id="sync-date"
            label="Dossiers modifiés depuis le"
            value={dateValue}
            min={toISODate(INCEPTION_DATE)}
            max={toISODate(new Date())}
            onChange={(value) => (dateValue = value ?? "")}
          />
        </div>
        <span>à</span>
        <input
          class="fr-input my-0 w-32"
          type="time"
          id="sync-time"
          aria-label="Heure"
          bind:value={timeValue}
        />
      </div>
    </div>

    <div class="fr-mb-2w flex flex-wrap gap-2">
      {#each shortcuts as shortcut (shortcut.label)}
        <button
          class="fr-btn fr-btn--tertiary fr-btn--sm"
          type="button"
          onclick={() => {
            const date = shortcut.date();
            dateValue = toISODate(date);
            timeValue = toTimeValue(date);
          }}
        >
          {shortcut.label}
        </button>
      {/each}
    </div>

    <button
      class="fr-btn"
      type="button"
      disabled={triggering || syncStatus?.running}
      onclick={triggerSync}
    >
      {syncStatus?.running ? "Synchronisation en cours…" : "Lancer la synchronisation"}
    </button>

    {#if triggerError}
      <p class="fr-mt-2w my-0 text-sm text-[color:var(--text-default-error)]">{triggerError}</p>
    {/if}
  {/if}

  {#if syncStatus}
    <SyncStatusSummary
      running={syncStatus.running}
      lastRun={syncStatus.lastRun}
      results={syncStatus.results}
      diagnostics={can("admin:sync:run") ? syncStatus.diagnostics : undefined}
    />
  {/if}

  {#if can("admin:sync:run") && syncStatus?.diagnostics && (log || syncStatus.running)}
    <SyncLogPanel {log} truncated={logTruncated} />
  {/if}
</section>
