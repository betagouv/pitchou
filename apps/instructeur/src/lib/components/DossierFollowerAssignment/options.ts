import type { DossierFollowerCandidate, InstructionGroup } from "@pitchou/types/capabilities.ts";

export type AssignmentTab = "followers" | "groups";
export type AssignmentOption = { value: string; title: string; detail?: string; keywords?: string };

export const labels = {
  followers: {
    label: "Ajouter une personne au suivi du dossier",
    full: "Toutes les personnes suivent déjà ce dossier",
    placeholder: "Rechercher un·e instructeur·ice…",
    close: "Fermer la liste des personnes",
    open: "Afficher toutes les personnes",
    list: "Personnes pouvant suivre le dossier",
    empty: "Aucune personne trouvée",
  },
  groups: {
    label: "Ajouter un groupe instructeur",
    full: "Tous les groupes sont déjà attribués",
    placeholder: "Nom ou n° de département…",
    close: "Fermer la liste des groupes",
    open: "Afficher tous les groupes",
    list: "Groupes disponibles",
    empty: "Aucun groupe trouvé",
  },
};

export function followerOption({
  email,
  firstNames,
  lastName,
}: DossierFollowerCandidate): AssignmentOption {
  const name = [firstNames, lastName].filter(Boolean).join(" ");
  return { value: email, title: name || email, detail: name ? email : undefined };
}

export function groupOption({ id, name, departments }: InstructionGroup): AssignmentOption {
  const keywords = departments.join(", ");
  return {
    value: id,
    title: name,
    keywords,
    detail: departments.length > 20 ? departments.length + " départements" : keywords,
  };
}
