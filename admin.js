import {fail,readBody,removeReview} from './actions.js'
import {moderateTeacher} from './teacher-requests.js'
import {visitReport} from './visits.js'
import {hasComment} from './public/identity.js'
import {createRemoteJWKSet,jwtVerify} from 'jose'

const googleKeys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

async function authorize(request,config,keys=googleKeys){
  const token=request.headers.get('authorization')?.match(/^Bearer ([\w.-]+)$/)?.[1]
  if(!token || token.length>8192 || !config?.GOOGLE_CLIENT_ID || !config.ADMIN_EMAILS) return false
  try{
    const {payload}=await jwtVerify(token,keys,{
      algorithms:['RS256'],issuer:['https://accounts.google.com','accounts.google.com'],
      audience:config.GOOGLE_CLIENT_ID,requiredClaims:['sub','exp','iat'],maxTokenAge:'1h'
    })
    if(payload.azp && payload.azp!==config.GOOGLE_CLIENT_ID) return false
    const email=payload.email?.toLowerCase()
    if(!email || payload.email_verified!==true || !(email.endsWith('@gmail.com')||payload.hd)) return false
    return [config.ADMIN_EMAILS,config.ADDITIONAL_ADMIN_EMAILS].some(list=>
      list?.split(',').some(x=>x.trim().toLowerCase()===email))
  }catch{return false}
}

export function adminPage(){
  return new Response(`<!doctype html><html lang="zh-CN"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>评价管理 · SWUFE 查教评</title>
    <link rel="stylesheet" href="/style.css?v=12"><script type="module" src="/admin.js?v=7"></script></head>
    <body><header><a href="/" class="brand">SWUFE 查教评</a></header>
    <main class="wrap inner manage"><div class="section-title"><h2>评价管理</h2>
    <button id="logout" hidden>退出管理</button></div>
    <div id="login"></div><p id="message" role="status">正在载入登录…</p>
    <section id="tools" hidden><div class="tabs">
    <button data-filter="all">全部评价</button><button data-filter="flags">待处理举报</button>
    <button data-filter="hidden">已隐藏</button><button data-filter="teachers">教师审核</button>
    <button data-filter="feedback">意见投稿</button>
    <button data-filter="announcement">公告管理</button><button data-filter="visits">访问量</button></div>
    <form id="announcement-form" hidden>
      <label>网站公告<textarea name="body" maxlength="1000" required rows="5" placeholder="输入公告内容，最多 1000 字。发布后会在各页面顶部显示。"></textarea></label>
      <button class="primary" type="submit">发布公告</button><button type="button" id="withdraw">撤下公告</button>
    </form><div id="items"></div>
    <button class="secondary load" id="more" hidden>加载更多</button></section></main></body></html>`,{headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex',
    'Referrer-Policy':'strict-origin-when-cross-origin','Cross-Origin-Opener-Policy':'same-origin-allow-popups',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; style-src 'self' https://accounts.google.com/gsi/style 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  }})
}

export async function adminApi(request,run,config,keys){
  const {pathname,origin,searchParams}=new URL(request.url)
  if(pathname==='/api/admin/config' && request.method==='GET'){
    if(!config?.ADMIN_EMAILS || !config.GOOGLE_CLIENT_ID) fail(503,'管理登录尚未配置')
    return {clientId:config.GOOGLE_CLIENT_ID}
  }
  if(!await authorize(request,config,keys)) fail(403,'无管理权限或登录已过期，请重新登录')
  const route=pathname.slice('/api/admin/'.length)
  if(!['visits','announcement','teacher-requests','feedback','reviews'].includes(route)) fail(404,'页面不存在')
  if(request.method==='GET'){
    if(route==='visits') return visitReport(run)
    if(route==='announcement'){
      const [[notice]]=await run(['SELECT body,revision FROM announcement WHERE id=1'])
      return notice
    }
    const before=Number(searchParams.get('before')??Number.MAX_SAFE_INTEGER)
    if(!Number.isSafeInteger(before)||before<=0) fail(400,'分页参数无效')
    async function page(section,sql){
      const [rows]=await run([sql+' LIMIT 31',before])
      return {[section]:rows.slice(0,30),more:rows.length>30}
    }
    if(route==='teacher-requests') return page('teachers',`SELECT p.id,p.name,p.college,p.source,date(p.created/1000,'unixepoch','+8 hours') AS date,
      (SELECT group_concat(t.college,'、') FROM teachers t
       WHERE lower(replace(t.name,' ',''))=lower(replace(p.name,' ',''))) AS namesakes
      FROM teacher_requests p WHERE p.id<? ORDER BY p.id DESC`)
    if(route==='feedback') return page('feedback',`SELECT id,body,date(created/1000,'unixepoch','+8 hours') AS date
        FROM feedback WHERE id<? ORDER BY id DESC`)
    const filter=searchParams.get('filter')
    const where=filter==='flags'?'AND EXISTS(SELECT 1 FROM flags WHERE review=r.id)':filter==='hidden'?'AND r.hidden=1':''
    return page('reviews',`SELECT r.id,t.name,t.college,r.course,r.score,r.body,r.grade,r.exam,r.attendance,r.hidden,
      date(coalesce(r.edited,r.created)/1000,'unixepoch','+8 hours') AS date,
      (SELECT group_concat(reason,'、') FROM (SELECT reason || ' × ' || count(*) AS reason FROM flags f WHERE f.review=r.id GROUP BY f.reason)) AS reports
      FROM reviews r JOIN teachers t ON r.teacher=t.id WHERE r.id<? ${where} ORDER BY r.id DESC`)
  }
  if(request.method!=='POST'||route==='visits'||route==='feedback') fail(405,'请求方法不支持')
  if(request.headers.get('origin')!==origin) fail(403,'请求来源有误')
  const input=await readBody(request)
  if(route==='teacher-requests') return moderateTeacher(run,input)
  if(route==='announcement'){
    const {action,body,revision}=input
    if(!Number.isSafeInteger(revision)||revision<0) fail(400,'公告版本有误')
    if(action==='publish'){
      if(!hasComment(body)||body.length>1000||/\p{Cc}/u.test(body.replace(/[\r\n\t]/g,''))) fail(400,'请填写 1 到 1000 字的有效公告')
    }else if(action!=='withdraw') fail(400,'操作无效')
    const [[notice]]=await run(['UPDATE announcement SET body=?,revision=revision+1 WHERE id=1 AND revision=? RETURNING body,revision',
      action==='withdraw'?'':body.trim(),revision])
    if(!notice) fail(409,'公告已被修改，请重新打开公告管理')
    return notice
  }
  const {review,action}=input
  if(!Number.isSafeInteger(review)||review<=0) fail(400,'评价编号有误')
  if(action==='delete') return removeReview(run,review)
  if(action==='dismiss') await run(['DELETE FROM flags WHERE review=?',review])
  else if(action==='hide'||action==='show'){
    const [updated]=await run(['UPDATE reviews SET hidden=? WHERE id=? RETURNING id',Number(action==='hide'),review])
    if(!updated.length) fail(404,'评价已不存在')
  }else fail(400,'操作无效')
  return {ok:true}
}
