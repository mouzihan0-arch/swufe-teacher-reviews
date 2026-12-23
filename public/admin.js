const $=id=>document.getElementById(id)
const tools=$('tools'),items=$('items'),more=$('more'),login=$('login'),message=$('message')
let token='',filter='all',busy=false

function signOut(){
  token=''
  items.replaceChildren()
  items.replaceChildren()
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
async function load(append=false){
  const feedback=filter==='feedback'
  const params=new URLSearchParams()
  if(!feedback) params.set('filter',filter)
  if(append) params.set('before',items.lastElementChild.dataset.id)
  else {items.replaceChildren();more.hidden=true}
  const data=await call((feedback?'feedback':'reviews')+'?'+params)
  if(!token) return
  items.append(...(feedback?data.feedback:data.reviews).map(row))
  more.hidden=!data.more
  for(const b of tools.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
  login.hidden=true
  tools.hidden=$('logout').hidden=false
  message.textContent=items.childElementCount?'':feedback?'暂无意见投稿':'暂无符合条件的评价'
}
async function perform(task){
  if(busy) return
  busy=true
  try{await task()}catch(err){message.textContent=err.message}
  finally{busy=false}
}
tools.onclick=e=>perform(async()=>{
  const btn=e.target.closest('button')
  if(!btn) return
  if(btn===more) return load(true)
  if(btn.dataset.filter){
    filter=btn.dataset.filter
    return load()
  }
  const article=btn.closest('article'),action=btn.dataset.action
  if(!action||!article) return
  const title=article.querySelector('strong').textContent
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
