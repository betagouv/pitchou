import { getContext, setContext } from "svelte";

const key = Symbol("dossier-map-changes");

class MapChanges {
  imports = $state(0);
  parcels = $state(0);

  get pending() {
    return this.imports > 0 || this.parcels > 0;
  }
}

// Share pending work between the page action, the form and its map, scoped to this dossier.
export function getMapChanges() {
  return getContext<MapChanges>(key) ?? setContext(key, new MapChanges());
}
