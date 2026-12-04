export type OnagreDossierNoteKind = "demande_creator" | "species_precision";

/** Onagre information kept for administrators; instructors never see these notes. */
export type OnagreDossierNote = {
  id: string;
  kind: OnagreDossierNoteKind;
  content: string;
  created_at: Date;
};
