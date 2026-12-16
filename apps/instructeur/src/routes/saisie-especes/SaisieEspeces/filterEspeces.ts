import { normalizeEspeceName, normalizeEspeceText } from "@pitchou/common/stringManipulation.ts";
import type { EspeceProtegee } from "@pitchou/types/especes.d.ts";

export function filterEspecesByText(especes: EspeceProtegee[], text: string) {
  if (!text.trim()) return [];
  const parts = text.trim().split(" ").map(normalizeEspeceText).filter(Boolean);
  const matches: EspeceProtegee[] = [];
  for (const espece of especes) {
    const names = [...espece.nomsScientifiques, ...espece.nomsVernaculaires];
    if (parts.every((part) => names.some((name) => normalizeEspeceName(name).includes(part)))) {
      matches.push(espece);
      if (matches.length === 12) break;
    }
  }
  return matches;
}
