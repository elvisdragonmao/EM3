-- A transient claim is distinct from a completed five-minute interval.
ALTER TABLE notify_settings ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0;
-- Sealed per account, refreshed lazily by activity checks.
ALTER TABLE notify_settings ADD COLUMN course_cache TEXT;
