import {handle} from './api.js'

export default {
  fetch(request,env){
    async function run(...statements){
      const batch=statements.map(([sql,...args])=>args.length?env.DB.prepare(sql).bind(...args):env.DB.prepare(sql))
      return (await env.DB.batch(batch)).map(result=>result.results)
    }
    return handle(request,run,{limiter:env.WRITES,admin:env})
  }
}
