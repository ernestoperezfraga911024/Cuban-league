"""Build a normalized season in private temporary storage. Only use explicit
Sofascore ratings. Never reverse a fantasy points award to guess a rating."""
import concurrent.futures
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import unicodedata
from lxml import html

ROOT = Path(__file__).resolve().parent.parent
FF = 'https://www.futbolfantasy.com'
CM = 'https://www.comuniate.com'
TEAMS = ['alaves','athletic-club','atletico-madrid','celta-vigo','deportivo-la-coruna',
         'elche','espanyol','fc-barcelona','getafe','levante','malaga','osasuna','racing-santander',
         'rayo-vallecano','real-betis','real-madrid','real-sociedad','sevilla','valencia','villarreal']
FF_NAMES = dict(zip(TEAMS, 'alaves athletic atletico celta deportivo elche espanyol barcelona getafe levante malaga osasuna racing rayo betis real-madrid real-sociedad sevilla valencia villarreal'.split()))
CM_NAMES = dict(FF_NAMES, **{'athletic-club':'athletic-club','rayo-vallecano':'rayo-vallecano'})
FIELDS = ['P','CA','T','TaP','C','CP','CF','FR','FC','PI','BR','Reg','PC','P%','GS']
def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))

def fetch(url, dest, limit=6000000):
    if dest.exists() and 10000 < dest.stat().st_size <= limit:
        return
    if not re.fullmatch(r'https://www\.(?:futbolfantasy|comuniate)\.com/[a-z0-9./-]+', url):
        raise ValueError('unexpected sports URL')
    time.sleep(.45)
    tmp = dest.with_suffix('.part')
    subprocess.run(['curl','--compressed','--fail','--silent','--show-error','--max-filesize',str(limit),
                    '--retry','2','--max-time','35',url,'-o',str(tmp)],check=True)
    if not 10000 < tmp.stat().st_size <= limit:
        raise ValueError('bad match response')
    tmp.replace(dest)

def fixtures(root, games):
    fetch(FF+'/laliga/calendario',root/'ffcal')
    page=html.fromstring((root/'ffcal').read_text())
    links={}
    for a in page.xpath('//a[contains(@class,"terminado") and contains(@href,"/partidos/")]'):
        m=re.fullmatch(FF+r'/partidos/(\d+)-([a-z-]+)',a.get('href'))
        day=re.search(r'Jornada\s+(\d+)',a.text_content())
        result=re.search(r'(\d+)\s*-\s*(\d+)',a.text_content())
        if m and day and result:
            links[int(day[1]),m[2]]=(a.get('href'),int(result[1]),int(result[2]))
    cm={}
    try:
        fetch(CM+'/sitemap-partidos.xml',root/'cms')
        for url,d,key in re.findall(r'(https://www.comuniate.com/partido/26/\d+/(\d+)/([a-z-]+))<',(root/'cms').read_text()):
            cm[int(d),key]=url
    except (ValueError,subprocess.SubprocessError):
        pass
    for day,home,away,at in games:
        key=FF_NAMES[home]+'-'+FF_NAMES[away]
        alt=CM_NAMES[home]+'-'+CM_NAMES[away]
        url,gf,ga=links[day,key]
        yield day,home,away,at,url,gf,ga,cm.get((day,alt)),root/url.split('/')[-1],root/('cm'+str(day)+'-'+alt)

def norm(s):
    return re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',s.lower()).encode('ascii','ignore').decode())

def slug(el):
    return el.xpath('string(.//a[contains(@href,"/jugadores/")]/@href)').split('/jugadores/')[-1].split('/')[0]

def ratings(path,side):
    if not path.is_file():return []
    doc=html.fromstring(path.read_text())
    teams=doc.xpath('//table[.//a[@class="playerName"]]')
    if len(teams)!=2:return []
    found=[]
    for a in teams[side].xpath('.//a[@class="playerName"]'):
        val=a.getparent().xpath('string(.//span[contains(@class,"hlSofa")]/strong)').strip('() ')
        found.append(({norm(a.text_content()),norm(a.get('href').split('/')[-1])},rating(val)))
    return found

def rating(value):
    if re.fullmatch(r'(?:[1-9](?:\.\d)?|10(?:\.0)?)',value):
        return float(value)
    return None

def tactical(x,y):
    if y>=80:return 'PT'
    if y>=63:return 'LT' if abs(x-50)>=28 else 'CT'
    if y>=47:return 'CA' if abs(x-50)>=31 else 'MC'
    if y>=33:return 'MP' if abs(x-50)<30 else 'EX'
    return 'EX' if abs(x-50)>=20 else 'DC'

