<script lang="ts">
  import { clearSessionOnLogoutNavigation } from "#lib/shared/main.ts";
  import UiHeader from "@pitchou/ui/Header.svelte";
  import AccountMenu from "@pitchou/ui/AccountMenu.svelte";

  import CompactHeader from "./CompactHeader.svelte";

  type Props = {
    nav?: boolean;
    email?: string | undefined;
  };

  let { nav = true, email }: Props = $props();
</script>

{#if nav && email}
  <!-- Internal pages: the compact banner replaces the official DSFR header. -->
  <CompactHeader {email} onLogout={clearSessionOnLogoutNavigation} />
{:else}
  <UiHeader
    serviceTitle="Pitchou"
    serviceTagline="Demandes de Dérogation Espèces Protégées"
    tools={email ? tools : undefined}
    menuLinks={email ? menuLinks : undefined}
    nav={undefined}
  />
{/if}

{#snippet tools()}
  {#if email}
    <AccountMenu
      links={[{ href: "/parametres", label: "Paramètres", icon: "fr-icon-settings-5-line" }]}
      {email}
      onLogout={clearSessionOnLogoutNavigation}
    />
  {/if}
{/snippet}

{#snippet menuLinks()}
  {#if email}
    <AccountMenu
      links={[{ href: "/parametres", label: "Paramètres", icon: "fr-icon-settings-5-line" }]}
      {email}
      onLogout={clearSessionOnLogoutNavigation}
      align="start"
    />
  {/if}
{/snippet}
