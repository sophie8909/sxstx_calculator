ALTER TABLE upgrade_reports
  ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (review_status IN ('pending', 'accepted', 'rejected'));