def breakdown(row,name):
    boxes=row.xpath('.//div[@class="desg '+name+'"]')
    if len(boxes)!=1:return None
    counts={}
    for el in boxes[0].xpath('./div[@class="estadistica"]'):
        match=re.fullmatch(r'(\d+)%?\s+(.+)',(el.text or '').strip())
        if match:counts[match[2]]=int(match[1])
    return counts

def parse(game):
    day,home,away,at,url,gf,ga,cm,file,alt=game
    doc=html.fromstring(file.read_text())
    tables=doc.xpath('//table[contains(@class,"tablestats")]')
    pitch=doc.xpath('//div[@data-onceff="titular"]')
    if len(tables)!=6 or not doc.xpath('//*[contains(@class,"partido-tipo-finalizado")]') or not re.search(r'Jornada\s+'+str(day)+r'\b',doc.xpath('string(//span[@class="partido-fase"])')):
        raise ValueError('unconfirmed match '+file.name)
    coords={slug(x):(int(x.get('data-onceff-x','0%')[:-1]),int(x.get('data-onceff-y','0%')[:-1])) for x in pitch}
    data=[]
    for side,club in enumerate((home,away)):
        scores=tables[side].xpath('.//tr[@class="plegado plegable"]')
        stats=tables[2+2*side]
        titles=[c.text_content().strip() for c in stats.xpath('.//th[@class="data"]')]
        if titles[:15]!=FIELDS:raise ValueError('unexpected action fields')
        lines=stats.xpath('.//tr[td[@class="data"]]')
        if len(lines)!=len(scores) or len(lines)<11:raise ValueError('player rows missing')
        cm_rows=ratings(alt,side)
        for index,(score,line) in enumerate(zip(scores,lines)):
            link=slug(line)
            if not link:continue
            name=score.xpath('string(.//span[@class="v3-match-player-name"])').strip()
            if link!=slug(score.getnext()):
                raise ValueError('player order')
            hits=[v for names,v in cm_rows if names.intersection([norm(name),norm(link)])]
            sofa=rating(score.xpath('string(./td[@class="sofascore bold"])').strip())
            if len(hits)==1 and hits[0] is not None:sofa=hits[0]
            details=score.getnext()
            ll=breakdown(details,'laliga-fantasy')
            rpg=breakdown(details,'futbolfantasy-rpg')
            fm=breakdown(details,'futmondo-stats')
            if any(v is None for v in (ll,rpg,fm)):continue
            minutes=ll.get('Minutos jugados')
            sub=re.search(r"(\d{1,2})'",score.xpath('string(./td[@class="name"])'))
            if index>=11 and not minutes and not sofa and not sub:continue
            events=score.xpath('./td[@class="events"]//img/@alt')
            cells=[v.text_content().strip() for v in line.xpath('./td[@class="data"]')]
            fields={k:float(v) if k=='P%' else int(v) for k,v in zip(FIELDS,cells) if re.fullmatch(r'\d+(?:\.\d+)?',v)}
            metrics={k:fields[v] for k,v in dict(saves='P',target='TaP',accurate='CP',suffered='FR',fouls='FC',
                       intercepted='PI',tackles='BR',dribbles='Reg',keypasses='PC',accuracy='P%').items() if v in fields}
            if 'T' in fields and 'TaP' in fields and fields['T']>=fields['TaP']:
                metrics['offtarget']=fields['T']-fields['TaP']
            if fields and (minutes or sofa):
                # Event breakdowns list positive occurrences only. The league
                # recovery/loss events are threshold indicators, not totals.
                metrics.update(clr=rpg.get('Despejes efectivos',0),bc=fm.get('Ocasiones claras creadas',0),
                               miss=fm.get('Ocasiones claras falladas',0),steal2=rpg.get('Balones robados (sin posesión)',0),
                               rec=int(ll.get('Balones recuperados',0)>=5),lost=int(ll.get('Posesiones perdidas',0)>=8))
            role=tactical(*coords[link]) if link in coords and len(coords)==22 else None
            if role and role!='PT' and fields:metrics['saves']=0
            data.append(dict(i=int(file.name.split('-')[0]),day=day,club=club,opp=(away,home)[side],home=int(side==0),
                      go=events.count('Gol'),pen=events.count('Gol de penalti'),ast=events.count('Asistencia'),
                      own=events.count('Gol en propia meta'),expelled=int(any(e in events for e in ('Roja directa','Doble amarilla'))),
                      slug=link,name=name,star=int(index<11),role=role,sofa=sofa,minutes=minutes,**metrics,
                      gf=(gf,ga)[side],ga=(ga,gf)[side],at=at))
    return data

