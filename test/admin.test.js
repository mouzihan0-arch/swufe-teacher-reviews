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
  for(const name of ['0001_schema','0002_review_sequence','0003_review_edits','0004_feedback']) db.exec(readFileSync('migrations/'+name+'.sql','utf8'))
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
