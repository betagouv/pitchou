import type { DossierFull } from "@pitchou/types/API_Pitchou.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";

/** Every action writing to the dossier, across the header and the tabs. */
export const writeActions = [
  "Ajouter un avis ou une saisine",
  "Rajouter une décision administrative",
  "Ajouter une pièce jointe",
];

/** Includes internal and shareable content so read-only tests can distinguish them. */
export function fakeReadOnlyDossier(): DossierFull {
  return {
    id: 123 as DossierId,
    name: "Dossier test",
    communes: null,
    departments: ["01"],
    regions: null,
    main_activite: "Travaux",
    source: "demarche_numerique",
    demarche_numerique_number: "456",
    enjeu: false,
    onagre_demande_identifier: null,
    latestCommentaire: null,
    ddep_required: null,
    er_mesures_sufficient: null,
    next_action_expected_from: null,
    next_due_date: null,
    public_consultation_start_date: null,
    public_consultation_end_date: null,
    depot_date: new Date("2026-01-15"),
    evenementsPhase: [],
    especesImpactees: { sourceFile: undefined, impacts: [] },
    cnpnEmailSentEvents: [
      {
        id: "cnpn-send",
        sent_at: "2026-02-01T12:00:00Z",
        delivered_at: "2026-02-01T12:01:00Z",
        opened_at: null,
        delivery_failed_at: null,
        delivery_failure_reason: null,
      },
    ],
    avisExpert: [
      {
        id: "avis-cnpn",
        expert: "CNPN",
        avis: "Avis favorable",
        saisine_date: new Date("2026-02-01"),
        saisine_fichier_url: "/fichier/saisine-cnpn",
        avis_date: new Date("2026-03-01"),
        avis_fichier_url: "/fichier/avis-cnpn",
      },
      {
        id: "avis-autre",
        expert: "Autre expert",
        saisine_date: new Date("2026-02-02"),
        saisine_fichier_url: "/fichier/saisine-autre",
        avis_date: new Date("2026-03-02"),
        avis_fichier_url: "/fichier/avis-autre",
      },
    ],
    decisionsAdministratives: [
      {
        id: "decision-1",
        type: "Arrêté dérogation",
        number: "AP-001",
        signature_date: new Date("2026-04-01"),
        fichier_url: "/fichier/arrete",
        prescriptions: [
          { id: "prescription-1", article_number: "ART-7", description: "Prescription secrète" },
        ],
      },
    ],
    piecesJointesPetitionnaires: [],
    otherAttachments: [
      { type: "Autre", fichier_url: "/fichier/autre", attachment_date: new Date("2026-05-01") },
    ],
  } as unknown as DossierFull;
}
