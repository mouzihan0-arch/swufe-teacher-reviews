import {readFileSync,readdirSync} from 'node:fs'
import {getPlatformProxy,unstable_splitSqlQuery as splitSQL} from 'wrangler'

export async function isolatedD1(t,files=readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort()){
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  const run=async(...queries)=>(await db.batch(queries.map(([sql,...args])=>db.prepare(sql).bind(...args)))).map(r=>r.results)
  async function apply(file){
    const sql=readFileSync('migrations/'+file,'utf8')
    await db.batch(splitSQL(sql).map(statement=>db.prepare(statement)))
  }
  for(const file of files) await apply(file)
  return {env,db,run,apply}
}
