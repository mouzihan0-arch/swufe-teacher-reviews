import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {database} from './db.js'
import {handle} from './api.js'
import {assets,directory,sprite} from './scripts/assets.js'

const formats={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'}
export function makeServer(db,mode,clock=Date.now){
  const teachers=JSON.stringify(directory(db.prepare('SELECT id,name,college,source FROM teachers WHERE id<1000000 ORDER BY id').all()))
  const run=(...statements)=>{
    if(statements.length===1){
      const [[sql,...args]]=statements
      return [db.prepare(sql).all(...args)]
    }
    db.exec('BEGIN IMMEDIATE')
    try{
      const rows=statements.map(([sql,...args])=>db.prepare(sql).all(...args))
      db.exec('COMMIT')
      return rows
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  return createServer(async(req,res)=>{
    try{
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
      res.setHeader('Referrer-Policy','no-referrer')
      const url=new URL(req.url,'http://'+req.headers.host)
      const file=url.pathname.slice(1)||'index.html'
      if(req.method==='GET'){
        if(file==='teachers.json'){
          res.setHeader('Content-Type','application/json')
          return res.end(teachers)
        }
        if(file==='icons.svg'||assets.includes(file)){
          res.setHeader('Content-Type',formats[file.split('.').pop()])
          return res.end(file==='icons.svg'?sprite:readFileSync('public/'+file))
        }
      }
      const init={method:req.method,headers:req.headers}
      if(req.method==='POST') Object.assign(init,{body:req,duplex:'half'})
      const response=await handle(new Request(url,init),run,{mode,now:clock(),admin:process.env})
      res.writeHead(response.status,Object.fromEntries(response.headers))
      res.end(await response.text())
    }catch{res.writeHead(400);res.end()}
  })
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const mode=process.env.SITE_MODE||'live'
  const port=Number(process.env.PORT||3000)
  makeServer(database(mode),mode).listen(port,'127.0.0.1',()=>console.log(mode+' http://127.0.0.1:'+port))
}
