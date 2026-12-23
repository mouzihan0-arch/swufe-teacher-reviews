import { readFileSync } from 'node:fs'
import { pinyin } from 'pinyin-pro'

export function directory(rows) {
  return rows.map(t=>{
    const parts=pinyin(t.name,{type:'array',toneType:'none',surname:'head'})
    return {...t,alias:parts.join('')+' '+parts.map(s=>s[0]).join('')}
  })
}

const icons='pen-line chevron-down x thumbs-up thumbs-down flag arrow-left arrow-right'.split(' ')
export const sprite='<svg xmlns="http://www.w3.org/2000/svg">'+icons.map(name=>{
  const svg=readFileSync('node_modules/lucide-static/icons/'+name+'.svg','utf8')
  return '<symbol id="'+name+'" viewBox="0 0 24 24">'+svg.match(/<svg[^>]*>([\s\S]+)<\/svg>/)[1]+'</symbol>'
}).join('')+'</svg>'
export const assets=['index.html','app.js','admin.js','identity.js','style.css']
