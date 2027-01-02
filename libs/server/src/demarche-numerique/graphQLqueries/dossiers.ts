import { dossierFragments } from "./dossierFragments.ts";
import { champFragments } from "./champFragments.ts";
import { entityFragments, fileFragment } from "./entityFragments.ts";

export const dossiersQuery = `
query getDemarche(
  $demarcheNumber: Int!
  $state: DossierState
  $first: Int
  $last: Int
  $before: String
  $after: String
  $archived: Boolean
  $revision: ID
  $createdSince: ISO8601DateTime
  $updatedSince: ISO8601DateTime
  $includeDossiers: Boolean = true
  $includeChamps: Boolean = true
  $includeAnotations: Boolean = true
  $includeTraitements: Boolean = true
  $includeInstructeurs: Boolean = false
  $includeAvis: Boolean = true
  $includeMessages: Boolean = true
  $includeCorrections: Boolean = false
) {
  demarche(number: $demarcheNumber) {
    id
    number
    title
    state
    dateCreation
    dossiers(
      state: $state
      first: $first
      last: $last
      before: $before
      after: $after
      archived: $archived
      createdSince: $createdSince
      updatedSince: $updatedSince
      revision: $revision
    ) @include(if: $includeDossiers) {
      pageInfo { ...PageInfoFragment }
      nodes { ...DossierFragment }
    }
  }
}
${dossierFragments}
${champFragments}
${entityFragments}`;

// File retries must not fetch unrelated applicant data or replay old dossier fields.
export const dossierFilesQuery = `
query getDossierFiles($number: Int!) {
  dossier(number: $number) {
    id
    number
    demarche { number }
    motivationAttachment { ...FileFragment }
    traitements { state dateTraitement }
    champs { ...FileField ...RepeatedFiles }
    annotations { ...FileField ...RepeatedFiles }
  }
}
fragment FileField on Champ {
  __typename
  id
  label
  ... on PieceJustificativeChamp { files { ...FileFragment } }
}
fragment RepeatedFiles on Champ {
  ... on RepetitionChamp { rows { champs { ...FileField } } }
}
${fileFragment}`;
