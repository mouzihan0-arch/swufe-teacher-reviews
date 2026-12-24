import {pinyin} from 'pinyin-pro'

export const assets=['index.html','app.js','admin.js','identity.js','style.css','icons.svg']

export function aliasFor(name){
  const parts=pinyin(name,{type:'array',toneType:'none',surname:'head'})
  return parts.join('')+' '+parts.map(s=>s[0]).join('')
}

export function directory(rows){
  return rows.map(t=>({...t,alias:aliasFor(t.name)}))
}
