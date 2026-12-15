# Application-owned routing and notifications

The shared server package owns rule matching, effective access, assignment recalculation, follow cleanup, notification eligibility, scheduling and outbox transition history. Both apps and the synchronization worker use it. PostgreSQL stores the records and enforces foreign keys, uniqueness and transactions. SQL queries remain in TypeScript for bulk matching, counts and pagination, without installed business functions.

## Transaction contract

- Acquire `lockDossierAccess` before changing routing, account permissions, membership, direct grants or follow state. Read authorization again after acquiring the lock.
- After all routing changes in an operation, call `recalculateAssignments` once before commit. Supply affected dossier IDs for dossier edits. Rule and activity changes can affect every dossier and use an unrestricted recalculation. Administrative rule changes and seeds use `silent: true` to establish arrival baselines without sending mail.
- After account, permission, membership or direct-grant changes, call `reconcileDossierAccess` before commit. It preserves follows while any reading access remains and cancels ineligible pending emails.
- `changeAssignments` and `changeDossierAccess` wrap these steps for scripts and fixtures. Production services that already own a transaction call the same primitives. Never recalculate between deleting and reinserting rules in a single operation.
- Log dossier actions through `logActionsDossier`. Synchronization uses `withDeferredActionNotifications` around the complete operation so initial-import baseline marking happens before notification eligibility is evaluated.
- Change outbox delivery state through `updateNotifications` so history and metrics commit with the transition. Delivery still rechecks current access and preferences before claiming a send.

Direct SQL writes to domain tables no longer recalculate assignments, clean follows or queue emails. Maintenance scripts must use these services. Migrations already on main retain their historical SQL so an older database can still upgrade in order.

## Access for dossiers in the same project

A project links dossiers for navigation. Automatic rules, manual group overrides and direct
grants apply separately to each dossier for both reading and instruction. A user’s strongest
grant on that dossier wins. Active group members retain the usual restricted cross-service
view. The project selector only lists dossiers the user can read.

Migration `20261214110000_per-dossier-access.ts` preserves every stored individual grant and
manual group inclusion or exclusion, including copies created by earlier project-wide saves.
The previous router stored each project's effective groups on each of its dossiers.
For multi-dossier projects the migration compares those assignments with the local rules.
If an active group would lose access, the migration creates an ordinary manual inclusion
at the previous level. This also preserves instruction when local rules only grant reading.
Groups already covered by local rules at the same level stay automatic. Existing explicit
exclusions and manual read-only decisions take precedence over a conflicting inherited grant.
It creates no inclusions for inactive groups and makes no changes to individual grants.

Admins can edit each inclusion independently. Returning a group to automatic routing
applies that dossier's rules immediately. New dossiers inherit no assignments.
The migration silently recalculates access, keeps eligible follows and queued emails,
cancels ineligible emails and refreshes authorization snapshots. It sends no arrival
emails. The `dossier_access_separated` administration event records the number of dossiers
processed in `dossierCount` and the number of new inclusions in `preservedGroupCount`.

## Deployment

The instructeur app runs migrations on startup. An old writer could reintroduce shared
access after the one-time recalculation, even if it runs only briefly.

1. Prepare both apps, the worker and any import jobs from the same revision.
2. Pause incoming writes, scheduled synchronization, imports and email dispatch. Drain in-flight operations and stop old writers before starting the new instructeur app.
3. Back up the database. Verify that each linked dossier has the project's full set of group assignments at the same levels. Check for conflicts with explicit overrides and record the expected number of inclusions. Investigate discrepancies before migrating.
4. Run the migration with old writers stopped, then start the remaining services from the same revision. Compare the event counts, group access levels, unassigned dossiers and notification queue with the pre-migration snapshot before resuming scheduled work. For imported projects, see [Onagre replay](../scripts/onagre/RUNBOOK.md#replaying-projects-imported-with-shared-access).

If a test database already ran an earlier version of this branch migration, use a fresh
pre-migration snapshot to test the upgrade. Knex skips a migration already recorded under
the same filename, and recalculation alone cannot recover discarded assignments.

Rollback requires restoring the pre-migration backup with the matching application version.
Coordinate recovery before allowing new writes, since restoring a backup discards later writes.

## Verification

The per-dossier migration tests start with a database on the previous revision. They check
that inherited access becomes editable, explicit grants survive, existing overrides take
precedence and eligible follows and emails survive recalculation. They also cover cancellation
of private activity emails after access loss. HTTP tests check that project navigation hides
inaccessible dossiers.

The routing and notification suites cover transaction rollback, access parity, revocation
while requests wait, rule precedence, silent recalculation, synchronization, retry history
and timezone boundaries. Browser tests exercise the same services through both apps.
