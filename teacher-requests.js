import {fail,readBody} from './actions.js'
import {key,teacherIdentity} from './public/identity.js'
import {aliasFor} from './alias.js'

function profile(value){
  if(value==null || value==='') return null
  if(typeof value==='string' && value.length<=500 && !/[\s\\]/u.test(value)){
    let url
    try{url=new URL(value)}catch{}
    if(url && ['http:','https:'].includes(url.protocol) && !url.username && !url.password && !url.port &&
       /^(?:[a-z0-9-]+\.)*swufe\.edu\.cn$/.test(url.hostname) && url.pathname!=='/'){
      url.protocol='https:'
      url.hash=''
      return url.href
    }
  }
  fail(400,'请填写西财官网的教师个人页链接，或留空')
}

export async function requestTeacher(run,input,day){
  const {name,college}=teacherIdentity(input.name,input.college)
  if(!/^[\p{L}][\p{L}\p{M} ·.'’-]{0,59}$/u.test(name)) fail(400,'请填写有效的教师姓名')
  if(!/^[\p{L}][\p{L}\p{N} ()·&-]{1,59}$/u.test(college)) fail(400,'请填写完整的学院名称')
  const source=profile(input.source)
  const [rows]=await run([`INSERT OR IGNORE INTO teacher_requests(name,college,source,created)
    SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM teachers
      WHERE (lower(replace(name,' ',''))=? AND lower(replace(college,' ',''))=?) OR source=?)
    RETURNING id`,name,college,source,day,key(name),key(college),source])
  if(!rows.length) fail(409,'该教师或官网链接已收录或正在审核，请勿重复提交')
  return {ok:true}
}

export async function moderateTeachers(request,run){
  const {origin,searchParams}=new URL(request.url)
  if(request.method==='GET'){
    const before=Number(searchParams.get('before')??Number.MAX_SAFE_INTEGER)
    if(!Number.isSafeInteger(before)||before<=0) fail(400,'分页参数无效')
    const [rows]=await run([`SELECT p.id,p.name,p.college,p.source,date(p.created/1000,'unixepoch','+8 hours') AS date,
      (SELECT group_concat(t.college,'、') FROM teachers t
       WHERE lower(replace(t.name,' ',''))=lower(replace(p.name,' ',''))) AS namesakes
      FROM teacher_requests p WHERE p.id<? ORDER BY p.id DESC LIMIT 31`,before])
    return {teachers:rows.slice(0,30),more:rows.length>30}
  }
  if(request.method!=='POST') fail(405,'请求方法不支持')
  if(request.headers.get('origin')!==origin) fail(403,'请求来源有误')
  const {id,action}=await readBody(request)
  if(!Number.isSafeInteger(id)||id<=0) fail(400,'申请编号有误')
  if(action==='reject'){
    const [rows]=await run(['DELETE FROM teacher_requests WHERE id=? RETURNING id',id])
    if(!rows.length) fail(409,'该申请已处理')
    return {ok:true}
  }
  if(action!=='approve') fail(400,'操作无效')
  const [[pending]]=await run(['SELECT name FROM teacher_requests WHERE id=?',id])
  if(!pending) fail(409,'该申请已处理')
  // Recheck the pending row and both uniqueness constraints in the same transaction.
  const [[added]]=await run(
    [`INSERT OR IGNORE INTO teachers(id,name,college,source,alias)
      SELECT 1000000+id,name,college,source,? FROM teacher_requests WHERE id=? RETURNING id`,aliasFor(pending.name),id],
    ['DELETE FROM teacher_requests WHERE id=? AND EXISTS(SELECT 1 FROM teachers WHERE id=1000000+teacher_requests.id)',id])
  if(!added) fail(409,'申请已处理或教师已存在，请刷新后核对')
  return added
}
