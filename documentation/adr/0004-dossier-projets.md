# ADR 4: Dossiers grouped into projects

## Context

Several procedures can belong to the same project without being successive revisions. Onagre contains projects with simultaneous demandes covering different departments. The same distinction is useful for native Pitchou and DN dossiers.

## Decision

A project groups independently editable dossiers. Access is shared across the project; phase, location, decisions, species, comments and following remain specific to a dossier. The interface selects a dossier of the project.

The existing `dossier` row and URL stay the editable unit. `projet` provides the group identity and name; `edge_dossier__projet` provides membership and a display label. A dossier alone needs no membership row. Creating a dossier in a project copies only project description, activity and location. Linking existing dossiers requires instruction access to both, and the interface explicitly announces the sharing of access.

Automatic group access is the union of the rules matched by the dossiers of the project. Direct grants are shared, and the strongest applicable access wins, subject to account permissions. Subsequent administrative grant and override changes apply to every dossier of the project. Grouping existing dossiers therefore broadens access to the union of their existing readers and instructeurs.

Finalized uploads receive fresh storage IDs, independent of client upload IDs. Downloads always recheck current access.

The recorded history of dossier states (`demande_revision` and its triggers) and its comparison view were removed in December 2026, pending a redesign. Removed or replaced documents are deleted again by normal cleanup. The activity feed remains the only history of a dossier.

## Status

Accepted. The business decisions were approved on 3 November 2026, and the decision is implemented. The tables were renamed from `dossier_projet` and `dossier_demande` before the production release, as the domain calls each of them a dossier.

## Consequences

Lists show one tile per dossier, named after its project; a dossier imported from an Onagre demande adds the last three digits of its reference, so sibling dossiers stay distinct. Totals and pagination count dossiers. Exports retain one row per matching dossier. Existing URLs, external identifiers and DN synchronization keep their existing targets.

The Onagre import groups the demandes of each Onagre project: one `projet` per project, one `dossier` per demande and one `edge_dossier__projet` membership each, so the imported dossiers share access like grouped Pitchou dossiers. See `scripts/onagre/LOCAL-IMPORT.md`.
