"""Collect name and official profile URL only from SWUFE public faculty lists."""
import collections
import concurrent.futures
import json
import pathlib
import re
import time
import urllib.parse as url
import requests
from bs4 import BeautifulSoup

# host, college, directory, list filenames (not administrative or retired staff)
SOURCES = """
jinrong 金融学院 szdw/szdw2 jrx bxyjsx zqyqhx jrgcx jrkjx
kj 会计学院 szyj/sztd js fjs js1
econ 经济学院 szdw1 zrjs
gs 工商管理学院 szll zrjs
stat 统计与数据科学学院 ac57/szdw zrjs
math 数学学院 szdw js fjs js1
lawschool 法学院 szll zzjs
spft 财政税务学院 szdw qyjs
sib 国际商学院 szdw bdyjs fjs js
it 计算机与人工智能学院 szdw zg fg zj
jmwy 外国语学院 szll/zrjs dxwyx yyx swyyx xbyyx
spa 公共管理学院 jsdw js fjs js1
gk 管理科学与工程学院 szll js fjs js1
mks 马克思主义学院_中共党史党建学院 szdw js1 fjs js
rwxy 人文与艺术学院 szdw/zrjs hyywxx xwx szmtysx jjzxyjs ysjyzx
tyxy 体育学院 sztd js fjs jsyzj
riem 经济与管理研究院 sztd js_yjy fjs_fyjy zljs_js
icfs 中国金融研究院 szdw/zzjs1 zgtsjrllcxyjzx jraqyfzyjzx bxyjzx zbscyjzx
zgxbjjyjy 中国西部经济研究院 szdw js_yjy_ fjs_fyjy_ js_zlyjy_
sfy 社会发展研究院 . szdw1
dids 特拉华数据科学学院 jzyg/xueyuanjiaoshi/xk qb
ixetr 习近平经济思想研究院 szdw szdw
""".strip().splitlines()

def load_page(host,path):
    root='https://'+host+'.swufe.edu.cn/'
    address=url.urljoin(root,path)
    if not address.startswith(root):
        raise ValueError(address)
    cache=pathlib.Path('output',host+'_'+re.sub(r'\W','_',path)+'.html')
    if not cache.exists():
        for n in range(3):
            try:
                time.sleep(0.65+n)
                r=requests.get(address,timeout=12,allow_redirects=False)
                r.raise_for_status()
                if r.is_redirect:
                    raise ValueError('师资页面已重定向，请核对新地址')
                cache.write_bytes(r.content)
                break
            except requests.RequestException:
                if n==2: raise
    return BeautifulSoup(cache.read_bytes().decode('utf-8',errors='replace'),'html.parser')

def teacher_name(host,anchor):
    text=anchor.get_text(' ',strip=True).replace('\u200b','')
    if host=='spft':
        return text.split()[0] if re.search(r' (副?教授|讲师|助理研究员)$',text) else ''
    if not text or text in ('人才招聘','查看详情','详情','详细信息','更多','查看详情 +'):
        return ''
    if host=='dids':
        m=re.search('姓名\\s*[:：]\\s*(.+?)\\s*职称',text)
        return m[1].strip() if m else ''
    if host in ('kj','spa','math','rwxy','icfs','mks'):
        text=next(anchor.stripped_strings,'').split('Time')[0]
    text=re.split('[（(]',text)[0].strip()
    if not re.search('[a-zA-Z]',text):
        text=re.sub(r'\s+','',text)
    return text

def collect(line):
    host,college,directory,*files=line.split()
    college=college.replace('_',' ')
    root='https://'+host+'.swufe.edu.cn/'
    found=collections.defaultdict(set)
    errors=[]
    seen=set()
    for file in files:
        path=url.urljoin(directory+'/',file+'.htm')
        while path and path not in seen and len(seen)<60:
            seen.add(path)
            try:
                doc=load_page(host,path)
            except Exception as exc:
                errors.append([path,type(exc).__name__])
                break
            count=0
            nxt=''
            for anchor in doc.select('a[href]'):
                href=url.urljoin(root+path,anchor['href'])
                if anchor.get_text(strip=True) in ('下页','下一页') and href.startswith(root):
                    nxt=href[len(root):]
                match=re.fullmatch(re.escape(root)+r'info/(\d+)/\d+\.htm',href)
                if not match: continue
                if host=='econ' and match[1] in ('1025','1481'):continue
                if host=='sfy' and match[1] in ('1455','1061'):continue
                name=teacher_name(host,anchor)
                if re.fullmatch(r'[\u3400-\u9fff·]{2,5}|[A-Za-z][A-Za-z .-]{2,45}',name):
                    found[name].add(href)
                    count+=1
            if not count: errors.append([path,'no matches'])
            if nxt and (nxt in seen or len(seen)>=60):
                errors.append([nxt,'unexpected pagination'])
            path=nxt
    return dict(college=college,profiles={n:sorted(links) for n,links in found.items()},errors=errors)

if __name__=='__main__':
    pathlib.Path('output').mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        result=list(pool.map(collect,SOURCES))
    for row in result:
        print(row['college'],len(row['profiles']),row['errors'])
    pathlib.Path('output/candidates.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
