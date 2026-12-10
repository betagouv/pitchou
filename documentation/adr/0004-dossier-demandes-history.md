# ADR 4: Independent demandes

## Context

Several procedures can belong to the same project without being successive revisions. Onagre contains projects with simultaneous demandes covering different departments. The same distinction is useful for native Pitchou and DN dossiers.

## Decision

A dossier groups independently editable demandes. Access is shared across the dossier; phase, location, decisions, species, comments and following remain specific to a demande. The interface selects a demande.

For compatibility, the existing `dossier` row and URL represent the editable demande. `dossier_projet` provides the group identity and name; `dossier_demande` provides membership and a display label. Existing single demandes need no membership row. Creating a demande copies only project description, activity and location. Linking existing demandes requires instruction access to both, and the interface explicitly announces the sharing of access.

Automatic group access is the union of the rules matched by the member demandes. Direct grants are shared, and the strongest applicable access wins, subject to account permissions. Subsequent administrative grant and override changes apply to every member. Grouping existing demandes therefore broadens access to the union of their existing readers and instructeurs.

Finalized uploads receive fresh storage IDs, independent of client upload IDs. Downloads always recheck current access.

The recorded history of demande states (`demande_revision` and its triggers) and its comparison view were removed in December 2026, pending a redesign. Removed or replaced documents are deleted again by normal cleanup. The activity feed remains the only history of a demande.

## Status

Accepted. The business decisions were approved on 3 November 2026, and the decision is implemented.

## Consequences

Lists show one tile per demande, named after its project; an imported Onagre demande adds the last three digits of its reference, so sibling demandes stay distinct. Totals and pagination count demandes. Exports retain one row per matching demande. Existing URLs, external identifiers and DN synchronization keep their existing targets.

The Onagre import groups the demandes of each Onagre project: one `dossier_projet` per project, one `dossier` per demande and one `dossier_demande` membership each, so the imported demandes share access like grouped Pitchou demandes. See `scripts/onagre/LOCAL-IMPORT.md`.
