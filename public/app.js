import {teacherIdentity,clean,courseLimit,courseError,hasComment,key,createCatalog,receiptFor,reviewHint} from "./identity.js?v=8"
const $ = (selector, parent=document) => parent.querySelector(selector)
const main = $('main'), modal = $('dialog')
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon = name => `<svg class="icon" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`
const link = t => '#/teacher/'+t.id
const find = id => catalog.find(id)
const empty = (msg,action='') => `<div class="blank"><p>${msg}</p>${action}</div>`
const demo = () => mode==='demo'?'<a class="demo" href="#/about">演示数据</a>':''
const options = (list, selected) => list.map(s=>`<option ${s===selected?'selected':''}>${esc(s)}</option>`).join('')
const selected = (flag)=>flag?'active':''
const scoreText = t=> t.total ? t.score.toFixed(1) : '暂无评分'
const announcement=$('#announcement')
$('button',announcement).onclick=()=>{announcement.hidden=true}
function showAnnouncement(){
  announcement.hidden=!$('p',announcement).textContent
}
window.addEventListener('pageshow',e=>{if(e.persisted) showAnnouncement()})
let catalog, mode, college='', page='', param='', order='hot', sort='latest', courseFilter='', revision=0, toastTimer
function toast(msg){
  $('#toast').textContent=msg
  $('#toast').classList.add('visible')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),2600)
}
// Only the action-specific proof leaves this browser. Reading pages needs no identifier.
async function proofFor(path,data,create=true){
  const storageKey='swufe-private-'+mode
  const encode=new TextEncoder()
  let secret=localStorage.getItem(storageKey)
  if(!secret && !create) return null
  if(!secret){
    secret=Array.from(crypto.getRandomValues(new Uint8Array(32))).join('-')
    localStorage.setItem(storageKey,secret)
  }
  const scope=path==='reviews' ? [path,data.teacher,key(data.course)] : [path,data.review]
  const secretKey=await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const signature=await crypto.subtle.sign('HMAC',secretKey,encode.encode(JSON.stringify(scope)))
  return Array.from(new Uint8Array(signature),b=>b.toString(16).padStart(2,'0')).join('')
}
function stateKey(action,id){return 'swufe-'+mode+'-'+action+'-'+id}
function localState(action,id){
  try { return localStorage.getItem(stateKey(action,id)) }
  catch { return null }
}
async function api(path, data) {
  const opts={credentials:'omit'}
  if(path==='catalog'){
    opts.headers={'X-Site-Visit':'1'}
    opts.signal=AbortSignal.timeout?.(5000)
  }
  if(data && path!=='feedback' && path!=='teacher-requests'){
    let proof
    const needsOwner=path==='delete'||path==='mine'||path==='edit'
    try { proof=await proofFor(needsOwner?'reviews':path,data,!needsOwner) }
    catch { throw Error('请使用安全连接并允许浏览器本地存储后再提交') }
    if(!proof) throw Error('请用发布时的浏览器操作，并保留本站数据')
    data={...data,proof}
  }
  if(data) Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  let res,result
  try{
    res = await fetch('/api/'+path,opts)
    result=await res.json()
  }catch{throw Error('网络连接异常，请刷新后确认结果')}
  if(!res.ok) throw Object.assign(Error(result.error||'服务暂不可用，请稍后重试'),{status:res.status})
  return result
}
async function loadCatalog(){
  const directory=fetch('/teachers.json',{credentials:'omit'}).then(res=>res.json())
  const [info,rows]=await Promise.all([api('catalog').catch(()=>null),directory])
  if(!info || !Array.isArray(info.stats)){
    catalog=createCatalog(rows,[])
    mode='directory'
    $('p',announcement).textContent='暂时仅可查询教师名录，评分、评论与提交功能正在恢复。请稍后刷新。'
    $('footer [data-feedback]').hidden=true
    return
  }
  catalog=createCatalog(rows.concat(info.added||[]),info.stats)
  $('p',announcement).textContent=info.announcement||''
  mode=info.mode
}
async function refreshTeacher(id){
  const {stats}=await api('catalog?teacher='+id)
  catalog.update(id,stats)
}
const orders = {all:'全部教师',hot:'热门教师',high:'高分榜',low:'低分榜'}
const perPage=24
let query='', currentPage=1