def collect(root,manifest,offline=False):
    games=list(fixtures(root,manifest['fixtures']))
    def one(game):
        if not offline:
            fetch(game[4],game[8])
            if game[7]:
                try:fetch(game[7],game[9])
                except (ValueError,subprocess.SubprocessError):pass
        return parse(game)
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        return [row for rows in pool.map(one,games) for row in rows]

# Feed entry. A missing provider identity can never receive a Mister target.
def identities():
    profiles=load(ROOT/'supabase/functions/official-xi-reader/profiles.json')
    pairs=[(x['club_id'],slug,x['mister_id']) for x in load(ROOT/'catalog/players.json')['players']
           if x.get('mister_id') for slug in profiles.get(x['id'],[])]
    pairs.extend((club,slug,mid) for club,slug,mid,_ in load(ROOT/'scripts/director-identities.json'))
    linked={}
    for club,slug,mid in pairs:
        if linked.setdefault((club,slug),mid)!=mid:
            raise ValueError('ambiguous profile')
    return linked

def score(cards,mid,day,opp,role):
    found=[int(v[1]) for s in cards.get(mid,'').split(',')
           if (v:=re.fullmatch(f'{day}:(-?[0-9]+){role}:{opp}',s))]
    return found[0] if len(found)==1 else None

def train(rows,manifest):
    import pandas as pd
    spec=importlib.util.spec_from_file_location('model', ROOT/'scripts/director-actions.py')
    trainer=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(trainer)
    links=identities()
    day=manifest['day']
    past={(p['day'],p['club'],p['mid']):p for p in manifest['past']}
    blocks={(p['day'],p['club']):p for p in manifest['past']}
    recent=dict(manifest['recent'])
    codes=manifest['codes']
    whitelist='minutes sofa keypasses tackles clr saves dribbles target offtarget accurate fouls suffered intercepted bc miss'.split()
    history=[]
    metrics={}
    separate={}
    seen=set()
    for row in rows:
        d,club,slug=row['day'],row['club'],row['slug']
        mid=links.get((club,slug))
        block=blocks.get((d,club))
        if not block or block['opp']!=row['opp'] or block['at']!=row['at']:
            raise ValueError('fixture mismatch')
        pid='m-'+mid if mid else 'ff-'+slug
        if (row['i'],pid) in seen:raise ValueError('duplicate appearance')
        seen.add((row['i'],pid))
        role='s' if row['star'] else 'b'
        opp=codes[row['opp']]
        points=score(manifest['cards'],mid,d,opp,role)
        record=(recent.get(d) or {}).get(mid)
        if record and record[:4]!=[codes[club],opp,points,role]:
            points=None
        if d==day:
            observed={k:row[k] for k in whitelist if row.get(k) is not None}
            if observed and record and points is not None:
                metrics[mid]=[codes[club],opp,role,observed]
            elif observed and not mid and re.fullmatch('[a-z0-9-]+',slug):
                separate[club+'/'+slug]=observed
        p=past.get((d,club,mid),{})
        eligible=bool(row['role'] and row['minutes'] and row['sofa'] and
                      all(row.get(k) is not None for k in trainer.RATES))
        history.append(dict(**row,mid=mid,id=pid,pos=p.get('pos'),base=p.get('base'),mister=points,
                            eligible=int(eligible),cut=block['cut'],bi=block['bi']))
    ratings=sum('sofa' in item[3] for item in metrics.values())
    rated_starts=sum(item[2]=='s' and 'sofa' in item[3] for item in metrics.values())
    if len({r['i'] for r in rows if r['day']==day})!=10 or rated_starts<205 or ratings<250:
        raise ValueError(f'insufficient coverage J{day}: {ratings} ratings / {rated_starts} starters')
    model=trainer.build(pd.DataFrame(history),manifest['candidates'],manifest['season']) if manifest['candidates'] else None
    print(f'J{day}: {len(metrics)} linked, {ratings} ratings, {rated_starts} rated starters, {len(separate)} pending')
    if model:
        print('Next',model['day'],'matches',model['matches'],'starts',model['starts'],'training',model['training'],'profiles',len(model['players']))
    return dict(day=day,batch=manifest['batch'],sha=manifest['sha'],season=manifest['season'],stamp=manifest['stamp'],metrics=metrics,separate=separate,model=model)

if __name__=='__main__':
    source,destination,folder=sys.argv[1:4]
    root=Path(folder)
    root.mkdir(exist_ok=True)
    manifest=load(source)
    data=collect(root,manifest)
    output=train(data,manifest)
    with open(destination,'x',encoding='utf-8') as out:
        json.dump(output,out,ensure_ascii=False,allow_nan=False,separators=(',',':'))
