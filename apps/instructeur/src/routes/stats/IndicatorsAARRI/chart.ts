import { AARRI_COLORS } from "@pitchou/ui/aarriColors.ts";

export const AARRI_SERIES = [
  {
    key: "nombreUtilisateuriceAcquis",
    label: "Acquis",
    color: AARRI_COLORS.acquis,
  },
  { key: "nombreUtilisateuriceActif", label: "Activé", color: AARRI_COLORS.actif },
  {
    key: "nombreUtilisateuriceProxyRetenu",
    label: "Proxy-rétention",
    color: AARRI_COLORS.proxyRetenu,
  },
  {
    key: "nombreUtilisateuriceRetenu",
    label: "Retenu",
    color: AARRI_COLORS.retenu,
  },
  {
    key: "nombreUtilisateuriceProxyImpact",
    label: "Proxy-impact",
    color: AARRI_COLORS.proxyImpact,
  },
  {
    key: "nombreUtilisateuriceImpact",
    label: "Impact",
    color: AARRI_COLORS.impact,
  },
] as const;

export function niceChartStep(max: number, targetTicks: number): number {
  const rough = max / targetTicks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalized = rough / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return Math.max(1, step * magnitude);
}
