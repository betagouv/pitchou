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
It silently recomputes group assignments for multi-dossier projects, preserves follows where
reading remains possible, cancels ineligible emails and invalidates browser authorization
snapshots. It creates no arrival emails. A dossier can lose its only instructor group if it
previously depended on another dossier’s rules or overrides.

## Deployment

The instructeur app runs migrations on startup. An old writer could reintroduce shared
access after the one-time recalculation, even if it runs only briefly.

1. Prepare both apps, the worker and any import jobs from the same revision.
2. Pause incoming writes, scheduled synchronization, imports and email dispatch. Drain in-flight operations and stop old writers before starting the new instructeur app.
3. Back up the database, then run the migration with old writers stopped.
4. Start the remaining services from the same revision. Check the admin list of unassigned dossiers, confirm access on a project with different rules and check the notification queue before resuming scheduled work. For imported projects, see [Onagre replay](../scripts/onagre/RUNBOOK.md#replaying-projects-imported-with-shared-access).

Rollback requires restoring the pre-migration backup with the matching application version.
Coordinate recovery before allowing new writes, since restoring a backup discards later writes.

## Verification

The per-dossier migration tests start with a database on the previous revision. They check
that explicit grants survive, automatic access can drop from instruction to read-only,
private activity emails are cancelled and follows remain only where reading is still
allowed. HTTP tests check that project navigation hides inaccessible dossiers.

The routing and notification suites cover transaction rollback, access parity, revocation
while requests wait, rule precedence, silent recalculation, synchronization, retry history
and timezone boundaries. Browser tests exercise the same services through both apps.
