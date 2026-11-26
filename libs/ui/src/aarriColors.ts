import type { NiveauAARRI } from "@pitchou/types/API_Pitchou.ts";

export const AARRI_COLORS = {
  impact: "#f767ef",
  proxyImpact: "#fbb8f6",
  retenu: "#fa7659",
  proxyRetenu: "#fcbfb7",
  actif: "#c1a42d",
  acquis: "#58b77d",
  base: "#8ba7f8",
} as const satisfies Record<NiveauAARRI | "proxyImpact" | "proxyRetenu", string>;
