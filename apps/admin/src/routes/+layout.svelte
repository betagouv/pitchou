<script lang="ts">
  import "../app.css";

  import { beforeNavigate } from "$app/navigation";
  import * as env from "$app/env/public";
  import { untrack } from "svelte";

  import UiHeader from "@pitchou/ui/Header.svelte";
  import UiFooter from "@pitchou/ui/Footer.svelte";
  import AccountMenu from "@pitchou/ui/AccountMenu.svelte";
  import EnvironmentBanner from "@pitchou/ui/EnvironmentBanner.svelte";
  import RevalidateOnHistoryRestore from "@pitchou/ui/RevalidateOnHistoryRestore.svelte";

  import AdminHeader from "./Layout/Header.svelte";
  import Sidebar from "./Layout/Sidebar.svelte";
  import { uploadLimit } from "#lib/upload/uploadLimit.svelte.ts";

  import type { LayoutData } from "./$types";

  let { children, data }: { children: import("svelte").Snippet; data: LayoutData } = $props();

  // File pickers read the limit from here; the server owns the value.
  $effect(() => {
    uploadLimit.maxBytes = data.maxUploadSizeBytes;
  });

  let sidebarOpen = $state(false);
  let sidebarCollapsed = $state(untrack(() => data.sidebarCollapsed));

  function toggleSidebar() {
    sidebarCollapsed = !sidebarCollapsed;
    const value = sidebarCollapsed ? "collapsed" : "expanded";
    document.cookie = `pitchou-admin-sidebar=${value}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  }

  // A failed autosave can keep the editor open. Leave its retry button accessible.
  beforeNavigate(() => {
    sidebarOpen = false;
  });
</script>

<svelte:head>
  <title>Pitchou — Admin</title>
</svelte:head>

<RevalidateOnHistoryRestore enabled={Boolean(data.user)} />

{#if data.isAdmin}
  <div class="flex h-dvh flex-col overflow-hidden">
    <EnvironmentBanner staging={env.PUBLIC_PITCHOU_ENV === "staging"} />

    <!-- Logged-in admins get the internal-tool shell: sidebar + topbar, no DSFR chrome. -->
    <div class="admin-ui relative flex min-h-0 flex-1 overflow-hidden">
      <Sidebar
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onClose={() => (sidebarOpen = false)}
        email={data.user?.email}
        permissions={data.user?.permissions ?? []}
      />

      <!-- Contain absolute elements such as hidden table captions inside this scroll area. -->
      <div
        class="relative flex min-h-0 min-w-0 flex-1 scroll-pt-16 flex-col overflow-y-auto overscroll-y-contain"
      >
        <AdminHeader
          {sidebarCollapsed}
          onMobileMenuClick={() => (sidebarOpen = true)}
          onSidebarToggle={toggleSidebar}
        />

        <!-- Full-width content with slim padding, like the rest of the shell. -->
        <main tabindex="-1" id="main" class="flex flex-1 flex-col p-2">
          {@render children()}
        </main>
      </div>
    </div>
  </div>
{:else}
  <!-- Logged-out (or non-admin) screens keep the standard DSFR layout. -->
  <EnvironmentBanner staging={env.PUBLIC_PITCHOU_ENV === "staging"} />

  <UiHeader
    serviceTitle="Pitchou"
    serviceTagline="Administration"
    tools={data.user ? tools : undefined}
    menuLinks={data.user ? menuLinks : undefined}
  />

  <main tabindex="-1" id="main" class="admin-ui">
    <div class="fr-container fr-py-6w">
      {@render children()}
    </div>
  </main>

  <UiFooter description="Administration de Pitchou." />
{/if}

{#snippet tools()}
  <AccountMenu email={data.user?.email} />
{/snippet}

{#snippet menuLinks()}
  <AccountMenu align="start" email={data.user?.email} />
{/snippet}
