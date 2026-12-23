-- Dates stay day-granular. A sequence orders same-day changes without storing clock times.
ALTER TABLE reviews ADD COLUMN edited INTEGER;
ALTER TABLE reviews ADD COLUMN revision INTEGER;
CREATE INDEX review_revision ON reviews(revision DESC);
CREATE INDEX review_latest ON reviews(hidden,coalesce(edited,created) DESC,revision DESC,id DESC);
