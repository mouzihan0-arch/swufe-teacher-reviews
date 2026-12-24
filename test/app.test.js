import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { database } from '../db.js'
import { makeServer } from '../server.js'
import { ratingWindow } from '../api.js'
import { directory } from '../scripts/assets.js'
import { key,createCatalog } from '../public/identity.js'

test('仅完整姓名、完整首字母和全拼匹配，不跨字段匹配',()=>{
  const teachers=createCatalog(directory(['艾爽','丁飒飒','查少刚','傅佳莎','马思远','Jason A. Jean','吕敏','艾爽'].map((name,id)=>({name,id,college:'经济学院'}))),[{id:0,courses:'["微观经济学"]'}])
  const matches=q=>teachers.search(q).map(t=>t.id)
  for(const q of ['as','ＡＳ','艾爽','AIS HUANG','aishuang']) assert.deepEqual(matches(q),[0,7])
  for(const q of ['艾','爽','a','ai','shuang','aishu','经济学院','微观经济学','Jason','aishuangas']) assert.deepEqual(matches(q),[])
  assert.deepEqual(matches('Jason A. Jean'),[5])
  assert.deepEqual(matches('lvmin'),[6])
  assert.deepEqual(matches('lümin'),[6])
  assert.equal(matches('').length,8)
})

test('教师索引保留同名老师，单独更新与清空评分时不影响其他学院',()=>{
  const directory=[
    {id:1,name:'艾爽',alias:'aishuang as',college:'甲院'},
    {id:2,name:'艾爽',alias:'aishuang as',college:'乙院'},
    {id:3,name:'A',alias:'a a',college:'乙院'}
  ]
  const catalog=createCatalog(directory,[{id:2,total:1,score:7,courses:'["统计学"]'}])
  assert.deepEqual(catalog.search('as').map(t=>t.id),[1,2])
  assert.deepEqual(catalog.search('A').map(t=>t.id),[3])
  const teacher=catalog.find('1')
  assert.equal(catalog.search('艾爽','甲院')[0],teacher)
  catalog.update(1,[{id:1,total:1,comments:1,score:9,rollCallPct:0,closedBookPct:100,courses:'["数学"]'}])
  assert.equal(catalog.search('aishuang','甲院')[0].score,9)
  assert.deepEqual(teacher.courses,['数学'])
  assert.equal(teacher.rollCallPct,0)
  catalog.update(1,[])
  assert.deepEqual([teacher.score,teacher.total,teacher.comments,teacher.courses,teacher.rollCallPct,teacher.closedBookPct],
    [null,0,0,[],null,null])
  assert.equal(catalog.find(2).score,7)
  assert.equal(directory[0].score,undefined)
})

async function catalog(url,res){
  const directory=await (await fetch(new URL('/teachers.json',url))).json()
  const {stats}=await (await (res||fetch(url+'catalog'))).json()
  return createCatalog(directory,stats).search()
}

function folder(t){
  const dir=mkdtempSync(join(tmpdir(),'swufe-test-'))
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  return dir
}

test('月底到期按北京时间，涵盖闰年和短月份',()=>{
  const start=date=>Date.parse(date+'T00:00:00+08:00')
  for(const [published,expires] of [
    ['2025-06-14','2026-12-14'],['2025-08-31','2027-02-28'],
    ['2022-08-30','2024-02-29'],['2024-02-29','2025-08-29']
  ]){
    assert.ok(start(published)>=ratingWindow(start(expires)-1).cutoff)
    assert.ok(start(published)<ratingWindow(start(expires)).cutoff)
  }
})

