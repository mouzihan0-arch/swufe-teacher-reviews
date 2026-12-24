const $=id=>document.getElementById(id)
const tools=$('tools'),items=$('items'),more=$('more'),login=$('login'),message=$('message')
const form=$('announcement-form'),body=form.elements.body
let token='',filter='all',busy=false,revision=0

function signOut(){
  token=''
  items.replaceChildren()
  form.hidden=true
  form.reset()
  tools.hidden=$('logout').hidden=true
  login.hidden=false
}
async function call(path,input){
  const headers={}
  if(token) headers.Authorization='Bearer '+token
  if(input) headers['Content-Type']='application/json'
  const res=await fetch('/api/admin/'+path,{method:input?'POST':'GET',headers,
    body:JSON.stringify(input),credentials:'omit',redirect:'error'})
  if(res.status===403) signOut()
  const data=await res.json()
  if(!res.ok) throw Error(data.error)
  return data
}

function row(r){
  const el=document.createElement('article')
  el.className='review'
  el.dataset.id=r.id
  function add(tag,text){
    const child=document.createElement(tag)
    child.textContent=text
    el.append(child)
    return child
  }
  if(filter==='teachers'){
    add('strong',r.name+' · '+r.college)
    add('p',r.date+' 提交'+(r.source?'':' · 未提供官网链接')).className='muted'
    if(r.source){
      const a=add('a','查看西财官网个人页 ↗')
      a.href=r.source
      a.target='_blank'
      a.rel='noopener noreferrer'
    }
    if(r.namesakes) add('p','已有同名教师，请核对是否为同一人 · '+r.namesakes).className='error'
    add('br','')
    action('approve','通过并新增')
    action('reject','驳回')
    return el
  }
  if(filter==='feedback'){
    add('time',r.date).className='muted'
    add('p',r.body)
    return el
  }
  const title=[r.name,r.college,r.course].join(' · ')
  add('strong',title)
  add('p',[r.date,r.score+' 分',r.grade==null?'':r.grade+'/100',r.attendance?'点名 '+r.attendance:'',
    r.exam?'考试 '+r.exam:'',r.hidden?'已隐藏':''].filter(Boolean).join(' · ')).className='muted'
  if(r.body) add('p',r.body)
  if(r.reports) add('p','举报：'+r.reports).className='error'
  function action(id,label){add('button',label).dataset.action=id}
  action(r.hidden?'show':'hide',r.hidden?'恢复展示':'隐藏')
  if(r.reports) action('dismiss','清除举报')
  action('delete','永久删除')
  return el
}
function showAnnouncement(data){
  revision=data.revision
  body.value=data.body
  $('withdraw').hidden=!data.body
  form.querySelector('[type=submit]').textContent=data.body?'保存修改':'发布公告'
  form.hidden=false
}
async function saveAnnouncement(action){
  const withdraw=action==='withdraw'
  if(withdraw && !confirm('确认撤下网站公告？')) return
  body.readOnly=true
  try{
    const data=await call('announcement',{action,revision,body:body.value})
    if(!token) return
    showAnnouncement(data)
    message.textContent=withdraw?'公告已撤下':'网站公告已更新'
  }finally{body.readOnly=false}
}
let visitRange='7'
function showVisits({total,since,days,estimated}){
  const format=n=>n==null?'—':n.toLocaleString('zh-CN')
  const display=row=>(row?.estimated?'≈ ':'')+format(row?.views)
  const sum=n=>days.slice(0,n).reduce((a,b)=>({views:a.views+b.views,estimated:a.estimated+b.estimated}),{views:0,estimated:0})
  const metrics=[['今日',days[0]],['昨日',days[1]],['近 7 天',sum(7)],['近 30 天',sum(30)]]
  const section=document.createElement('section')
  section.className='visits'
  section.innerHTML=`<div class="visit-head"><h3>累计访问 <strong>${estimated?'≈ ':''}${format(total)}</strong> 次</h3>
    <button type="button" id="refresh-visits">刷新</button></div>
    ${estimated?`<small>含历史估算 ${format(estimated)} 次，实测 ${format(total-estimated)} 次</small>`:''}
    <dl>${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${display(value)}</dd></div>`).join('')}</dl>
    <div class="visit-head"><h3>每日访问量</h3>
      <select aria-label="统计范围"><option value="7">近 7 天</option><option value="30">近 30 天</option></select></div>
    <ol></ol><p class="hint"></p>`
  const range=section.querySelector('select')
  const chart=section.querySelector('ol')
  function draw(){
    chart.replaceChildren()
    const visible=days.slice(0,Number(range.value))
    const peak=Math.max(1,...visible.map(row=>row.views))
    for(const item of visible){
      const {day,views}=item
      const row=document.createElement('li')
      const label=document.createElement('time')
      label.dateTime=day
      label.textContent=day.slice(5).replace('-','/')
      const track=document.createElement('span')
      const bar=document.createElement('i')
      bar.style.width=(100*views/peak)+'%'
      track.append(bar)
      row.append(label,track,display(item))
      chart.append(row)
    }
  }
  range.value=visitRange
  range.onchange=()=>{visitRange=range.value;draw()}
  draw()
  section.querySelector('.hint').textContent=(since?'自 '+since+' 起按北京时间统计。':'暂无访问记录。')+
    (estimated?'「≈」表示含 Cloudflare 历史估算。':'')+
    '打开或刷新网站各计一次，站内切换页面不重复计算。访问次数未按人数去重。'
  items.replaceChildren(section)
}
async function load(append=false){
  form.hidden=true
  message.textContent=''
  if(!append){items.replaceChildren();more.hidden=true}
  for(const b of tools.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
  if(filter==='visits'){
    const report=await call('visits')
    if(token) showVisits(report)
    return
  }
  if(filter==='announcement'){
    const notice=await call('announcement')
    if(token) showAnnouncement(notice)
    return
  }
  const section=['feedback','teachers'].includes(filter)?filter:'reviews'
  const params=new URLSearchParams()
  if(section==='reviews') params.set('filter',filter)
  if(append) params.set('before',items.lastElementChild.dataset.id)
  const data=await call((section==='teachers'?'teacher-requests':section)+'?'+params)
  if(!token) return
  items.append(...data[section].map(row))
  more.hidden=!data.more
  login.hidden=true
  tools.hidden=$('logout').hidden=false
  message.textContent=items.childElementCount?'':section==='teachers'?'暂无待审核的教师申请':section==='feedback'?'暂无意见投稿':'暂无符合条件的评价'
}
async function perform(task){
  if(busy) return
  busy=true
  try{await task()}catch(err){message.textContent=err.message}
  finally{busy=false}
}
form.onsubmit=e=>{
  e.preventDefault()
  perform(()=>saveAnnouncement('publish'))
}
tools.onclick=e=>perform(async()=>{
  const btn=e.target.closest('button')
  if(!btn) return
  if(btn===$('withdraw')) return saveAnnouncement('withdraw')
  if(btn.id==='refresh-visits') return load()
  if(btn===more) return load(true)
  if(btn.dataset.filter){
    filter=btn.dataset.filter
    return load()
  }
  const article=btn.closest('article'),action=btn.dataset.action
  if(!action||!article) return
  const title=article.querySelector('strong').textContent
  if(filter==='teachers'){
    if(!confirm((action==='approve'?'确认将这位教师加入公开名录':'确认驳回申请')+'？\n'+title)) return
    await call('teacher-requests',{id:Number(article.dataset.id),action})
    article.remove()
    if(!items.childElementCount) await load()
    return
  }
  if(action==='delete'&&!confirm('永久删除「'+title+'」的这条评价、评分、赞踩和举报？删除后无法恢复。')) return
  if(action==='dismiss'&&!confirm('清除这条评价收到的所有举报？')) return
  await call('reviews',{review:Number(article.dataset.id),action})
  await load()
})
$('logout').onclick=()=>{signOut();location.reload()}
window.addEventListener('pagehide',signOut)
perform(async()=>{
  const {clientId}=await call('config')
  const script=document.createElement('script')
  script.src='https://accounts.google.com/gsi/client'
  await new Promise((resolve,reject)=>{
    script.onload=resolve
    script.onerror=()=>reject(Error('无法连接 Google 登录服务，请检查网络后刷新'))
    document.head.append(script)
  })
  google.accounts.id.initialize({client_id:clientId,auto_select:false,callback:({credential})=>{
    token=credential
    perform(()=>load())
  }})
  google.accounts.id.renderButton(login,{type:'standard',size:'large',locale:'zh_CN'})
  message.textContent='请使用管理员 Google 账号登录'
})
