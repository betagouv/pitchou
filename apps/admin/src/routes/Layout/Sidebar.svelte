<script lang="ts">
  import { page } from "$app/state";
  import { MediaQuery } from "svelte/reactivity";
  import pitchouLogo from "@pitchou/ui/pitchou-logo.svg";
  import pitchouLogoDark from "@pitchou/ui/pitchou-logo-dark.svg";
  import pitchouIcon from "@pitchou/ui/pitchou-icon.svg";
  import type { Permission } from "@pitchou/types/permissions.ts";

  import { NAV, isNavActive } from "./nav.ts";
  import UserCard from "./UserCard.svelte";

  type Props = {
    /** Mobile overlay state; the desktop sidebar remains visible. */
    open: boolean;
    collapsed: boolean;
    onClose: () => void;
    email?: string;
    permissions: readonly Permission[];
  };

  let { open, collapsed, onClose, email, permissions }: Props = $props();
  const visibleNav = $derived(
    NAV.filter((item) => !item.permission || permissions.includes(item.permission)),
  );

  let mobileMenu: HTMLDialogElement;
  const desktop = new MediaQuery("(min-width: 64rem)");

  $effect(() => {
    // At the lg breakpoint, a hidden modal would still block the desktop page.
    if (open && desktop.current) onClose();
    else if (open) mobileMenu.showModal();
    else mobileMenu.close();
  });
</script>

{#snippet content(iconOnly: boolean)}
  <div class="flex h-full flex-col">
    <a
      href="/"
      class="fr-raw-link flex h-14 shrink-0 items-center border-b border-solid border-[color:var(--border-default-grey)] no-underline {iconOnly
        ? 'justify-center px-2'
        : 'gap-2 px-5'}"
      title="Accueil - Pitchou"
    >
      {#if iconOnly}
        <img
          src={pitchouIcon}
          alt="Pitchou Admin"
          width="108"
          height="80"
          class="block h-auto w-9"
        />
      {:else}
        <img
          src={pitchouLogo}
          alt="Pitchou"
          width="209"
          height="40"
          class="logo-light block h-auto w-[140px]"
        />
        <img
          src={pitchouLogoDark}
          alt="Pitchou"
          width="209"
          height="40"
          class="logo-dark block h-auto w-[140px]"
        />
        <span
          class="rounded bg-[var(--background-action-low-blue-france)] px-1.5 py-0.5 text-xs font-semibold tracking-wide text-[color:var(--text-action-high-blue-france)] uppercase"
        >
          Admin
        </span>
      {/if}
    </a>

    <nav class="flex-1 overflow-y-auto p-3" aria-label="Menu principal">
      <div class="flex flex-col gap-1">
        {#each visibleNav as item (item.href)}
          {@const active = isNavActive(page.url.pathname, item.href)}
          <a
            href={item.href}
            aria-current={active ? "page" : undefined}
            title={iconOnly ? item.label : undefined}
            class="fr-raw-link flex items-center rounded-md py-2 text-sm no-underline transition-colors {iconOnly
              ? 'justify-center px-2'
              : 'gap-3 px-3'} {active
              ? 'bg-[var(--background-action-low-blue-france)] font-medium text-[color:var(--text-action-high-blue-france)]'
              : 'text-[color:var(--text-default-grey)] hover:bg-[var(--background-alt-grey-hover)] hover:text-[color:var(--text-title-grey)]'}"
          >
            <span class="{item.icon} fr-icon--sm shrink-0" aria-hidden="true"></span>
            <span class:sr-only={iconOnly}>{item.label}</span>
          </a>
        {/each}
      </div>
    </nav>

    <div class="border-t border-solid border-[color:var(--border-default-grey)] p-3">
      <UserCard {email} collapsed={iconOnly} />
    </div>
  </div>
{/snippet}

<!-- Desktop sidebar -->
<aside
  id="admin-sidebar"
  class="hidden shrink-0 border-r border-solid border-[color:var(--border-default-grey)] bg-[var(--background-alt-grey)] transition-[width] duration-200 lg:block {collapsed
    ? 'w-16'
    : 'w-64'}"
>
  {@render content(collapsed)}
</aside>

<dialog
  bind:this={mobileMenu}
  id="admin-mobile-sidebar"
  aria-label="Menu principal"
  class="m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 text-[var(--text-default-grey)] backdrop:bg-black/40"
  oncancel={onClose}
>
  {#if open}
    <div
      class="h-full w-64 border-r border-solid border-[color:var(--border-default-grey)] bg-[var(--background-alt-grey)]"
    >
      {@render content(false)}
    </div>
    <button
      type="button"
      class="absolute inset-y-0 right-0 left-64 cursor-default"
      aria-label="Fermer le menu"
      onclick={onClose}
    ></button>
  {/if}
</dialog>

<style>
  .logo-dark,
  :global(:root[data-fr-theme="dark"]) .logo-light {
    display: none;
  }

  :global(:root[data-fr-theme="dark"]) .logo-dark {
    display: block;
  }
</style>
