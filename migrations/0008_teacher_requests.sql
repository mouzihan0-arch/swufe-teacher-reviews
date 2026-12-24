-- The static directory owns IDs below 1000000. Approved IDs never get reused.
ALTER TABLE teachers ADD COLUMN alias TEXT;
CREATE UNIQUE INDEX teachers_normalized ON teachers(lower(replace(name,' ','')),lower(replace(college,' ','')));
CREATE TABLE teacher_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  college TEXT NOT NULL,
  source TEXT UNIQUE,
  created INTEGER NOT NULL
);
CREATE UNIQUE INDEX requests_normalized ON teacher_requests(lower(replace(name,' ','')),lower(replace(college,' ','')));
