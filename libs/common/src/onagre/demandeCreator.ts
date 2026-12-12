// Matches the `Nom : …` line written by scripts/onagre/local-import/notes.mjs.
const NAME_LINE = /^Nom : (.+)$/mu;
// Kept in sync with the SQL version in libs/server/src/database/dossier/list/search.ts.
const DEACTIVATED = /^#+\s*(.*\S)\s*-\s*Ne pas utiliser$/iu;

/**
 * The name of the Onagre actor who created the demande, read from its imported admin note.
 * Instructors see only this name: emails, service and actor type stay in the admin note.
 * Deactivated Onagre accounts (`### DUPONT Marie - Ne pas utiliser`) show their bare name.
 */
export function onagreDemandeCreatorName(noteContent: string | null | undefined): string | null {
  const name = noteContent?.match(NAME_LINE)?.[1]?.trim();
  if (!name) return null;
  return name.match(DEACTIVATED)?.[1] || name;
}
