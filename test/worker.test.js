import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {getPlatformProxy} from 'wrangler'
import worker from '../worker.js'
import {createCatalog,receiptFor,reviewHint,key} from '../public/identity.js'

test('只有正式域名的后台入口跳转到已授权的登录地址',async()=>{
  const admin='https://swufe-teacher-reviews.swufe-teacher-reviews.workers.dev/admin'
  for(const path of ['/admin','/admin/?next=ignored']){
    const res=await worker.fetch(new Request('https://swufecjp.online'+path),{})
    assert.equal(res.status,302)
    assert.equal(res.headers.get('location'),admin)
  }
  assert.equal((await worker.fetch(new Request(admin),{})).status,200)
  assert.equal((await worker.fetch(new Request('https://swufecjp.online/api/admin/announcement'),{})).status,403)
})

test('隔离 D1：同名档案、并发提交、举报、隐藏、限流和隐私',async t=>{
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  const sql=['0001_schema','0002_review_sequence','0003_review_edits','0004_feedback','0005_announcement','0006_daily_visits','0007_visit_estimates','0008_teacher_requests','0009_catalog_cache'].map(name=>readFileSync('migrations/'+name+'.sql','utf8')).join('\n')
  await db.batch(sql.split(/;(?!\s*END\b)/i).map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)))
  await db.prepare("INSERT INTO teachers(id,name,college) VALUES (1,'测试甲','学院一'),(2,'测试甲','学院二')").run()
  const send=(path,fields,bindings=env)=>worker.fetch(new Request('https://example.test/api/'+path,fields?{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({proof:'a'.repeat(64),...fields})
  }:{}),bindings)
  const get=async path=>(await send(path)).json()
  for(const body of ['',' \n\u200B',12,{},'字'.repeat(1001),'\x00x']) assert.equal((await send('feedback',{body})).status,400)
  const privateText='仅管理员查看的意见'
  const feedback=await send('feedback',{body:privateText,proof:null})
  assert.deepEqual(await feedback.json(),{ok:true})
  assert.equal((await send('feedback')).status,404)
  assert.equal((await send('admin/feedback')).status,403)
  assert.equal((await send('feedback',{body:privateText},{...env,WRITES:{limit:async()=>({success:false})}})).status,429)
  assert.equal(await db.prepare('SELECT count(*) n FROM feedback').first('n'),1)
  for(const path of ['catalog','reviews','reviews?teacher=2']){
    assert.ok(!JSON.stringify(await get(path)).includes(privateText))
  }
  const firstCatalog=await get('catalog')
  assert.match(firstCatalog.announcement,/文明评价/)
  assert.equal((await get('catalog?teacher=2')).announcement,undefined)
  assert.equal((await send('admin/announcement')).status,403)
  assert.equal((await send('admin/announcement',{action:'withdraw',revision:0})).status,403)
  await db.prepare("UPDATE announcement SET body='',revision=1 WHERE id=1").run()
  assert.equal((await get('catalog')).announcement,undefined)
  const sample={teacher:2,course:'课程 A',score:9,body:'测试体验',attendance:'是',exam:'开卷',grade:0}
  assert.equal((await send('reviews',{...sample,teacher:3})).status,404)
  assert.equal((await send('reviews',{...sample,body:'请联系 test@example.org'})).status,400)
  for(const course of ['一二三四五六七','abcdefg','中级财务会计学','　','\u200b','|']){
    const response=await send('reviews',{...sample,course})
    assert.equal(response.status,400)
    if(course.length===7) assert.match((await response.json()).error,/6 个字/)
  }
  const results=await Promise.all([send('reviews',sample),send('reviews',{...sample,course:'课程Ａ'})])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const {stats}=await get('catalog')
  const catalog=createCatalog([{id:1,name:'测试甲',college:'学院一'},{id:2,name:'测试甲',college:'学院二'}],stats)
  const a=catalog.find(1),b=catalog.find(2)
  assert.deepEqual((await get('catalog?teacher=1')).stats,[])
  assert.deepEqual((await get('catalog?teacher=2')).stats,stats)
  for(const id of ['0','-1','1.5','abc','']) assert.equal((await send('catalog?teacher='+id)).status,400)
  assert.deepEqual([a.total,b.total,b.score,b.comments],[0,1,9,1])
  assert.deepEqual([a.rollCallPct,a.closedBookPct,b.rollCallPct,b.closedBookPct],[null,null,100,0])
  assert.equal((await get('reviews?teacher=1')).reviews.length,0)
  const {reviews:[item],courseStats}=await get('reviews?teacher=2&sort=popular')
  assert.deepEqual(courseStats,[{course:item.course,meanGrade:0,gradeCount:1,comments:1}])
  assert.ok(!('grade' in item) && !('score' in item))
  assert.equal(item.teacher,2)
  for(const k of ['proof','author','created','voter','ip']) assert(!(k in item))
  const review=item.id
  // An older browser has a course proof but no local record of the review ID.
  const originalReceipt=await receiptFor('/api/reviews',[2,key(sample.course)],'a'.repeat(64))
  assert.equal(item.hint,await reviewHint(review,originalReceipt))
  assert.notEqual(item.hint,originalReceipt)
  const guest=await receiptFor('/api/reviews',[2,key(sample.course)],'b'.repeat(64))
  assert.notEqual(item.hint,await reviewHint(review,guest))
  assert.equal((await send('delete',{...sample,review,proof:item.hint})).status,404)
  for(const [value,likes,dislikes] of [[1,1,0],[-1,0,1],[0,0,0]]){
    const response=await send('vote',{review,value})
    assert.deepEqual(await response.json(),{likes,dislikes})
  }
  assert.equal((await send('vote',{review,value:1})).status,200)
  for(let i=0;i<2;i++) assert.equal((await send('report',{review,reason:'其他'})).status,200)
  assert.equal(await db.prepare('SELECT count(*) AS n FROM flags').first('n'),1)
  const mine={teacher:2,course:item.course,review}
  const original=await getOwn()
  async function getOwn(){return (await send('mine',mine)).json()}
  assert.equal(original.grade,0)
  assert.equal(original.score,9)
  const edits={...mine,body:'补充后的体验',score:6,grade:91.5,exam:'无',attendance:'否',revision:original.revision}
  for(const other of [{teacher:1},{course:'别的课'},{review:review+1},{proof:'b'.repeat(64)},{proof:item.hint}]){
    assert.equal((await send('mine',{...mine,...other})).status,404)
    assert.equal((await send('edit',{...edits,...other})).status,404)
  }
  for(const invalid of [{body:'　'},{body:'\u200b'},{score:11},{grade:101},{exam:'其他'},{attendance:'其他'}]){
    assert.equal((await send('edit',{...edits,...invalid})).status,400)
  }
  const versions=await Promise.all([send('edit',edits),send('edit',edits)])
  assert.deepEqual(versions.map(r=>r.status).sort(),[200,409])
  const updated=await getOwn()
  assert.equal(updated.score,6)
  assert.equal(updated.grade,91.5)
  assert.equal((await send('edit',{...edits,revision:updated.revision})).status,400)
  const result=await get('reviews?teacher=2')
  assert.deepEqual(result.courseStats,[{course:item.course,meanGrade:91.5,gradeCount:1,comments:1}])
  const [edited]=result.reviews
  assert.equal(edited.id,review)
  assert.equal(edited.body,edits.body)
  assert.equal(edited.likes,1)
  assert.equal(edited.hint,item.hint)
  assert.ok(!('revision' in edited || 'score' in edited || 'grade' in edited))
  const statsAfterEdit=(await get('catalog')).stats[0]
  assert.deepEqual([statsAfterEdit.score,statsAfterEdit.rollCallPct,statsAfterEdit.closedBookPct],[6,0,0])
  await db.prepare('UPDATE reviews SET hidden=1 WHERE id=?').bind(review).run()
  assert.deepEqual((await get('catalog')).stats,[])
  assert.deepEqual((await get('reviews')).reviews,[])
  assert.equal((await send('vote',{review,value:1})).status,404)
  assert.equal((await send('mine',{...sample,review})).status,404)
  assert.equal((await send('edit',{...sample,review,revision:1})).status,404)
  const limited={...env,WRITES:{limit:async()=>({success:false})}}
  assert.equal((await send('reviews',sample,limited)).status,429)
  const remove={review,teacher:2,course:sample.course}
  assert.equal((await send('delete',{...remove,proof:'b'.repeat(64)})).status,404)
  assert.equal((await send('delete',{...remove,teacher:1})).status,404)
  assert.equal((await send('delete',{...remove,course:'其他'})).status,404)
  assert.equal((await send('admin/reviews',{review,action:'delete'})).status,403)
  for(const table of ['votes','flags','reviews']) assert.equal(await db.prepare('SELECT count(*) n FROM '+table).first('n'),1)
  assert.equal((await send('delete',remove)).status,200)
  assert.equal((await send('delete',remove)).status,404)
  for(const table of ['votes','flags','reviews']) assert.equal(await db.prepare('SELECT count(*) n FROM '+table).first('n'),0)
  const six={...sample,course:'中级财务会计'}
  const next=await (await send('reviews',six)).json()
  assert.ok(next.id)
  assert.equal((await get('reviews?teacher=2&course='+encodeURIComponent(six.course))).reviews[0].course,six.course)
  assert.ok(next.id>review)
  assert.notEqual((await get('reviews')).reviews[0].hint,item.hint)
  assert.equal((await send('delete',remove)).status,404)
  assert.equal((await get('catalog')).stats[0].total,1)
  assert.equal((await send('delete',{...remove,course:six.course,review:next.id})).status,200)
  assert.deepEqual((await get('catalog')).stats,[])
})

