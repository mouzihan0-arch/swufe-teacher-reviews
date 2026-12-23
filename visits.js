const dayMs=86400000
const dateAt=now=>new Date(now+8*3600000).toISOString().slice(0,10)

export async function countVisit(run,now){
  await run([`INSERT INTO daily_visits(day,views) VALUES(?,1)
    ON CONFLICT(day) DO UPDATE SET views=views+1`,dateAt(now)])
}

export async function visitReport(run,now=Date.now()){
  const today=dateAt(now)
  const [[summary],rows]=await run(
    ['SELECT min(day) AS since,coalesce(sum(views),0) AS total,coalesce(sum(estimated),0) AS estimated FROM visit_totals WHERE day<=?',today],
    ['SELECT day,views,estimated FROM visit_totals WHERE day BETWEEN ? AND ?',dateAt(now-29*dayMs),today])
  const counts=new Map(rows.map(row=>[row.day,row]))
  const days=[]
  for(let i=0;i<30;i++){
    const day=dateAt(now-i*dayMs)
    if(i && (!summary.since || day<summary.since)) break
    days.push(counts.get(day)??{day,views:0,estimated:0})
  }
  return {...summary,days}
}
