import { mkdirSync,writeFileSync,copyFileSync,readFileSync,readdirSync } from 'node:fs'
import { directory,sprite,assets } from './assets.js'
import { key } from '../public/identity.js'

const rows=JSON.parse(readFileSync('faculty.json','utf8'))
const seen=new Set()
const teachers=rows.map(([college,name,source,evidence],i)=>{
  const pair=JSON.stringify([key(college),key(name)])
  const valid=source===null ? /^https:\/\/[a-z0-9]+\.swufe\.edu\.cn\/[\w/]+\.htm$/.test(evidence)
    : /^https:\/\/[a-z0-9]+\.swufe\.edu\.cn\/info\/\d+\/\d+\.htm$/.test(source)
  if(!name || !college || seen.has(pair) || !valid || (source && seen.has(source)))
    throw Error('请核实名录第 '+(i+1)+' 行')
  seen.add(pair)
  if(source) seen.add(source)
  return {id:i+1,college,name,source}
})
if(teachers.length>=1000000) throw Error('教师编号超出静态名录范围')
if(!teachers.length) throw Error('名录为空')
mkdirSync('dist',{recursive:true})
const allowed=new Set([...assets,'_headers','teachers.json','icons.svg'])
for(const name of readdirSync('dist')) if(!allowed.has(name)) throw Error('构建目录含额外文件 '+name)
for(const name of assets) copyFileSync('public/'+name,'dist/'+name)
copyFileSync('public/_headers','dist/_headers')
writeFileSync('dist/icons.svg',sprite)
writeFileSync('dist/teachers.json',JSON.stringify(directory(teachers)))
// Let uniqueness checks reject conflicting IDs; skip exact matches without writes.
const quote=s=>"'"+s.replaceAll("'","''")+"'"
const sql=teachers.map(({id,name,college,source})=>{
  const values=[id,quote(name),quote(college),source?quote(source):'NULL'].join(',')
  return `INSERT INTO teachers(id,name,college,source) SELECT ${values} WHERE NOT EXISTS(SELECT 1 FROM teachers WHERE (id,name,college,source) IS (${values}));`
})
mkdirSync('.wrangler',{recursive:true})
writeFileSync('.wrangler/teachers.sql',sql.join('\n'))
console.log('已构建公开资源，教师记录数',teachers.length)
