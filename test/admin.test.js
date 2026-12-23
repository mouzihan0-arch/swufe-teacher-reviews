import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPair,SignJWT} from 'jose'
import {adminApi} from '../admin.js'
import {handle} from '../api.js'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'

test('管理员登录验证、多账号、举报、隐藏、恢复和删除',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  for(const name of ['0001_schema','0002_review_sequence','0003_review_edits','0004_feedback','0005_announcement']) db.exec(readFileSync('migrations/'+name+'.sql','utf8'))
  db.exec(`INSERT INTO teachers(id,name,college) VALUES(1,'甲','乙');
    INSERT INTO reviews(id,teacher,course,score,body,created,author) VALUES(1,1,'课程',8,'好',100,'private'),(2,1,'仅评分',9,'',200,'private2');
    INSERT INTO flags VALUES (1,'a','其他'),(1,'b','其他');
    INSERT INTO votes VALUES(1,'a',1)`)
  const run=(...stmts)=>stmts.map(([sql,...args])=>db.prepare(sql).all(...args))
  const config={GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',ADMIN_EMAILS:'one@gmail.com, TWO@gmail.com'}
  const {privateKey,publicKey}=await generateKeyPair('RS256')
  const issue=(changes={})=>new SignJWT({email:'two@gmail.com',email_verified:true,
    sub:'123',iss:'https://accounts.google.com',aud:config.GOOGLE_CLIENT_ID,
    exp:Math.floor(Date.now()/1000)+600,...changes}).setIssuedAt().setProtectedHeader({alg:'RS256'}).sign(privateKey)
  const token=await issue()
  const req=(credential=token,action,filter='',origin='https://example.test')=>new Request(
    'https://example.test/api/admin/reviews?filter='+filter,{method:action?'POST':'GET',
    headers:{authorization:'Bearer '+credential,origin,'content-type':'application/json'},
    body:action?JSON.stringify({action,review:1}):undefined})
  const dispatch=r=>adminApi(r,run,config,publicKey)
  assert.equal((await handle(req('invalid'),run,{admin:config})).status,403)
  for(const changes of [{email:'other@gmail.com'},{email_verified:false},{exp:1},{aud:'other'},{iss:'other'},{azp:'other'}]){
    await assert.rejects(dispatch(req(await issue(changes),'delete')),{status:403})
  }
  await assert.rejects(dispatch(req(token,'delete','','https://other.test')),{status:403})
  const {reviews}=await dispatch(req(await issue({email:'one@gmail.com'})))
  assert.equal(reviews.length,2)
  assert.equal('author' in reviews[0],false)
  const reported=()=>dispatch(req(token,null,'flags'))
  assert.equal((await reported()).reviews[0].reports,'其他 × 2')
  await dispatch(req(token,'hide'))
  assert.equal((await dispatch(req(token,null,'hidden'))).reviews.length,1)
  await dispatch(req(token,'show'))
  await dispatch(req(token,'dismiss'))
  assert.equal((await reported()).reviews.length,0)
  await dispatch(req(token,'delete'))
  assert.equal((await dispatch(req())).reviews.length,1)
  assert.equal(db.prepare('SELECT count(*) n FROM votes').get().n,0)
  const inbox=(jwt=token,query='',method='GET')=>dispatch(new Request('https://example.test/api/admin/feedback'+query,{
    method,headers:{authorization:'Bearer '+jwt}}))
  const post=new Request('https://example.test/api/feedback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({body:'  请补充教师资料  '})})
  const foreign=new Request(post.clone(),{headers:{origin:'https://other.test','content-type':'application/json'}})
  assert.equal((await handle(foreign,run)).status,403)
  const saved=await handle(post,run,{now:Date.parse('2026-12-01T17:00:00Z')})
  assert.deepEqual(await saved.json(),{ok:true})
  const first=await inbox()
  assert.deepEqual({...first.feedback[0]},{id:1,body:'请补充教师资料',date:'2026-12-02'})
  assert.equal(first.more,false)
  await assert.rejects(inbox('invalid'),{status:403})
  await assert.rejects(inbox(await issue({email:'other@gmail.com'})),{status:403})
  await assert.rejects(inbox(token,'','POST'),{status:405})
  for(let i=0;i<30;i++) db.prepare('INSERT INTO feedback(body,created) VALUES(?,0)').run('意见'+i)
  const page=await inbox()
  assert.equal(page.feedback.length,30)
  assert.equal(page.more,true)
  assert.deepEqual(await inbox(token,'?before='+page.feedback.at(-1).id),first)
  config.ADMIN_EMAILS='one@gmail.com'
  await assert.rejects(inbox(),{status:403})
  await assert.rejects(dispatch(req(token)),{status:403})
})

test('公告管理需要验证管理员，支持修改、撤下、重新发布和冲突保护',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const migration=readFileSync('migrations/0005_announcement.sql','utf8')
  db.exec(migration)
  const run=(...stmts)=>stmts.map(([sql,...args])=>db.prepare(sql).all(...args))
  const config={GOOGLE_CLIENT_ID:'test.apps.googleusercontent.com',ADMIN_EMAILS:'one@gmail.com',ADDITIONAL_ADMIN_EMAILS:' Two@gmail.com '}
  const {privateKey,publicKey}=await generateKeyPair('RS256')
  const token=email=>new SignJWT({email,email_verified:true,sub:'123',iss:'https://accounts.google.com',
    aud:config.GOOGLE_CLIENT_ID}).setIssuedAt().setExpirationTime('10m').setProtectedHeader({alg:'RS256'}).sign(privateKey)
  const owner=await token('one@gmail.com'),added=await token('two@gmail.com')
  const call=(auth,input,origin='https://example.test')=>adminApi(new Request('https://example.test/api/admin/announcement',{
    method:input?'POST':'GET',headers:{origin,authorization:'Bearer '+auth,'content-type':'application/json'},
    body:input?JSON.stringify(input):undefined}),run,config,publicKey)
  db.exec(readFileSync('migrations/0006_daily_visits.sql','utf8'))
  db.exec(readFileSync('migrations/0007_visit_estimates.sql','utf8'))
  const visits=(auth,method='GET')=>adminApi(new Request('https://example.test/api/admin/visits',{
    method,headers:{authorization:'Bearer '+auth}}),run,config,publicKey)
  assert.equal((await visits(owner)).total,0)
  assert.equal((await visits(added)).total,0)
  await assert.rejects(visits(added,'POST'),{status:405})
  await assert.rejects(visits(await token('other@gmail.com')),{status:403})
  const update={action:'publish',body:'  第一行\n第二行  ',revision:0}
  assert.match((await call(owner)).body,/文明评价/)
  await assert.rejects(call(await token('other@gmail.com'),update),{status:403})
  await assert.rejects(call(added,update,'https://other.test'),{status:403})
  for(const body of ['',null,42,'\u200b','\0x','字'.repeat(1001)])
    await assert.rejects(call(owner,{...update,body}),{status:400})
  await assert.rejects(call(added,{...update,action:'other'}),{status:400})
  const saved=await call(added,update)
  assert.equal(saved.body,'第一行\n第二行')
  assert.equal(saved.revision,1)
  await assert.rejects(call(owner,update),{status:409})
  await call(owner,{action:'withdraw',revision:1})
  db.exec(migration)
  assert.equal((await call(added)).body,'')
  await call(added,{...update,revision:2})
  delete config.ADDITIONAL_ADMIN_EMAILS
  await assert.rejects(call(added),{status:403})
  assert.equal((await call(owner)).revision,3)
})
