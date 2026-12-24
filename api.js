import {fail,readBody,removeReview} from './actions.js'
import {requestTeacher} from './teacher-requests.js'
import {countVisit} from './visits.js'
import {adminApi,adminPage} from './admin.js'
import {clean,key,hasComment,courseError,receiptFor,reviewHint} from './public/identity.js'

// Legacy ratings without text still contribute to aggregates.
const hasText = "r.body<>''"
const reviewDate="date(coalesce(edited,created)/1000,'unixepoch','+8 hours')"
const nextRevision='(SELECT coalesce(max(revision),0)+1 FROM reviews)'
const chinaOffset=8*3600000
// The anniversary is the first inactive day. If it falls past the end
// of a short month, all remaining days of the source month expire together.
export function ratingWindow(now){
  const china=new Date(now+chinaOffset)
  const y=china.getUTCFullYear(), m=china.getUTCMonth(), d=china.getUTCDate()
  const monthEnd=new Date(Date.UTC(y,m+1,0)).getUTCDate()
  const sourceEnd=new Date(Date.UTC(y,m-18+1,0)).getUTCDate()
  const lastExpired=d===monthEnd ? sourceEnd : Math.min(d,sourceEnd)
  return {
    day:Date.UTC(y,m,d)-chinaOffset,
    cutoff:Date.UTC(y,m-18,lastExpired+1)-chinaOffset
  }
}

async function read(path,q,run,cutoff,mode){
  const teacher=Number(q.get('teacher'))
  if(q.has('teacher') && (!Number.isSafeInteger(teacher) || teacher<=0)) fail(400,'教师编号有误')
  if(path==='/api/catalog'){
    const filter=teacher?' AND r.teacher=?':''
    const args=teacher?[cutoff,cutoff,teacher]:[cutoff,cutoff]
    const aggregate=[`SELECT r.teacher AS id,json_group_array(DISTINCT r.course) AS courses,
      avg(r.score) FILTER (WHERE r.created>=?) AS score,
      round(100*avg(r.attendance='是'),1) AS rollCallPct,
      round(100*avg(r.exam='闭卷'),1) AS closedBookPct,
      count(*) FILTER (WHERE r.created>=?) AS total,
      count(*) FILTER (WHERE ${hasText}) AS comments
      FROM reviews r WHERE r.hidden=0${filter} GROUP BY r.teacher`,...args]
    if(teacher) return {mode,stats:(await run(aggregate))[0]}
    const [[cache],notice,added]=await run(
      ['SELECT version,CASE WHEN cutoff=? THEN payload END AS payload FROM catalog_cache WHERE id=1',cutoff],
      ['SELECT body FROM announcement WHERE id=1'],
      ['SELECT id,name,college,source,alias FROM teachers WHERE id>=1000000'])
    const stats=cache?.payload ? JSON.parse(cache.payload) : (await run(aggregate))[0]
    if(cache && !cache.payload){
      // Never let a concurrent edit, hide or delete be overwritten by an older snapshot.
      const payload=JSON.stringify(stats)
      if(new TextEncoder().encode(payload).length<1800000){
        try{
          await run(['UPDATE catalog_cache SET cutoff=?,payload=? WHERE id=1 AND version=? AND (payload IS NULL OR cutoff<?)',
            cutoff,payload,cache.version,cutoff])
        }catch{console.error('Catalog cache unavailable')}
      }
    }
    return {mode,stats,added:added?.length?added:undefined,announcement:notice?.[0]?.body||undefined}
  }
  if(path!=='/api/reviews') fail(404,'页面不存在')
  const offset=Number(q.get('offset'))
  if(!Number.isSafeInteger(offset) || offset<0) fail(400,'参数有误')
  const popular=q.get('sort')==='popular'
  const course=clean(q.get('course'))
  if(course && (!teacher || courseError(course))) fail(400,'课程参数有误')
  const conditions=['r.hidden=0',hasText], args=[]
  if(teacher){conditions.push('r.teacher=?');args.push(teacher)}
  if(course){conditions.push('r.course=?');args.push(course)}
  const queries=[[`SELECT r.id,r.teacher,r.author,r.body,
      r.course,r.attendance,r.exam,${reviewDate} AS date,
      (SELECT count(*) FROM votes v WHERE v.review=r.id AND v.value=1) AS likes,
      (SELECT count(*) FROM votes v WHERE v.review=r.id AND v.value=-1) AS dislikes
    FROM reviews r WHERE ${conditions.join(' AND ')}
    ORDER BY ${popular?'likes-dislikes DESC,':''} coalesce(r.edited,r.created) DESC,r.revision DESC,r.id DESC LIMIT 11 OFFSET ?`,
    ...args,offset]]
  // Keep course summaries independent of the selected course, sort order and page size.
  if(teacher && !offset) queries.push([`SELECT r.course,avg(r.grade) AS meanGrade,count(r.grade) AS gradeCount,
      count(*) FILTER (WHERE ${hasText}) AS comments
    FROM reviews r WHERE r.teacher=? AND r.hidden=0
    GROUP BY r.course ORDER BY comments DESC,r.course`,teacher])
  const [rows,courseStats]=await run(...queries)
  const reviews=await Promise.all(rows.slice(0,10).map(async({author,...review})=>{
    if(author) review.hint=await reviewHint(review.id,author)
    return review
  }))
  return {reviews,more:rows.length>10,courseStats}
}

