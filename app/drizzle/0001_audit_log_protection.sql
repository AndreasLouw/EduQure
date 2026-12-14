-- Audit log protection (POPIA s19). See src/lib/server/audit.ts.
-- 1. History can never be edited.
CREATE TRIGGER `audit_log_no_update`
BEFORE UPDATE ON `audit_log`
BEGIN
	SELECT RAISE(ABORT, 'audit_log is append-only');
END;
--> statement-breakpoint
-- 2. Rows may only be deleted once past the 3-year retention period
--    (purged by the scheduled retention job). `at` is UTC ISO-8601 with a
--    'T' separator, so compare against the same format.
CREATE TRIGGER `audit_log_no_early_delete`
BEFORE DELETE ON `audit_log`
WHEN old.`at` > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 years')
BEGIN
	SELECT RAISE(ABORT, 'audit_log retention period not reached');
END;
