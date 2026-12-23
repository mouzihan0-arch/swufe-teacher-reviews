import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {getPlatformProxy} from 'wrangler'
import {countVisit,visitReport} from '../visits.js'
import {handle} from '../api.js'
import worker from '../worker.js'

const sql=readFileSync('migrations/0006_daily_visits.sql','utf8')+readFileSync('migrations/0007_visit_estimates.sql','utf8')
const now=Date.parse('2028-03-01T00:00:00+08:00')
const day=86400000

test('按北京时间跨日，补零且只返回近 30 天，累计值包含更早记录',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec(sql)
  const run=(...stmts)=>stmts.map(([q,...params])=>db.prepare(q).all(...params))
  const empty=await visitReport(run,now)
  assert.deepEqual(empty,{total:0,since:null,estimated:0,days:[{day:'2028-03-01',views:0,estimated:0}]})
  await countVisit(run,now-1)
  await countVisit(run,now)
  await countVisit(run,now+500)
  const report=await visitReport(run,now+1000)
  assert.deepEqual(report.days.map(row=>[row.day,row.views,row.estimated]),[['2028-03-01',2,0],['2028-02-29',1,0]])
  await countVisit(run,now-29*day)
  await countVisit(run,now-30*day)
  db.exec(sql)
  const result=await visitReport(run,now+1000)
  assert.equal(result.total,5)
  assert.equal(result.since,'2028-01-31')
  assert.equal(result.days.length,30)
  assert.equal(result.days[2].views,0)
  assert.equal(result.days[29].views,1)
  assert.equal(result.days.reduce((n,d)=>n+d.views,0),4)
})

test('D1 并发计数，忽略后台、普通接口及单个教师的局部刷新',async t=>{
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  for(const migration of ['0001_schema','0005_announcement','0006_daily_visits','0007_visit_estimates']){
    const source=readFileSync('migrations/'+migration+'.sql','utf8')
    await db.batch(source.split(';').filter(s=>s.trim()).map(s=>db.prepare(s)))
  }
  const writes=[]
  const get=(path,mark=true)=>worker.fetch(new Request('https://example.test/'+path,{
    headers:mark?{'X-Site-Visit':'1'}:{}
  }),env,{waitUntil:p=>writes.push(p)})
  assert.equal((await get('api/admin/visits')).status,403)
  assert.equal((await get('admin')).status,200)
  assert.equal((await get('api/catalog?teacher=1')).status,200)
  assert.equal((await get('api/catalog',false)).status,200)
  assert.equal((await get('api/catalog?teacher=oops')).status,400)
  assert.equal(writes.length,0)
  const responses=await Promise.all(Array.from({length:8},()=>get('api/catalog')))
  for(const res of responses){
    assert.equal(res.status,200)
    assert.equal(res.headers.get('set-cookie'),null)
    assert.deepEqual(Object.keys(await res.json()).sort(),['announcement','mode','stats'])
  }
  assert.equal(writes.length,8)
  await Promise.all(writes)
  assert.equal(await db.prepare('SELECT sum(views) n FROM daily_visits').first('n'),8)
})

test('D1 历史估算重复导入不累加，同一天保留实测访问',async t=>{
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  await db.batch(sql.split(';').filter(s=>s.trim()).map(s=>db.prepare(s)))
  const run=(...queries)=>db.batch(queries.map(([sql,...args])=>db.prepare(sql).bind(...args))).then(out=>out.map(r=>r.results))
  await countVisit(run,now)
  const seed=['INSERT INTO visit_estimates(day,views) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET views=excluded.views','2028-03-01',12]
  await run(seed,seed,[seed[0],'2028-02-28',5])
  await countVisit(run,now)
  const report=await visitReport(run,now)
  assert.equal(report.estimated,17)
  assert.equal(report.total,19)
  assert.deepEqual(report.days.slice(0,3),[
    {day:'2028-03-01',views:14,estimated:12},{day:'2028-02-29',views:0,estimated:0},{day:'2028-02-28',views:5,estimated:5}
  ])
})

test('统计写入失败时名录仍能加载',async t=>{
  const log=t.mock.method(console,'error',()=>{})
  const response=await handle(new Request('https://example.test/api/catalog',{headers:{'X-Site-Visit':'1'}}),([sql])=>{
    if(sql.startsWith('INSERT')) throw Error('统计不可用')
    return [[],[]]
  })
  assert.equal(response.status,200)
  assert.equal(log.mock.callCount(),1)
})