async function write(request,path,run,window,limiter){
  if(!['/api/teacher-requests','/api/feedback','/api/reviews','/api/vote','/api/report','/api/edit','/api/delete','/api/mine'].includes(path)) fail(404,'页面不存在')
  const origin=request.headers.get('origin')
  if(origin && origin!==new URL(request.url).origin) fail(403,'请求来源有误')
  const input=await readBody(request)
  if(path==='/api/teacher-requests'){
    if(limiter && !(await limiter.limit({key:path})).success) fail(429,'申请频繁，请稍后重试')
    return requestTeacher(run,input,window.day)
  }
  if(path==='/api/feedback'){
    const {body}=input
    if(!hasComment(body)) fail(400,'请填写意见内容')
    if(body.length>1000) fail(400,'意见内容最多 1000 字')
    if(/\p{Cc}/u.test(body.replace(/[\r\n\t]/g,''))) fail(400,'意见包含无效字符')
    if(limiter && !(await limiter.limit({key:path})).success) fail(429,'提交频繁，请稍后重试')
    await run(['INSERT INTO feedback(body,created) VALUES(?,?)',body.trim(),window.day])
    return {ok:true}
  }
  const {teacher,score,body='',review,value,reason,proof}=input
  if(typeof proof!=='string'||!/^[0-9a-f]{64}$/.test(proof)) fail(400,'匿名凭据无效，请刷新页面重试')
  const course=clean(input.course)
  const editing=path==='/api/edit'
  const target=path==='/api/reviews'||path==='/api/mine'?teacher:review
  if(!Number.isSafeInteger(target)||target<=0) fail(400,'编号有误')
  if(limiter && !(await limiter.limit({key:path+'/'+target})).success) fail(429,'当前操作频繁，请稍后重试')
  const action=editing||path==='/api/delete'||path==='/api/mine'?'/api/reviews':path
  if(action==='/api/reviews' && path!=='/api/delete'){
    const error=courseError(course)
    if(error) fail(400,error)
  }
  const scope=action==='/api/reviews'?[teacher,key(course)]:[review]
  const receipt=await receiptFor(action,scope,proof)
  let original
  if(editing || (path==='/api/mine' && review!==undefined)){
    if(![teacher,review].every(n=>Number.isSafeInteger(n)&&n>0)) fail(400,'编号有误')
    const [rows]=await run([`SELECT id,teacher,course,score,body,grade,attendance,exam,coalesce(revision,0) AS revision
      FROM reviews WHERE id=? AND teacher=? AND course=? AND author=? AND hidden=0`,review,teacher,course,receipt])
    original=rows[0]
    if(!original) fail(404,'评价不存在、已隐藏或编辑凭据不匹配')
    if(!editing) return original
    if(original.revision!==input.revision) fail(409,'评价已更新，请重新打开编辑')
  }
  if(path==='/api/mine'){
    const [reviews]=await run([`SELECT id,course,${reviewDate} AS date
      FROM reviews WHERE teacher=? AND author=? ORDER BY id DESC`,teacher,receipt])
    return {reviews}
  }
  if(path==='/api/delete') return removeReview(run,review,receipt)
  if(path==='/api/reviews' || editing){
    if(!Number.isInteger(score)||score<1||score>10) fail(400,'请选择 1 到 10 分')
    if(!hasComment(body)) fail(400,'请填写课程评价')
    if(body.length>1000) fail(400,'文字评价最多 1000 字')
    const optional=value=>value==null || value==='' ? null : value
    const grade=optional(input.grade), attendance=optional(input.attendance), exam=optional(input.exam)
    if(grade!==null && (!Number.isFinite(grade)||grade<0||grade>100)) fail(400,'课程绩点请填写 0 到 100 之间的数字')
    if(attendance!==null && !['是','否'].includes(attendance)) fail(400,'是否点名只能选择是或否')
    if(exam!==null && !['闭卷','开卷','无'].includes(exam)) fail(400,'考试只能选择闭卷、开卷或无')
    if(/[\p{Cc}]/u.test(body.replace(/[\n\r\t]/g,''))) fail(400,'评价包含无效字符')
    if(/(?:1[3-9]\d{9}|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test((course+' '+body).normalize('NFKC')))
      fail(400,'请删除手机号码或邮箱后再发布')
    if(editing){
      const changes={score,body:body.trim(),grade,attendance,exam}
      if(Object.keys(changes).every(k=>changes[k]===original[k])) fail(400,'请修改评价后再保存')
      const [updated]=await run([`UPDATE reviews SET score=?,body=?,grade=?,attendance=?,exam=?,edited=?,revision=${nextRevision}
        WHERE id=? AND teacher=? AND course=? AND author=? AND hidden=0 AND coalesce(revision,0)=?
        RETURNING id,${reviewDate} AS date`,score,body.trim(),grade,attendance,exam,window.day,
        review,teacher,course,receipt,input.revision])
      if(!updated.length) fail(409,'评价已变更，请刷新后重试')
      return updated[0]
    }
    // Both adapters execute this batch atomically. A receipt is scoped to the normalized course.
    const [teacherRows,inserted]=await run(
      ['SELECT id FROM teachers WHERE id=?',teacher],
      [`INSERT INTO reviews(id,teacher,course,score,body,created,author,grade,attendance,exam,revision)
        SELECT max((SELECT last_id FROM review_sequence),coalesce((SELECT max(id) FROM reviews),0))+1,id,?,?,?,?,?,?,?,?,${nextRevision} FROM teachers WHERE id=?
        AND NOT EXISTS(SELECT 1 FROM reviews WHERE teacher=? AND author=? AND created>=?)
        RETURNING id,${reviewDate} AS date`,course,score,body.trim(),window.day,receipt,grade,attendance,exam,teacher,teacher,receipt,window.cutoff])
    if(!teacherRows.length) fail(404,'未找到该教师')
    if(!inserted.length) fail(409,'近 18 个月内你已经评价过这位老师的这门课了')
    return inserted[0]
  }
  const visible=`SELECT r.id FROM reviews r WHERE r.id=? AND r.hidden=0 AND ${hasText}`
  if(path==='/api/vote' && [-1,0,1].includes(value)){
    const [found,,counts]=await run([visible,review],
      value===0?['DELETE FROM votes WHERE review=? AND voter=?',review,receipt]:
        [`INSERT OR REPLACE INTO votes(review,voter,value) SELECT id,?,? FROM (${visible})`,receipt,value,review],
      [`SELECT count(*) FILTER (WHERE value=1) AS likes,
        count(*) FILTER (WHERE value=-1) AS dislikes FROM votes WHERE review=?`,review])
    if(!found.length) fail(404,'未找到该评价')
    return counts[0]
  }
  if(path==='/api/report' && ['人身攻击','涉及隐私','广告或灌水','内容失实','其他'].includes(reason)){
    const [found]=await run([visible,review],
      [`INSERT OR IGNORE INTO flags(review,voter,reason) SELECT id,?,? FROM (${visible})`,receipt,reason,review])
    if(!found.length) fail(404,'未找到该评价')
    return {ok:true}
  }
  fail(400,'请求无效')
}

export async function handle(request,run,{mode='live',now=Date.now(),limiter,admin,ctx}={}){
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
  try{
    const {pathname,searchParams}=new URL(request.url)
    if(pathname==='/favicon.ico' && request.method==='GET') return new Response(null,{status:204})
    if(pathname==='/admin' && request.method==='GET') return adminPage()
    if(pathname.startsWith('/api/admin/')){
      const result=await adminApi(request,run,admin)
      return Response.json(result,{headers})
    }
    const window=ratingWindow(now)
    const data=request.method==='GET'?await read(pathname,searchParams,run,window.cutoff,mode)
      :request.method==='POST'?await write(request,pathname,run,window,limiter)
      :fail(405,'请求方法不支持')
    // Only the initial public page load carries this marker. No visitor identifier is sent.
    if(pathname==='/api/catalog' && !searchParams.has('teacher') && request.headers.get('X-Site-Visit')==='1'){
      const write=countVisit(run,now).catch(()=>console.error('Visit counter unavailable'))
      if(ctx) ctx.waitUntil(write)
      else await write
    }
    return Response.json(data,{headers})
  }catch(e){
    const status=e.status||500
    if(!e.status) console.error('API request failed',e.name)
    return Response.json({error:e.status?e.message:'服务异常，请稍后再试'},{status,headers})
  }
}
