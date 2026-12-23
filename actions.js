export function fail(status,message){throw Object.assign(Error(message),{status})}
export async function readBody(request){
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json') fail(415,'仅支持 JSON')
  const reader=request.body?.getReader()
  if(!reader) fail(400,'请求格式有误')
  const buf=new Uint8Array(8192)
  let size=0
  for(;;){
    const {done,value}=await reader.read()
    if(done) break
    if(size+value.length>buf.length){
      await reader.cancel()
      fail(413,'内容过长')
    }
    buf.set(value,size)
    size+=value.length
  }
  let data
  try {data=JSON.parse(new TextDecoder().decode(buf.subarray(0,size)))} catch {}
  if(!data || typeof data!=='object' || Array.isArray(data)) fail(400,'请求格式有误')
  return data
}
// The same authorization condition applies to every statement in the transaction.
export async function removeReview(run,id,receipt){
  const args=receipt===undefined?[id]:[id,receipt]
  const where=receipt===undefined?'id=?':'id=? AND author=?'
  const owns='review IN (SELECT id FROM reviews WHERE '+where+')'
  const [,,,removed]=await run(
    ['UPDATE review_sequence SET last_id=max(last_id,coalesce((SELECT id FROM reviews WHERE '+where+'),0))',...args],
    ['DELETE FROM votes WHERE '+owns,...args],
    ['DELETE FROM flags WHERE '+owns,...args],
    ['DELETE FROM reviews WHERE '+where+' RETURNING id',...args])
  if(!removed.length) fail(404,'评价不存在或删除凭据不匹配')
  return {ok:true}
}
