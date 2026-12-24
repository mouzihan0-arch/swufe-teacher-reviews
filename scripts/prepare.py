"""Stage unique college/name pairs for review, holding out conflicts."""
import json
from pathlib import Path
import unicodedata
import re

def key(s):
    return ''.join(unicodedata.normalize('NFKC',s).casefold().split())

index = {}
for item in json.loads(Path('output/candidates.json').read_text(encoding='utf8')):
    if item['errors']:
        raise ValueError((item['college'],item['errors']))
    for name,links in item['profiles'].items():
        c=item['college']
        name=' '.join(name.split())
        pair=(key(c),key(name))
        entry=index.setdefault(pair,[c,name, set()])
        for link in links:
            if not re.fullmatch(r'https://[a-z0-9]+\.swufe\.edu\.cn/info/\d+/\d+\.htm',link):
                raise ValueError('非预期教师主页：'+link)
            entry[2].add(link)
rows=[]
pending=[]
for college,name,links in index.values():
    if len(links)>1:
        pending.append([college,name,sorted(links)])
    else:
        rows.append([college,name,next(iter(links))])
# Teacher IDs are one-based positions. Never renumber records on a fresh crawl.
old=json.loads(Path('faculty.json').read_text(encoding='utf8'))
# Manually verified staff may not appear on the lists covered by the crawler.
existing={(key(row[0]),key(row[1])):row[2] for row in old}
for c,n,link in rows:
    pair=(key(c),key(n))
    if pair not in existing:
        old.append([c,n,link])
    elif existing[pair]!=link:
        raise ValueError(f'{c} {n} 主页有变，请核对 output/candidates.json。不会替换或重排已有档案。')
rows=old
for fn,data in [('faculty',rows),('conflicts',pending)]:
    Path('output',fn+'.json').write_text('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False) for r in data)+'\n]\n',encoding='utf8')
print(len(rows),'ready,',len(pending),'held for review')
