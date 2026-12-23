import {spawnSync} from 'node:child_process'
import {database} from '../db.js'

const args=process.argv.slice(2)
const [action='list',id]=args.filter(arg=>arg!=='--remote')
const fields='r.id,t.college,t.name,r.course,r.score,r.grade,r.attendance,r.exam,r.body,r.hidden'
function statement(){
  if(action==='list') return `SELECT ${fields},COUNT(*) AS reports,GROUP_CONCAT(f.reason) AS reasons
    FROM flags f JOIN reviews r ON r.id=f.review JOIN teachers t ON t.id=r.teacher
    GROUP BY r.id ORDER BY reports DESC,r.id DESC`
  if(action==='recent') return `SELECT ${fields} FROM reviews r JOIN teachers t ON t.id=r.teacher ORDER BY r.id DESC LIMIT 30`
  if(!['hide','show','dismiss'].includes(action) || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
    throw Error('用法：npm run moderate -- [list|recent|hide ID|show ID|dismiss ID] [--remote]')
  return action==='dismiss'?'DELETE FROM flags WHERE review='+id:
    'UPDATE reviews SET hidden='+Number(action==='hide')+' WHERE id='+id
}
const sql=statement()
if(args.includes('--remote')){
  const result=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','DB',
    '--config','wrangler.remote.json','--remote','--command',sql],{stdio:'inherit'})
  process.exitCode=result.status??1
}else{
  const db=database()
  try{
    if(sql.startsWith('SELECT')) console.table(db.prepare(sql).all())
    else console.log('更新记录数',db.prepare(sql).run().changes)
  }finally{db.close()}
}