function filtered(){
  const pool=catalog.search(query,college)
  if(order==='all') return pool
  return pool.filter(t=>t.total>=(order==='hot'?1:3)).sort((a,b)=>
    (order==='hot'?b.total-a.total:order==='high'?b.score-a.score:a.score-b.score)||b.total-a.total)
}
function points(t){
  return `<span class="points">${scoreText(t)}</span>`
}
function teacherLink(t,n){
  return `<a class="teacher" href="${link(t)}">
    ${n?`<span class="rank">${n}</span>`:''}
    <span class="name">${esc(t.name)}</span>
    <small>${esc(t.college)}</small>${t.total?points(t):''}</a>`
}
function teacherList(list,offset=0,numbered=false){
  return `<div class="people">${list.map((t,i)=>teacherLink(t,numbered?i+1+offset:0)).join('')}</div>`
}
function homeUrl(tab,number=1){
  const params=new URLSearchParams()
  if(college) params.set('college',college)
  if(query.trim()) params.set('q',query)
  if(number>1) params.set('page',number)
  return (tab==='all'?'#/':'#/rank/'+tab)+(params.size?'?'+params:'')
}
function results(list=filtered()){
  const totalPages=Math.max(1,Math.ceil(list.length/perPage))
  currentPage=Math.min(totalPages,currentPage)
  const start=(currentPage-1)*perPage
  const offline=mode==='directory'
  const tabs=Object.entries(offline?{all:orders.all}:orders).map(([k,label])=>
    `<a href="${homeUrl(k)}" ${k===order?'aria-current="page"':''}>${label}</a>`).join('')
  const nav=`<nav class="tabs">${tabs}</nav>`
  const paging=`<div class="pages"><span>共 ${list.length.toLocaleString('en-US')} 位教师</span>
    ${totalPages>1?`<button data-page="-1" ${currentPage===1?'disabled':''}>上一页</button>
    <span>${currentPage} / ${totalPages}</span>
    <button data-page="1" ${currentPage===totalPages?'disabled':''}>下一页</button>`:''}</div>`
  const msg=order==='all'?'未找到教师，请输入完整姓名、完整首字母或全拼':order==='hot'?'当前范围内近 18 个月还没有评分':'当前范围内近 18 个月暂无获得至少 3 次评分的老师'
  if(offline) return nav+(list.length?teacherList(list.slice(start,start+perPage))+paging:
    empty('当前名录未找到该教师','<a href="#/">清除筛选</a>'))
  const add='<button data-add-teacher>新增教师</button>'
  return nav+(list.length?teacherList(list.slice(start,start+perPage),start,order!=='all')+paging+
    '<div class="add-teacher">没找到老师？'+add+'</div>':
    empty(msg,order==='all'?'<a href="#/">清除筛选</a>　'+add:`<a href="${homeUrl('all')}">查看全部教师</a>`))
}
function home(params){
  college=params.get('college')||''
  query=params.get('q')||''
  currentPage=Math.max(1,parseInt(params.get('page'),10)||1)
  const {colleges}=catalog
  if(!colleges.includes(college)) college=''
  return `<form class="search" role="search">
    <label class="filter"><select aria-label="筛选学院" id="college"><option value="">全部学院</option>${options(colleges,college)}</select>${icon('chevron-down')}</label>
    <input aria-label="教师姓名、首字母或全拼" name="keyword" type="search" autocomplete="off" maxlength="80" value="${esc(query)}" placeholder="姓名、首字母或全拼">
    <button class="primary">搜索</button></form>
    <div id="results">${results()}</div>`
}
function updateResults(nextOrder='all'){
  currentPage=1
  order=nextOrder
  const list=filtered()
  $('#results').innerHTML=results(list)
  lastPath=homeUrl(order)
  history.replaceState(null,'',lastPath)
  return list
}
const writeBtn = `<button class="primary" data-write>${icon('pen-line')}写评价</button>`
const recovered=new Map()
function saveReview(id,record){
  try{
    localStorage.setItem(stateKey('mine',id),JSON.stringify(record))
    recovered.delete(id)
    return true
  }catch{recovered.set(id,record);return false}
}
async function recognizeReview(r){
  if(!r.hint) return
  try{
    const proof=await proofFor('reviews',r,false)
    if(!proof) return
    const receipt=await receiptFor('/api/reviews',[r.teacher,key(r.course)],proof)
    if(await reviewHint(r.id,receipt)!==r.hint) return
    r.owned=true
    const previous=myReview(r.id)
    if(previous?.teacher!==r.teacher || previous.course!==r.course || previous.date!==r.date)
      saveReview(r.id,{teacher:r.teacher,course:r.course,date:r.date})
  }catch{} // Storage may be blocked. Keep the public feed readable.
}
function myReview(id){
  if(recovered.has(id)) return recovered.get(id)
  try{
    const saved=JSON.parse(localState('mine',id))
    if(saved && Number.isSafeInteger(saved.teacher) && typeof saved.course==='string') return saved
  }catch{}
}
function myReviews(teacher){
  const result=[]
  const ids=new Set(recovered.keys())
  try{
    const prefix=stateKey('mine','')
    for(const k of Object.keys(localStorage)){
      if(!k.startsWith(prefix)) continue
      ids.add(Number(k.slice(prefix.length)))
    }
  }catch{}
  for(const id of ids){
    const saved=myReview(id)
    if(Number.isSafeInteger(id) && saved?.teacher===teacher) result.push({...saved,id})
  }
  return result
}
const mineBtn='<button data-mine class="secondary">我的评价</button>'
function canLookUp(t){
  try{return !!(t.courses.length && localStorage.getItem('swufe-private-'+mode))}
  catch{return false}
}
function ownerActions(id){
  return `<button data-edit="${id}">编辑</button><button data-delete="${id}">删除</button>`
}
function showMine(t,notice=''){
  const mine=myReviews(t.id).sort((a,b)=>b.id-a.id)
  const choices=t.courses.filter(course=>!mine.some(r=>key(r.course)===key(course)))
  const rows=mine.map(r=>'<div class="mine"><span>'+esc(r.course)+' · '+esc(r.date)+'</span>'+ownerActions(r.id)+'</div>').join('')
  show('我的评价','<p class="hint">'+esc(notice||'仅限此浏览器发布的评价，包含只打分的记录。')+'</p>'+rows+
    (choices.length?`<form id="recover-form" data-id="${t.id}"><label>找回旧评价<select name="course">${options(choices)}</select></label>
    <p class="error" role="alert"></p><button class="secondary wide">查找这门课的评价</button></form>`:''))
}
function classStats(t){
  const stat=(pct,label)=>pct==null?'':`<span><strong>${pct}%</strong> ${label}</span>`
  const rows=stat(t.rollCallPct,'认为会点名')+stat(t.closedBookPct,'认为会有闭卷考试')
  return rows?`<div class="class-stats">${rows}</div>`:''
}
function detail(t){
  const offline=mode==='directory'
  return `<div class="section-title"><a class="back" href="#/" data-back>${icon('arrow-left')} 返回</a>${demo()}
      ${offline?'':`<div class="profile-actions">${myReviews(t.id).length||canLookUp(t)?mineBtn:''}${writeBtn}</div>`}</div>
    <article class="profile">
      <div><h2>${esc(t.name)}</h2><p>西南财经大学 · ${esc(t.college)}</p>${t.source?`<a class="source" rel="noopener noreferrer" target="_blank" href="${esc(t.source)}">学院官网主页 ${icon('arrow-right')}</a>`:''}</div>
      ${classStats(t)}
      ${offline?'</article>'+empty('评分和评论暂时无法加载','<button data-reload>重新加载</button>'):`<div class="rating">${t.total?`${points(t)}<small>近 18 个月<span> · </span><span>${t.total} 人次评分</span></small>`:'暂无评分'}</div>
    </article>
    <div id="grades"></div>
    <div class="section-title comments"><h2>全部评论 <small id="count" aria-live="polite"></small></h2>
      <div class="tabs comment-tools">
        <label class="course-picker">
          <select class="course-select" id="course-filter" disabled aria-label="按课程筛选评论"><option value="">全部课程</option></select>
          ${icon('chevron-down')}
        </label>
        <button data-sort="latest" class="${selected(sort==='latest')}">最新</button>
        <button data-sort="popular" class="${selected(sort==='popular')}">最热</button>
      </div>
    </div>
    <div id="feed"></div>`}`
}
function courseSummary(stats){
  const grades=stats.filter(s=>s.gradeCount)
  if(!grades.length) return ''
  const row=s=>`<tr><td>${esc(s.course)}</td><td>${s.meanGrade.toFixed(1)}<small> / 100</small></td><td>${s.gradeCount} 份</td></tr>`
  return `<table class="grades"><thead><tr><th>课程名称</th><th>平均分数</th><th>样本数</th></tr></thead>
    <tbody>${grades.map(row).join('')}</tbody></table>`
}
function updateCourses(stats){
  const filter=$('#course-filter')
  const courses=stats.map(s=>s.course)
  find(param).courses=courses
  const current=stats.find(s=>s.course===courseFilter)
  filter.innerHTML='<option value="">全部课程</option>'+options(courses,courseFilter)
  filter.disabled=!courses.length
  $('#grades').innerHTML=courseSummary(stats)
  $('#count').textContent=current?.comments??stats.reduce((n,s)=>n+s.comments,0)
}
function voteButtons(r){
  const current=Number(localState('vote',r.id))
  const vote=(n,label,count)=>`<button type="button" data-vote="${n}" aria-label="${label}" aria-pressed="${current===n}" title="${current===n?'取消':''}${label}">${icon(n===1?'thumbs-up':'thumbs-down')}<span>${count}</span></button>`
  return vote(1,'点赞',r.likes)+vote(-1,'点踩',r.dislikes)
}
function reviewRow(r){
  const [year,month,day]=r.date.split('-')
  const flagged=localState('report',r.id)==='1'
  const details=[
    r.attendance==='是' ? '点名' : r.attendance==='否' ? '不点名' : '',
    r.exam==='无' ? '无考试' : r.exam ? r.exam+'考试' : ''
  ].filter(Boolean)
  return `<article data-review="${r.id}" class="panel review">
    <div class="review-top">
      <p>${esc(r.body)}</p>
      <div class="tags">
        <button class="course-tag" data-course="${esc(r.course)}" title="筛选这门课的评论">${esc(r.course)}</button>
        ${details.map(s=>`<span>${esc(s)}</span>`).join('')}
      </div>
    </div>
    <div class="meta"><time datetime="${r.date}">${year}年${Number(month)}月${Number(day)}日发布</time>
    <div class="votes" role="group" aria-label="评价反馈">${voteButtons(r)}</div>
    ${r.owned?ownerActions(r.id):'<button data-report '+(flagged?'disabled':'')+'>'+icon('flag')+(flagged?'已举报':'举报')+'</button>'}</div>
    </article>`
}
function filterCourse(course){
  courseFilter=course
  $('#course-filter').value=course
  feed()
}
let shown=[]
async function feed(add=false){
  const root=$('#feed')
  const token=++revision
  const isCurrent=()=>token===revision && root.isConnected
  const id=Number(param)
  const params=new URLSearchParams({teacher:id,sort,offset:add?shown.length:0})
  if(courseFilter) params.set('course',courseFilter)
  if(!add){
    root.innerHTML='<p class="blank">正在加载评论…</p>'
    $('#count').textContent=''
  }
  let data
  try{data=await api('reviews?'+params)}
  catch(err){
    if(!isCurrent()) return
    if(add) throw err
    root.innerHTML=empty('评论加载失败','<button data-retry>重试</button>')
    return
  }
  if(!isCurrent()) return
  const {reviews,more,courseStats}=data
  await Promise.all(reviews.map(recognizeReview))
  if(!isCurrent()) return
  if(courseStats){
    updateCourses(courseStats)
    // A course may disappear while the page is open, e.g. after deleting its last review.
    if(courseFilter && !$('#course-filter').value){
      courseFilter=''
      return feed()
    }
  }
  if(reviews.some(r=>r.owned) && !$('[data-mine]'))
    $('.profile-actions').insertAdjacentHTML('afterbegin',mineBtn)
  shown=add?[...new Map([...shown,...reviews].map(r=>[r.id,r])).values()]:reviews
  const rows=shown.map(reviewRow).join('')||empty(courseFilter?'这门课还没有评论':'暂无评论')
  root.innerHTML=rows+(more?'<button class="secondary load" data-more>加载更多</button>':'')
}
function about(){
  return `<div class="section-title"><a class="back" href="${esc(aboutReturn)}">${icon('arrow-left')} 返回</a>${demo()}</div>
    <article class="prose about">
    <h2>关于 SWUFE 查教评</h2>
    <p>这是一个由同学分享上课体验的非官方选课参考网站，与西南财经大学无隶属关系。</p>
    ${mode==='demo'?'<p class="notice">当前是演示模式，示例教师和评价均为虚构。提交的内容仅保存在演示库。</p>':''}
    <h3>怎么找到老师？</h3>
    <p>输入完整姓名、拼音首字母或全拼，例如「艾爽」「as」「aishuang」。有同名老师时，可以按学院筛选。教师名录整理自<a href="https://www.swufe.edu.cn/xy.htm" target="_blank" rel="noreferrer">西财各学院官网</a>及审核通过的补充信息。找不到老师时，可在搜索结果下方点击「新增教师」。课程名由同学填写，实际开课情况请以教务系统为准。</p>
    <h3>什么样的评论对选课有帮助？</h3>
    <p>写自己上过的课，谈谈课堂节奏、作业量和考核方式。喜欢或不喜欢都可以，写清原因，方便后来的人判断是否适合自己。</p>
    <blockquote>每周有一次小组讨论，课前要读一篇案例。期末开卷，题目主要考怎么把课堂里的方法用到新案例上。</blockquote>
    <h3>怎么看评分？</h3>
    <p>综合评分为 1–10 分，分数越高越推荐。均分和榜单只统计近 18 个月的评分。课程平均分、点名和闭卷比例各自只统计填写了该项的公开评价。样本少时，建议多读几条评论。 <button data-rules>榜单规则</button></p>
    <h3>怎么管理自己的评论？</h3>
    <p>无需注册，评论不显示发布者。请用发布时的浏览器编辑或删除评论，浏览器会在本地保存匿名凭据。换设备、换域名或清除网站数据后，可能无法再管理原评论。共用浏览器的人也能操作，请勿在评论中留下个人信息。</p>
    <h3>发现问题怎么办？</h3>
    <p>遇到人身攻击、隐私泄露或广告，请在对应评论下方举报。教师信息有误、网站故障或功能建议，请通过<button data-feedback>意见投稿</button>告诉我们。投稿仅管理员可见。</p>
    </article>`
}
let lastPath='', returnPath='#/', aboutReturn='#/'
function route(){
  const hash=location.hash||'#/'
  if(hash!==lastPath){
    showAnnouncement()
    if(hash==='#/about') aboutReturn=lastPath||'#/'
    else if(!lastPath.startsWith('#/teacher/') && lastPath!=='#/about') returnPath=lastPath||'#/'
    lastPath=hash
    sort='latest'
    courseFilter=''
    window.scrollTo(0,0)
  }
  const [path,params]=hash.split('?')
  ;[,page,param='']=path.split('/')
  page=page||'home'
  if(modal.open) modal.close()
  let html='', title=''
  switch(page){
    case 'home':
    case 'rank': {
      order=mode!=='directory' && page==='rank' && Object.hasOwn(orders,param)?param:'all'
      html=home(new URLSearchParams(params))
      break
    }
    case 'college':
    case 'search': {
      let term=''
      try { term=decodeURIComponent(param) } catch {}
      order='all'
      html=home(new URLSearchParams({[page==='college'?'college':'q']:term}))
      break
    }
    case 'teacher': {
      const t=find(param)
      title=t?.name||'教师详情'
      html=t?detail(t):empty('教师不存在')
      break
    }
    case 'reviews': location.replace('#/');return
    case 'about': title='关于本站';html=about();break
    default: html=empty('页面不存在','<a href="#/">回到首页</a>')
  }
  document.title=title?title+' · SWUFE 查教评':'SWUFE 查教评 · 西南财经大学匿名教师评价平台'
  main.className='wrap'+(title?' inner':'')
  main.innerHTML=html
  if(mode==='demo' && !$('.demo',main)) main.insertAdjacentHTML('afterbegin',demo())
  if($('#feed')) feed()
}
function show(title,html){
  modal.innerHTML=`<div class="modal-title"><h2 id="dialog-title">${title}</h2><button data-close aria-label="关闭">${icon('x')}</button></div>${html}`
  if(!modal.open) modal.showModal()
}
function addTeacher(){
  const name=/^\p{Script=Han}{2,8}$/u.test(query.trim())?query.trim():''
  show('新增教师',`<form id="teacher-form">
    <label>教师姓名<input name="name" required maxlength="60" autocomplete="off" placeholder="请填写完整姓名" value="${esc(name)}"></label>
    <label>所属学院<input name="college" required maxlength="60" list="schools" placeholder="选择或输入学院全称" value="${esc(college)}"></label>
    <datalist id="schools">${options(catalog.colleges)}</datalist>
    <p id="matches" class="hint" role="status"></p>
    <label>西财官网个人页（选填）<input name="source" type="url" maxlength="500" placeholder="https://…swufe.edu.cn/…"></label>
    <p class="hint">提供官网链接有助于核实。管理员审核通过后，教师才会出现在名录中。</p>
    <p class="error" role="alert"></p><button class="primary wide">提交审核</button></form>`)
  checkTeacher($('#teacher-form'))
}
function checkTeacher(form){
  const {name,college}=teacherIdentity(form.elements.name.value,form.elements.college.value)
  const matches=name?catalog.search(name).filter(t=>key(t.name)===key(name)):[]
  const duplicate=matches.some(t=>key(t.college)===key(college))
  const hint=$('#matches',form)
  hint.innerHTML=matches.length?(duplicate?'该教师已收录，点击查看':'已有同名教师，请核对学院')+
    matches.map(t=>`<a href="${link(t)}">${esc(t.name)} · ${esc(t.college)}</a>`).join(''):''
  $('.wide',form).disabled=duplicate
}
function courseFields(courses){
  const current=courseFilter||(courses.length===1?courses[0]:'')
  const choice=courses.length?`<label>课程名称
    <select class="course-select" name="course" required>
      <option value="" disabled hidden ${current?'':'selected'}>请选择课程</option>
      ${options(courses,current)}
      <option value="|">新增课程</option>
    </select></label>`:''
  return choice+`<label class="new-course">${courses.length?'':'课程名称'}
    <input name="newCourse" aria-label="新课程名称" required ${courses.length?'disabled':''} autocomplete="off" placeholder="请输入课程名称，最多 ${courseLimit} 个字">
    <small class="error" aria-live="polite"></small></label>`
}
async function editReview(review){
  const mine=myReview(review)
  if(!mine) return toast('请用发布时的浏览器编辑')
  show('编辑评价','<p class="hint" role="status">正在读取原评价…</p>')
  const loading=modal.firstElementChild
  try{
    const original=await api('mine',{teacher:mine.teacher,course:mine.course,review})
    if(loading.isConnected && modal.open) write(original)
  }catch(err){
    if(loading.isConnected && modal.open){modal.close();toast(err.message)}
  }
}
function write(original){
  const t=find(original?.teacher??param)
  if(!t || (!original && page!=='teacher')) return
  show(original?'编辑评价':'写评价',`<form id="review-form" data-id="${t.id}">
    <div class="chosen"><strong>${esc(t.name)}</strong> · ${esc(t.college)}</div>
    ${original?`<label>课程名称<input name="course" readonly value="${esc(original.course)}"></label>`:courseFields(t.courses)}
    <fieldset><legend>综合评分</legend><div class="scores">${Array.from({length:10},(_,i)=>`<label><input type="radio" name="score" value="${i+1}" required><span>${i+1}</span></label>`).join('')}</div>
    <div class="scale"><small>不推荐</small><small>非常推荐</small></div></fieldset>
    <label>课程评价（必填）<textarea name="body" required rows="4" maxlength="1000" placeholder="说说课堂体验、作业量或考核方式…"></textarea></label>
    <div class="course-options">
      <label>课程绩点<span class="grade-input"><input type="number" name="grade" inputmode="decimal" min="0" max="100" step="any" placeholder="选填" aria-label="课程绩点"><span aria-hidden="true">/100</span></span></label>
      <label>是否点名<select name="attendance"><option value="">选填</option>${options(['是','否'])}</select></label>
      <label>是否考试<select name="exam"><option value="">选填</option>${options(['闭卷','开卷','无'])}</select></label>
    </div>
    <p class="hint">编辑或删除评论，请使用发布时的浏览器。<br>文明评论，请勿人身攻击。</p>
    <p class="error" role="alert"></p><button class="primary wide">${original?'保存修改':'匿名提交评价'}</button></form>`)
  if(original){
    const form=$('#review-form')
    form.dataset.review=original.id
    form.dataset.revision=original.revision
    for(const field of ['score','body','grade','attendance','exam'])
      form.elements[field].value=original[field]??''
  }
}
document.addEventListener('beforeinput',e=>{
  if(e.target.name==='grade' && e.data && /[^0-9.]/.test(e.data)) e.preventDefault()
})
document.addEventListener('input',e=>{
  if(e.target.form?.id==='teacher-form'){
    $('p.error',e.target.form).textContent=''
    if(!e.target.form.hasAttribute('aria-busy')) checkTeacher(e.target.form)
  }
  if(e.target.name==='newCourse'){
    const error=courseError(clean(e.target.value))
    e.target.setCustomValidity(error)
    $('.error',e.target.parentElement).textContent=error
  }
  if(e.target.name==='feedback') e.target.setCustomValidity(hasComment(e.target.value)?'':'请填写意见内容')
  if(e.target.name==='body') e.target.setCustomValidity(hasComment(e.target.value)?'':'请填写课程评价')
  if(e.target.name==='keyword'){
    query=e.target.value
    updateResults()
  }
})
document.addEventListener('change',e=>{
  if(e.target.matches('#review-form select[name=course]')){
    const input=e.target.form.elements.newCourse
    input.disabled=e.target.value!=='|'
    if(!input.disabled) input.focus()
  }
  if(e.target.id==='course-filter') filterCourse(e.target.value)
  if(e.target.id==='college'){
    college=e.target.value
    updateResults(order)
  }
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  const form=e.target
  const fields=Object.fromEntries(new FormData(form))
  if(form.matches('.search')){
    query=fields.keyword.trim()
    const list=updateResults()
    if(list.length===1) location.hash=link(list[0])
    else if(!query) form.elements.keyword.focus()
    return
  }
  const submit=$('.wide',form)
  if(!submit || submit.disabled) return
  submit.disabled=true
  try {
    if(form.id==='teacher-form'){
      form.setAttribute('aria-busy','true')
      await api('teacher-requests',fields)
      if(form.isConnected) modal.close()
      toast('已提交审核，通过后可在全部教师中查到')
    }else if(form.id==='feedback-form'){
      await api('feedback',{body:fields.feedback})
      if(form.isConnected) modal.close()
      toast('意见已提交，感谢你的反馈')
    }else if(form.id==='review-form'){
      const teacher=Number(form.dataset.id)
      const review=Number(form.dataset.review)
      if(!review && (page!=='teacher' || teacher!==Number(param))) throw Error('请先进入老师的详情页')
      if(fields.newCourse!=null){
        const name=clean(fields.newCourse)
        fields.course=find(teacher).courses.find(c=>key(c)===key(name))||name
        delete fields.newCourse
      }
      const grade=fields.grade==='' ? null : form.elements.grade.valueAsNumber
      const data={...fields,teacher,score:Number(fields.score),grade}
      if(review) Object.assign(data,{review,revision:Number(form.dataset.revision)})
      const {id,date}=await api(review?'edit':'reviews',data)
      const saved=saveReview(id,{teacher,course:fields.course.trim(),date})
      if(form.isConnected) modal.close()
      try { await refreshTeacher(teacher) }
      catch { return toast('评价已保存，列表更新失败，请刷新查看') }
      if(page==='teacher' && Number(param)===teacher){
        sort='latest'
        if(!review || courseFilter!==fields.course) courseFilter=''
        route()
      }
      toast(!saved?'已保存，浏览器未能保存管理记录':review?'评价已更新':'评价已匿名提交')
    }else if(form.id==='recover-form'){
      const teacher=Number(form.dataset.id)
      const {reviews}=await api('mine',{teacher,course:fields.course})
      if(!form.isConnected || !modal.open) return
      if(!reviews.length) throw Error('未找到本浏览器的记录。请确认使用的是发布时的浏览器，且未清除本站数据。')
      for(const {id,course,date} of reviews) saveReview(id,{teacher,course,date})
      showMine(find(teacher),'已找回这门课的评价。')
    }else if(form.id==='delete-form'){
      const review=Number(form.dataset.id)
      const mine=myReview(review)
      if(!mine) throw Error('当前浏览器没有这条评价的删除凭据')
      let missing=false
      try{await api('delete',{review,teacher:mine.teacher,course:mine.course})}
      catch(err){if(err.status!==404) throw err;missing=true}
      recovered.delete(review)
      try{
        for(const action of ['mine','report','vote']) localStorage.removeItem(stateKey(action,review))
      }catch{}
      if(form.isConnected) modal.close()
      try{await refreshTeacher(mine.teacher);route()}catch{return toast('请刷新页面确认最新状态')}
      toast(missing?'评价已不存在或凭据不匹配':'评价已删除，评分已更新')
    }else{
      await api('report',{review:Number(form.dataset.id),reason:fields.reason})
      try { localStorage.setItem(stateKey('report',form.dataset.id),'1') } catch {}
      if(form.isConnected) modal.close()
      const btn=$('[data-review="'+form.dataset.id+'"] [data-report]')
      if(btn){btn.textContent='已举报';btn.disabled=true}
      toast('举报已提交，感谢反馈')
    }
  } catch(err) {
    if(form.isConnected && modal.open) $('p.error',form).textContent=err.message
    else toast(err.message)
  }
  finally {
    submit.disabled=false
    if(form.id==='teacher-form'){
      form.removeAttribute('aria-busy')
      checkTeacher(form)
    }
  }
})
document.addEventListener('click',async e=>{
  const btn=e.target.closest('button,a')
  if(!btn) return
  const d=btn.dataset
  try {
    if('close' in d) modal.close()
    if('retry' in d) route()
    if('reload' in d) location.reload()
    if('feedback' in d && mode==='directory') return toast('暂时无法提交，请稍后再试')
    if('page' in d) location.hash=homeUrl(order,currentPage+Number(d.page))
    if('addTeacher' in d) addTeacher()
    if('feedback' in d) show('意见投稿',`<form id="feedback-form">
      <label>意见内容<textarea name="feedback" required maxlength="1000" rows="5" placeholder="请描述遇到的问题，或分享你的建议。"></textarea></label>
      <p class="hint">仅管理员可见。请勿填写学号、电话等个人信息。</p>
      <p class="error" role="alert"></p><button class="primary wide">匿名提交</button></form>`)
    if('course' in d){
      filterCourse(courseFilter===d.course?'':d.course)
      $('#course-filter').scrollIntoView({block:'center'})
    }
    if('write' in d){
      e.preventDefault()
      write()
    }
    if('back' in d){e.preventDefault();location.hash=returnPath}
    if('rules' in d) show('榜单规则','<div class="prose"><p>教师均分和榜单只统计近 18 个月的综合评分。到期后不再展示分数，保留评论和课程信息。</p><h3>热门教师</h3><p>按有效评分次数排序。</p><h3>高分榜与低分榜</h3><p>至少有 3 次有效评分才能上榜。按平均分排序，同分时评分次数多的优先。</p><p>同一位老师不同课程的评分合并计算，历史纯评分仍按有效期计入。</p></div>')
    if('sort' in d && sort!==d.sort){
      sort=d.sort
      for(const tab of document.querySelectorAll('[data-sort]')) tab.classList.toggle('active',tab===btn)
      feed()
    }
    if('more' in d){btn.disabled=true;try {await feed(true)} finally {btn.disabled=false}}
    if('mine' in d) showMine(find(param))
    if('edit' in d) await editReview(Number(d.edit))
    if('delete' in d){
      const id=Number(d.delete),mine=myReview(id)
      if(!mine) return toast('当前浏览器没有删除凭据')
      show('删除评价','<form id="delete-form" data-id="'+id+'"><p class="chosen">'+esc(find(mine.teacher)?.name)+' · '+esc(mine.course)+'</p>'+
        '<p class="hint">将删除这条评价及其评分、赞踩和举报，删除后无法恢复。</p><p class="error" role="alert"></p>'+
        '<button class="primary wide danger">确认删除</button><button class="secondary wide" type="button" data-close>取消</button></form>')
    }
    if('report' in d){
      const id=btn.closest('article').dataset.review
      show('举报评价',`<form data-id="${id}"><label>举报原因<select name="reason">${options(['人身攻击','涉及隐私','广告或灌水','内容失实','其他'])}</select></label>
        <p class="error" role="alert"></p><button class="primary wide">提交举报</button></form>`)
    }
    if('vote' in d){
      const article=btn.closest('article')
      const r=shown.find(r=>r.id===Number(article.dataset.review))
      const voteKey=stateKey('vote',r.id)
      const value=Number(localState('vote',r.id))===Number(d.vote)?0:Number(d.vote)
      if(article.hasAttribute('aria-busy')) return
      article.setAttribute('aria-busy','true')
      try {
        const {likes,dislikes}=await api('vote',{review:r.id,value})
        if(value) localStorage.setItem(voteKey,String(value))
        else localStorage.removeItem(voteKey)
        Object.assign(r,{likes,dislikes})
        const group=$('.votes',article)
        group.innerHTML=voteButtons(r)
        if(e.detail===0) $('[data-vote="'+d.vote+'"]',group).focus()
      } finally { article.removeAttribute('aria-busy') }
    }
  } catch(err){toast(err.message)}
})
window.addEventListener('hashchange',route)
loadCatalog().then(route).catch(()=>{main.innerHTML=empty('加载失败，请刷新页面重试')})
