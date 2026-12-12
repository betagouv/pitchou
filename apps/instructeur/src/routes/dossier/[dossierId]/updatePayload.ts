import { isCalendarDate, parseCalendarDate } from "@pitchou/common/calendarDate.ts";
import { error } from "@sveltejs/kit";

import { rejectUnknownProperties } from "#lib/server/requestValidation.ts";
import { phases, prochaineActionAttenduePar } from "@pitchou/common/phases.ts";

import type { DossierNextActionExpectedFrom, DossierPhase } from "@pitchou/types/API_Pitchou.ts";
import type Dossier from "@pitchou/types/database/public/Dossier.ts";
import type { DossierId } from "@pitchou/types/database/public/Dossier.ts";
import type { EvenementPhaseDossierInitializer } from "@pitchou/types/database/public/EvenementPhaseDossier.ts";

export type DossierUpdate = Partial<
  Dossier & { evenementsPhase: EvenementPhaseDossierInitializer[] }
>;

const dossierUpdateProperties = new Set([
  "next_action_expected_from",
  "next_due_date",
  "ddep_depot_date",
  "onagre_demande_identifier",
  "enjeu",
  "ddep_required",
  "er_mesures_sufficient",
  "public_consultation_start_date",
  "public_consultation_end_date",
  "evenementsPhase",
]);

const phaseEventProperties = new Set([
  "dossier",
  "phase",
  "timestamp",
  "caused_by_personne",
  "demarche_numerique_agent_email",
  "demarche_numerique_motivation",
]);

function parsePhaseEvent(value: unknown, dossierId: DossierId): EvenementPhaseDossierInitializer {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    error(400, "Chaque évènement de phase doit être un objet.");
  }
  const event = value as Record<string, unknown>;
  rejectUnknownProperties(event, phaseEventProperties);

  if (event.dossier !== dossierId) {
    error(400, `La propriété 'dossier' de l'évènement doit valoir ${dossierId}.`);
  }
  if (typeof event.phase !== "string" || !phases.has(event.phase as DossierPhase)) {
    error(400, `La propriété 'phase' de l'évènement n'est pas valide.`);
  }
  // Only the Onagre import records undated phases; instructors always date a phase change.
  if (typeof event.timestamp !== "string" || Number.isNaN(Date.parse(event.timestamp))) {
    error(400, `La propriété 'timestamp' de l'évènement doit être une date valide.`);
  }
  for (const property of [
    "caused_by_personne",
    "demarche_numerique_agent_email",
    "demarche_numerique_motivation",
  ] as const) {
    if (event[property] !== undefined && event[property] !== null) {
      error(400, `La propriété '${property}' de l'évènement doit être null.`);
    }
  }

  return {
    dossier: dossierId,
    phase: event.phase as DossierPhase,
    timestamp: new Date(event.timestamp),
    caused_by_personne: null,
    demarche_numerique_agent_email: null,
    demarche_numerique_motivation: null,
  };
}

export function parseDossierUpdate(
  value: Record<string, unknown>,
  dossierId: DossierId,
): DossierUpdate {
  rejectUnknownProperties(value, dossierUpdateProperties);

  if (
    value.onagre_demande_identifier !== undefined &&
    typeof value.onagre_demande_identifier !== "string"
  ) {
    error(400, `La propriété 'onagre_demande_identifier' doit être une chaîne.`);
  }

  if (
    value.next_action_expected_from !== undefined &&
    value.next_action_expected_from !== null &&
    (typeof value.next_action_expected_from !== "string" ||
      !prochaineActionAttenduePar.has(
        value.next_action_expected_from as DossierNextActionExpectedFrom,
      ))
  ) {
    error(400, `La propriété 'next_action_expected_from' n'est pas valide.`);
  }

  if (value.enjeu !== undefined && typeof value.enjeu !== "boolean") {
    error(400, `La propriété 'enjeu' doit être un booléen.`);
  }
  for (const property of ["ddep_required", "er_mesures_sufficient"] as const) {
    if (
      value[property] !== undefined &&
      value[property] !== null &&
      typeof value[property] !== "boolean"
    ) {
      error(400, `La propriété '${property}' doit être un booléen ou null.`);
    }
  }

  for (const property of [
    "public_consultation_start_date",
    "public_consultation_end_date",
    "next_due_date",
    "ddep_depot_date",
  ] as const) {
    const rawDate = value[property];
    if (rawDate === undefined || rawDate === null) continue;
    if (typeof rawDate !== "string" || Number.isNaN(Date.parse(rawDate))) {
      error(400, `La propriété '${property}' doit être une date valide ou null.`);
    }
    if (property === "ddep_depot_date" && !isCalendarDate(rawDate))
      error(400, "La date de dépôt du DDEP doit être une date au format AAAA-MM-JJ.");
    value[property] =
      property === "ddep_depot_date" ? parseCalendarDate(rawDate) : new Date(rawDate);
  }

  if (value.evenementsPhase !== undefined) {
    if (!Array.isArray(value.evenementsPhase)) {
      error(400, `La propriété 'evenementsPhase' doit être un tableau.`);
    }
    value.evenementsPhase = value.evenementsPhase.map((event) => parsePhaseEvent(event, dossierId));
  }

  return value as DossierUpdate;
}

export function parseDossierId(raw: string): DossierId {
  const id = Number(raw);
  if (!Number.isFinite(id)) {
    error(400, "dossierId invalide");
  }
  return id as DossierId;
}
