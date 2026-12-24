import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {generateKeyPair,SignJWT} from 'jose'
import {getPlatformProxy} from 'wrangler'
import worker from '../worker.js'
import {adminApi} from '../admin.js'
import {createCatalog} from '../public/identity.js'

test('D1 教师补录：匿名查重、管理员审核、并发处理、可检索与评价',async t=>{
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  const sql=readdirSync('migrations').filter(s=>s.endsWith('.sql')).sort().map(s=>readFileSync('migrations/'+s,'utf8')).join('\n')
  await db.batch(sql.split(/;(?!\s*END\b)/i).map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)))
  const run=async(...stmts)=>(await db.batch(stmts.map(([sql,...args])=>db.prepare(sql).bind(...args)))).map(s=>s.results)
  const origin='https://example.test'
  const path='teacher-requests'
  const source='https://math.swufe.edu.cn/info/1000/1.htm'
  const fields={name:'张小明',college:'数学学院',source}
  const config={GOOGLE_CLIENT_ID:'test',ADMIN_EMAILS:'admin@gmail.com'}
  const {privateKey,publicKey}=await generateKeyPair('RS256')
  const token=await new SignJWT({email:config.ADMIN_EMAILS,email_verified:true,sub:'abc',iss:'accounts.google.com',aud:'test'})
    .setIssuedAt().setExpirationTime('5m').setProtectedHeader({alg:'RS256'}).sign(privateKey)
  function req(route,input,auth='',site=origin){
    return new Request(origin+'/api/'+route,{method:input?'POST':'GET',body:JSON.stringify(input),
      headers:{origin:site,'content-type':'application/json',authorization:'Bearer '+auth}})
  }
  const post=input=>worker.fetch(req(path,input),env)
  const admin=(input,site)=>adminApi(req('admin/'+path,input,token,site),run,config,publicKey)
  const catalog=async()=> (await worker.fetch(req('catalog'),env)).json()
  await run(["INSERT INTO teachers(id,name,college) VALUES(1,'张小明','经济学院')"])
  for(const source of ['javascript:alert(1)','https://evil.com/swufe.edu.cn','https://swufe.edu.cn.evil.com/u','https://a@swufe.edu.cn/a',12]){
    assert.equal((await post({...fields,source})).status,400)
  }
  for(const data of [{name:' '},{college:''},{name:'<a>'},{college:{}}]){
    assert.equal((await post({...fields,...data})).status,400)
  }
  assert.equal((await post({...fields,college:' 经济 学院'})).status,409)
  const responses=await Promise.all([post(fields),post({...fields,name:'张 小明',source:''})])
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
  assert.equal((await catalog()).added,undefined)
  assert.equal((await worker.fetch(req(path),env)).status,404)
  for(const data of [undefined,{action:'approve',id:1}]){
    assert.equal((await worker.fetch(req('admin/'+path,data),env)).status,403)
  }
  const {teachers:[pending]}=await admin()
  assert.equal(pending.namesakes,'经济学院')
  const approve={action:'approve',id:pending.id}
  await assert.rejects(admin(approve,'https://elsewhere.test'),{status:403})
  const results=await Promise.allSettled([admin(approve),admin(approve)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
  assert.deepEqual((await admin()).teachers,[])
  const {added,stats}=await catalog()
  assert.equal(added.length,1)
  const teachers=createCatalog(added,stats)
  for(const q of ['张小明','zxm','zhangxiaoming']) assert.equal(teachers.search(q)[0].id,added[0].id)
  assert.equal((await post(fields)).status,409)
  const review={teacher:added[0].id,score:9,course:'微积分',body:'讲解清楚',proof:'b'.repeat(64)}
  assert.equal((await worker.fetch(req('reviews',review),env)).status,200)
  const other={...fields,name:'李明',source:'http://math.swufe.edu.cn/info/1000/2.htm#bio'}
  assert.equal((await post(other)).status,200)
  assert.equal((await post({...other,name:'王明',source:other.source.replace('http:','https:')})).status,409)
  const [{id}]=(await admin()).teachers
  await admin({id,action:'reject'})
  await assert.rejects(admin({id,action:'approve'}),{status:409})
  assert.equal((await catalog()).added.length,1)
  assert.equal((await post(other)).status,200)
  assert.ok((await admin()).teachers[0].id>id)
})
