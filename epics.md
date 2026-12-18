# Epics

### EP4 Meet the See The Spark standards

Agreed with Nick on 2026-12-18: before Project Magic is offered beyond a handful of friends, it meets the
standards in `seethespark/standards` (`standards.md` v0.1.1 and `features.md`) in full. The expensive retrofits
are fixes, not recorded departures: UUIDv7 keys named after their table, logical deletes and shadow logs,
settings in the database, and every word from a message catalogue. It comes after EP3's current tranche
(PM43, PM69, PM70).

The data items need care. Nick approved PM88's design (`docs/data-design.md`) on 2026-12-18. Production is
rebuilt empty rather than migrated: PM91 deletes the old migrations and writes a new baseline from `001`,
then PM89 and PM90 follow, in that order. PM92 comes before PM93 and PM99. PM96 is
built on what PM55 already records.

### EP3 Ready for launch

Agreed with Nick on 2026-12-16: make Project Magic more polished before planning a launch and asking
other teams to try it. It covers a new person's first hour, the visible faults, and the clarity of the
everyday pages. It comes before new features such as PM69 and PM70. Nick has more to add.

### EP1 Project management

### EP1 Project management

### EP2 Observability

From the observability audit of 2026-10-24. Today a failure that isn't a sync error reaches only
Vercel's function logs: about 30 `console.error` calls (inference, the Slack digest, billing,
delivery, setting up a repository, PR comments, pending saves, Ask) leave no record a person can
see, there is no `handleError` hook or error page, and the daily cron's result exists only in its
HTTP response. The admin overview counts tenants and nothing else. These items make Project Magic
show its own health in the app, so a support engineer learns of a problem from a screen or a
message, with the evidence beside it, before a user reports it. Admin views keep the platform rule
(specs/tenants.md): tenants' metadata, never their content.
