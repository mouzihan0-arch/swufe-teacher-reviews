CREATE TABLE IF NOT EXISTS announcement (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 1000),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO announcement(id,body) VALUES(1,'请理性文明评价，勿使用侮辱性言辞。请勿提及同学姓名、学号等无关信息。');
