import {handle} from './api.js'

export default {
  fetch(request,env,ctx){
    // Google Sign-In is registered on the original admin origin.
    const {hostname,pathname}=new URL(request.url)
    if(request.method==='GET' && hostname==='swufecjp.online' && (pathname==='/admin'||pathname==='/admin/'))
      return Response.redirect('https://swufe-teacher-reviews.swufe-teacher-reviews.workers.dev/admin',302)
    async function run(...statements){
      const batch=statements.map(([sql,...args])=>args.length?env.DB.prepare(sql).bind(...args):env.DB.prepare(sql))
      return (await env.DB.batch(batch)).map(result=>result.results)
    }
    return handle(request,run,{limiter:env.WRITES,admin:env,ctx})
  }
}
