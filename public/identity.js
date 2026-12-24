export function clean(value) {
  return typeof value==='string'?value.normalize('NFKC').replace(/\p{Cf}/gu,'').trim().replace(/\s+/gu,' '):''
}
export function key(value) {
  return clean(value).toLowerCase().replace(/\s+/gu,'')
}
export function teacherIdentity(name,college){
  const normalize=s=>clean(s).replace(/\p{Default_Ignorable_Code_Point}/gu,'').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'')
  name=normalize(name)
  college=normalize(college)
  if(college==='马克思主义学院') college='马克思主义学院 中共党史党建学院'
  return {name,college}
}
export function hasComment(value) {
  return typeof value==='string' && /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value)
}
export const courseLimit=6
export function courseError(value) {
  if([...value].length>courseLimit) return `课程名称不能超过 ${courseLimit} 个字`
  if(!/[\p{L}\p{N}]/u.test(value) || /[|<>\p{Cc}]/u.test(value)) return '请填写有效的课程名称'
  return ''
}

// Receipt stays server-side. Each public hint is scoped to a single review ID.
async function digest(fields) {
  const bytes=new TextEncoder().encode(JSON.stringify(fields))
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
export function receiptFor(action,scope,proof) {
  return digest([action,...scope,proof])
}
export function reviewHint(id,receipt) {
  return digest(['review-owner-v1',id,receipt])
}

function searchKey(value){
  return key(value).replaceAll('ü','v')
}

function setStats(teacher,row){
  teacher.courses=row?.courses ? JSON.parse(row.courses) : []
  teacher.score=row?.score??null
  teacher.total=row?.total??0
  teacher.comments=row?.comments??0
  teacher.rollCallPct=row?.rollCallPct??null
  teacher.closedBookPct=row?.closedBookPct??null
}

// All indexes point at the same teacher objects. Only their stats change after a write.
export function createCatalog(directory,stats){
  const compare=new Intl.Collator('zh').compare
  const teachers=directory.map(t=>({...t})).sort((a,b)=>compare(a.name,b.name))
  const byId=new Map(), byName=new Map()
  const initial=new Map(stats.map(row=>[row.id,row]))
  for(const teacher of teachers){
    const {id,name,alias}=teacher
    setStats(teacher,initial.get(id))
    byId.set(id,teacher)
    const names=[name]
    if(alias && /^\p{Script=Han}+$/u.test(name)) names.push(...alias.split(' '))
    for(const term of new Set(names.map(searchKey))){
      if(!term) continue
      if(!byName.has(term)) byName.set(term,[])
      byName.get(term).push(teacher)
    }
  }
  return {
    colleges:[...new Set(teachers.map(t=>t.college))],
    find:id=>byId.get(Number(id)),
    search(query,college){
      const term=searchKey(query)
      const matches=term ? byName.get(term)??[] : teachers
      return college ? matches.filter(t=>t.college===college) : matches
    },
    update(id,rows){
      // Deleting the last public review returns no row and clears every statistic.
      setStats(byId.get(id),rows.find(row=>row.id===id))
    }
  }
}
