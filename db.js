import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { seed } from './demo.js'
import { key } from './public/identity.js'

export function database(mode = process.env.SITE_MODE || 'live', directory = 'data') {
  if (!['demo','live'].includes(mode)) throw Error('SITE_MODE 只能为 demo 或 live')
  mkdirSync(directory, {recursive:true})
  const db = new DatabaseSync(directory+'/'+mode+'.sqlite')
  db.function('normal',{deterministic:true},key)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
  `)
  db.exec(readFileSync(new URL('./migrations/0001_schema.sql',import.meta.url),'utf8'))
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS teacher_identity ON teachers(normal(college),normal(name));
  `)
  db.exec(readFileSync(new URL('./migrations/0002_review_sequence.sql',import.meta.url),'utf8'))
  // Existing and new databases share the same nullable fields.
  const columns=new Set(db.prepare('PRAGMA table_info(reviews)').all().map(c=>c.name))
  if(!columns.has('edited')) db.exec(readFileSync(new URL('./migrations/0003_review_edits.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('./migrations/0004_feedback.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('./migrations/0005_announcement.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('./migrations/0006_daily_visits.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('./migrations/0007_visit_estimates.sql',import.meta.url),'utf8'))
  if(!db.prepare('PRAGMA table_info(teachers)').all().some(c=>c.name==='alias')){
    db.exec(readFileSync(new URL('./migrations/0008_teacher_requests.sql',import.meta.url),'utf8'))
  }
  db.exec(readFileSync(new URL('./migrations/0009_catalog_cache.sql',import.meta.url),'utf8'))
  const details={
    grade:'REAL CHECK(grade BETWEEN 0 AND 100)',
    attendance:"TEXT CHECK(attendance IN ('是','否'))",
    exam:"TEXT CHECK(exam IN ('闭卷','开卷','无'))"
  }
  for(const [name,type] of Object.entries(details)){
    if(!columns.has(name)) db.exec(`ALTER TABLE reviews ADD COLUMN ${name} ${type}`)
  }
  if (mode==='live') {
    const rows=JSON.parse(readFileSync(new URL('./faculty.json',import.meta.url),'utf8'))
    const insert=db.prepare("INSERT INTO teachers(id,name,college,courses,source) VALUES(?,?,?,'',?)")
    const existing=db.prepare('SELECT id,name,college,source FROM teachers WHERE id<1000000 ORDER BY id').all()
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const {id,name,college,source} of existing) {
        const row=rows[id-1]
        if(!row || row[0]!==college || row[1]!==name || row[2]!==source)
          throw Error('教师档案编号与原名录不一致，请核对 '+id)
      }
      const ids=new Set(existing.map(t=>t.id))
      rows.forEach(([college,name,source],i)=>{
        if(!ids.has(i+1)) insert.run(i+1,name,college,source)
      })
      db.exec('COMMIT')
    } catch(e) {
      db.exec('ROLLBACK')
      db.close()
      throw e
    }
  }
  if (mode==='demo' && !db.prepare('SELECT 1 FROM teachers LIMIT 1').get()) {
    db.exec('BEGIN IMMEDIATE')
    seed(db)
    db.exec('COMMIT')
  }
  return db
}
