-- Keep pre-counter estimates separate from measured visits, including on the cutover day.
CREATE TABLE IF NOT EXISTS visit_estimates (
  day TEXT PRIMARY KEY,
  views INTEGER NOT NULL CHECK(views > 0)
) WITHOUT ROWID;

CREATE VIEW IF NOT EXISTS visit_totals AS
SELECT day, sum(views) AS views, sum(estimated) AS estimated
FROM (
  SELECT day, views, 0 AS estimated FROM daily_visits
  UNION ALL
  SELECT day, views, views AS estimated FROM visit_estimates
)
GROUP BY day;
