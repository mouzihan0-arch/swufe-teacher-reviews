import {pinyin} from 'pinyin-pro'

export function aliasFor(name){
  const parts=pinyin(name,{type:'array',toneType:'none',surname:'head'})
  return parts.join('')+' '+parts.map(s=>s[0]).join('')
}