test('近 18 个月的评分进入均分和热门榜，到期保留评论并允许重评',async t=>{
  const db=database('live',folder(t))
  let now=Date.parse('2025-06-14T12:00:00+08:00')
  const server=makeServer(db,'live',()=>now)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/'
  const get=async path=>(await fetch(url+path)).json()
  const first=async ()=>(await catalog(url))[0]
  try{
    const teacher=(await first()).id
    const submit=(score,proof='a')=>fetch(url+'reviews',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({teacher,course:'测试课',score,proof:proof.repeat(64),body:'课堂体验'})
    })
    const initial=await (await submit(6)).json()
    const owner={teacher,course:'测试课',proof:'a'.repeat(64),review:initial.id}
    const post=(path,changes={})=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...owner,...changes})})
    now=Date.parse('2026-12-13T23:59:59+08:00')
    assert.equal((await submit(9)).status,409)
    assert.equal((await submit(10,'b')).status,200)
    const before=await first()
    assert.deepEqual([before.score,before.total],[8,2])
    now+=1000
    const after=await first()
    assert.deepEqual([after.score,after.total,after.comments],[10,1,2])
    const old=(await get('reviews')).reviews[1]
    assert.ok(!('score' in old))
    assert.equal(old.body,'课堂体验')
    const original=await (await post('mine')).json()
    const edits={revision:original.revision,score:7,body:'补充课堂体验',grade:0,attendance:'否',exam:'无'}
    const saved=await post('edit',edits)
    assert.equal(saved.status,200)
    assert.deepEqual(await saved.json(),{id:initial.id,date:'2026-12-14'})
    const latest=(await get('reviews')).reviews[0]
    assert.equal(latest.id,initial.id)
    assert.equal(latest.date,'2026-12-14')
    assert.ok(!('edited' in latest))
    assert.equal(latest.body,edits.body)
    assert.equal((await post('mine')).status,200)
    assert.equal((await first()).score,10)
    assert.equal((await first()).total,1)
    assert.equal((await submit(9)).status,200)
    assert.equal((await first()).score,9.5)
    assert.equal((await submit(8)).status,409)
  }finally{
    await new Promise(done=>server.close(done))
    db.close()
  }
})