test('升级前的纯评分可用原凭据找回、编辑及删除',async t=>{
  const {env,dispose}=await getPlatformProxy({persist:false})
  t.after(()=>dispose())
  const db=env.DB
  async function apply(migration){
    const sql=readFileSync('migrations/'+migration+'.sql','utf8')
    await db.batch(sql.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)))
  }
  await apply('0001_schema')
  await apply('0002_review_sequence')
  await db.prepare("INSERT INTO teachers(id,name,college) VALUES(1,'甲','乙')").run()
  const data={teacher:1,course:'课程 A',proof:'a'.repeat(64)}
  const post=(path,fields={})=>worker.fetch(new Request('https://example.test/api/'+path,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,...fields})
  }),env)
  assert.equal((await post('reviews',{score:8})).status,400)
  const author=await receiptFor('/api/reviews',[1,key(data.course)],data.proof)
  const id=1
  await db.prepare("INSERT INTO reviews(id,teacher,course,score,body,created,author) VALUES(1,1,?,8,'',?,?)")
    .bind(data.course,Date.now(),author).run()
  await apply('0003_review_edits')
  const mine=async fields=>(await (await post('mine',fields)).json()).reviews
  const rows=await mine({course:'课程Ａ'})
  assert.equal(rows.length,1)
  assert.equal(rows[0].id,id)
  assert.deepEqual(Object.keys(rows[0]).sort(),['course','date','id'])
  for(const other of [{teacher:2},{course:'其他'},{proof:'b'.repeat(64)}]){
    assert.deepEqual(await mine(other),[])
    assert.equal((await post('delete',{...other,review:id})).status,404)
  }
  const old=await (await post('mine',{review:id})).json()
  assert.equal(old.revision,0)
  assert.equal(old.score,8)
  const edit={review:id,revision:0,body:'补充文字评价',score:9}
  assert.equal((await post('edit',{...edit,proof:'b'.repeat(64)})).status,404)
  assert.equal((await post('edit',edit)).status,200)
  assert.equal((await (await post('mine',{review:id})).json()).body,edit.body)
  assert.equal((await post('delete',{review:id})).status,200)
  assert.deepEqual(await mine(),[])
})
