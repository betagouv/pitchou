export type OnagreDossierNoteKind = "demande_creator" | "species_precision";

/** Onagre information kept for administrators. Instructors with full access only see the demande creator. */
export type OnagreDossierNote = {
  id: string;
  kind: OnagreDossierNoteKind;
  content: string;
  created_at: Date;
};