test('官网档案唯一，来源有效，冲突没有进入评分库',()=>{
  const rows=JSON.parse(readFileSync('faculty.json'))
  const ids=new Set()
  for(const [college,name,source,evidence] of rows){
    if(source===null) assert.match(evidence,/^https:\/\/[a-z0-9]+\.swufe\.edu\.cn\/[\w/]+\.htm$/)
    else assert.match(source,/^https:\/\/[a-z0-9]+\.swufe\.edu\.cn\/info\/\d+\/\d+\.htm$/)
    assert.doesNotMatch(name,/教授|老师|讲师|联系我们|招聘|邮箱|招生/)
    ids.add(key(college)+'/'+key(name))
  }
  assert.equal(ids.size,rows.length)
  for(const [college,name] of JSON.parse(readFileSync('conflicts.json')))
    assert(!ids.has(key(college)+'/'+key(name)))
})
test('正式库重启不重复导入，姓名与学院联合去重',t=>{
  const dir=folder(t)
  const first=database('live',dir)
  const rows=first.prepare('SELECT id,name,college FROM teachers ORDER BY id').all()
  first.close()
  const db=database('live',dir)
  try {
    assert.deepEqual(db.prepare('SELECT id,name,college FROM teachers ORDER BY id').all(),rows)
    assert.equal(db.prepare('SELECT count(*) AS n FROM reviews').get().n,0)
    const add=db.prepare("INSERT INTO teachers(name,college,courses) VALUES(?,?,'')")
    add.run('Ａb 甲','示例学院')
    assert.throws(()=>add.run('aB甲','示例 学院'),/UNIQUE/)
    add.run('aB甲','另一学院')
  }finally{db.close()}
})
test('已有教师编号与名录不一致时终止导入，避免转移评价',t=>{
  const dir=folder(t)
  const db=database('live',dir)
  db.prepare('UPDATE teachers SET name=? WHERE id=1').run('示例异名')
  db.close()
  assert.throws(()=>database('live',dir),/编号与原名录不一致/)
})
test('匿名评价、课程查重、投票、举报、隐藏与持久化',async t=>{
  const dir=folder(t)
  const db=database('live',dir)
  const server=makeServer(db,'live')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/'
  try{
    const res=await fetch(url+'catalog')
    assert.equal(res.headers.get('set-cookie'),null)
    const headers={'Content-Type':'application/json'}
    const get=async path=>(await fetch(url+path,{headers})).json()
    const post=(path,data)=>fetch(url+path,{headers,method:'POST',body:JSON.stringify({proof:'1'.repeat(64),...data})})
    const teacher=(await catalog(url,res))[0].id
    assert.equal((await post('teachers',{name:'示例'})).status,404)
    const data={teacher,course:'测试 课程',score:9,body:'测试文本'}
    assert.equal((await post('reviews',{...data,score:11})).status,400)
    const {id:review}=await (await post('reviews',data)).json()
    assert.ok(review)
    assert.equal((await post('reviews',{...data,course:'测试课程'})).status,409)
    for(const body of [undefined,null,'',' \t\n　','\u200B\uFEFF','\u2800\uFE0F',42,{},'评'.repeat(1001)]){
      assert.equal((await post('reviews',{...data,course:'另外一门课',grade:89,body})).status,400)
    }
    // Legacy records contribute to the rating, but never produce blank comments.
    db.prepare("INSERT INTO reviews(teacher,course,score,body,created,grade,author) VALUES(?, '另外一门课',7,'',?,90,'legacy')").run(teacher,Date.now())
    assert.equal((await catalog(url))[0].score,8)
    assert.equal((await post('vote',{review,value:1,proof:null})).status,400)
    for(const [value,likes,dislikes] of [[1,1,0],[1,1,0],[-1,0,1],[0,0,0],[1,1,0],[0,0,0],[-1,0,1]]){
      assert.deepEqual(await (await post('vote',{review,value})).json(),{likes,dislikes})
    }
    const other={review,proof:'2'.repeat(64)}
    assert.deepEqual(await (await post('vote',{...other,value:1})).json(),{likes:1,dislikes:1})
    assert.deepEqual(await (await post('vote',{...other,value:0})).json(),{likes:0,dislikes:1})
    assert.equal((await post('report',{review,reason:'其他'})).status,200)
    const {reviews}=await get('reviews?sort=popular')
    assert.equal(reviews.length,1)
    assert.equal(reviews[0].likes,0)
    assert.equal(reviews[0].dislikes,1)
    assert.match(reviews[0].date,/^\d{4}-\d{2}-\d{2}$/)
    for(const field of ['created','author','proof','voter','flagged','mine']) assert(!(field in reviews[0]))
    const receipts=db.prepare('SELECT author AS id FROM reviews UNION ALL SELECT voter FROM votes UNION ALL SELECT voter FROM flags').all()
    assert.equal(new Set(receipts.map(r=>r.id)).size,4)
    db.prepare('UPDATE reviews SET hidden=1 WHERE id=?').run(review)
    assert.equal((await get('reviews')).reviews.length,0)
    const row=(await catalog(url))[0]
    assert.equal(row.score,7)
    assert.deepEqual(row.courses,['另外一门课'])
  }finally{
    await new Promise(done=>server.close(done))
    db.close()
  }
  const reopened=database('live',dir)
  assert.equal(reopened.prepare('SELECT count(*) AS n FROM reviews').get().n,2)
  reopened.close()
})

test('课程信息可以全留空或单独填写，绩点与综合评分分开计算',async t=>{
  const dir=folder(t)
  const db=database('live',dir)
  const server=makeServer(db,'live')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/'
  try {
    const res=await fetch(url+'catalog')
    assert.equal(res.headers.get('set-cookie'),null)
    const teacher=(await catalog(url,res))[0].id
    const submit=(course,fields)=>fetch(url+'reviews',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({teacher,course,score:8,body:'讲得清楚',proof:'3'.repeat(64),...fields})
    })
    for(const bad of [{grade:-1},{grade:101},{grade:'九十'},{grade:true},{attendance:'偶尔'},{exam:'论文'}]){
      assert.equal((await submit('无效',bad)).status,400)
    }
    const cases=[
      {grade:null,attendance:'',exam:'',body:'仅文字评价'},
      {grade:0},{grade:100},{attendance:'是'},{attendance:'否'},
      {exam:'闭卷'},{exam:'开卷'},{exam:'无'},
      {grade:92.5,attendance:'否',exam:'无'}
    ]
    for(const [i,fields] of cases.entries()){
      assert.equal((await submit('课程'+i,fields)).status,200)
    }
    const {reviews,courseStats}=await (await fetch(url+'reviews?teacher='+teacher)).json()
    assert.equal(reviews.length,cases.length)
    for(const [i,fields] of cases.entries()){
      const row=reviews.find(r=>r.course==='课程'+i)
      assert.ok(!('grade' in row) && !('score' in row))
      const stats=courseStats.find(s=>s.course===row.course)
      assert.equal(stats.meanGrade,fields.grade??null)
      assert.equal(stats.gradeCount,fields.grade==null?0:1)
      assert.equal(row.attendance,fields.attendance||null)
      assert.equal(row.exam,fields.exam||null)
    }
    const summary=(await catalog(url))[0]
    assert.equal(summary.score,8)
    assert.equal(summary.comments,cases.length)
    assert.deepEqual([summary.rollCallPct,summary.closedBookPct],[33.3,25])
    db.prepare("UPDATE reviews SET hidden=1 WHERE attendance='是' OR exam='闭卷'").run()
    const visible=(await catalog(url))[0]
    assert.deepEqual([visible.rollCallPct,visible.closedBookPct],[0,0])
    db.prepare('UPDATE reviews SET attendance=NULL WHERE teacher=?').run(teacher)
    const unanswered=(await catalog(url))[0]
    assert.deepEqual([unanswered.rollCallPct,unanswered.closedBookPct],[null,0])
  } finally {
    await new Promise(done=>server.close(done))
    db.close()
  }
})

test('课程筛选先于排序和分页，绩点汇总不随筛选变化，过滤隐藏及其他教师的记录',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'swufe-course-'))
  const db=database('live',dir)
  const server=makeServer(db,'live')
  t.after(async()=>{
    await new Promise(done=>server.close(done))
    db.close()
    rmSync(dir,{force:true,recursive:true})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/api/reviews?teacher=1'
  const course="金&融'A+"
  const filter='&course='+encodeURIComponent(course)
  const get=async query=>(await fetch(url+query)).json()
  const insert=db.prepare('INSERT INTO reviews(teacher,course,score,body,grade,hidden,created) VALUES (?,?,9,?,?,?,?)')
  const add=(name,grade=null,body='课程内容',hidden=0,teacher=1)=>insert.run(teacher,name,body,grade,hidden,Date.now())
  add(course,0)
  for(let i=0;i<10;i++) add(course)
  add(course,100,'',0)
  add(course,95,'隐藏',1)
  add(course,84,'另一位老师',0,2)
  add('其他课程',92.5)
  db.exec("INSERT INTO votes VALUES(1,'a',1)")
  const latest=await get(filter)
  assert.equal(latest.more,true)
  assert.equal(latest.reviews.length,10)
  assert.ok(latest.reviews.every(r=>r.course===course && r.body==='课程内容'))
  assert.deepEqual(latest.courseStats,[
    {course,meanGrade:50,gradeCount:2,comments:11},
    {course:'其他课程',meanGrade:92.5,gradeCount:1,comments:1}
  ])
  const end=await get(filter+'&offset=10')
  assert.equal(end.more,false)
  assert.deepEqual(end.reviews.map(r=>r.id),[1])
  assert.equal(end.courseStats,undefined)
  const popular=await get(filter+'&sort=popular')
  assert.equal(popular.reviews[0].id,1)
  assert.deepEqual((await get('')).courseStats,latest.courseStats)
  assert.deepEqual((await get('&course=不存在')).reviews,[])
  assert.equal((await fetch(url+'&course='+'a'.repeat(7))).status,400)
})
