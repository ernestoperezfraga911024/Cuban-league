// Public sports data. "Mi plantilla" joins the current market in this browser only.
(()=>{
  'use strict';
  const node=(tag,cls='',text='')=>{
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
  };
  const date=s=>new Date(s).toLocaleString('es-US',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
  const choice=()=>window.CubanLeagueViewer?.getChoice()?.participantId;
  let cached;
  function get(day){
    if(!cached||cached.day!==day||Date.now()-cached.at>60000){
      cached={day,at:Date.now(),promise:import('./director/suspensions.mjs?v=330').then(m=>m.forMatchday(day)).catch(()=>null)};
    }
    return cached.promise;
  }
  function marker(row){
    const yellow=row.status==='one_away';
    const mark=node('span','cl-card '+(yellow?'cl-four':row.reason==='Acumulación de tarjetas'?'cl-five':'cl-red'),yellow?'4':row.reason==='Acumulación de tarjetas'?'5':'');
    const label=yellow?'4 amarillas · A una de la suspensión':'Sancionado · '+row.reason;
    mark.setAttribute('role','img');mark.setAttribute('aria-label',label);mark.title=label;return mark;
  }
  const link=(text,url)=>{
    const n=node('a','',text);n.href=url;n.target='_blank';n.rel='noopener noreferrer';return n;
  };
  function record(r,feed,catalog,all){
    const p=catalog.playersById.get(r.player_id);
    const name=p?.displayName||r.player_id;
    const club=id=>catalog.clubsById?.get(id)?.name||id;
    const li=node('li','cl-entry'),avatar=node('span','cl-avatar');
    avatar.append(window.CubanForecastPitch.portrait({id:r.player_id,name},catalog),marker(r));
    const info=node('div','cl-info');
    info.append(node('b','',name));
    if(all)info.append(node('small','cl-team',club(r.team)));
    const warned=r.status==='one_away',total=r.total,part=r.servedIncludingThis;
    const step=Number.isInteger(total)&&total>0&&Number.isInteger(part)&&part>0&&part<=total;
    const reason=warned?'4 de 5 amarillas':r.reason+(step&&total>1?' · '+part+'/'+total:'');
    info.append(node('span','cl-reason',reason));
    if(Array.isArray(r.days))info.append(node('small','cl-dates','Ciclo '+r.cycle+' · '+r.days.map(d=>'J'+d).join(' · ')));
    if(Number.isInteger(r.leagueTotal))info.append(node('small','cl-dates','LaLiga · '+r.leagueTotal+' amarillas en la temporada'));
    const next=feed.next?.[r.team]?.[warned?0:step?total-part:0];
    const single=['Acumulación de tarjetas','Doble amarilla'].includes(r.reason);
    if(next&&(warned||step||single)){
      info.append(node('small','cl-follow',(warned?'Si ve otra, en riesgo ':'Regreso previsto · ')+'J'+next.day+' vs. '+club(next.opponent)));
    }else if(!warned)info.append(node('small','cl-follow',step?'Regreso pendiente de calendario':'Regreso por confirmar'));
    if(Number.isInteger(r.officialDay)&&r.officialDay>0&&r.officialDay<=38)info.append(link('Resolución RFEF · J'+r.officialDay,'https://rfef.es/sites/default/files/sanciones/Primera_Division_J'+r.officialDay+'.pdf'));
    li.append(avatar,info);return li;
  }
  function mount(host,shell,p,catalog,history=false,load=get){
    const day=p.matchday;
    let revision=0,mode='club';
    host.replaceChildren(node('p','cl-empty','Consultando la disciplina de la J'+day+'…'));
    return load(day).then(feed=>{
      if(!feed||feed.day!==day||!catalog?.playersById){
        host.replaceChildren(node('p','cl-empty','Sin datos verificados para la J'+day+'.'));return;
      }
      const confirmed=feed.rows,watch=feed.warnings||[],all=[...confirmed,...watch];
      const map=new Map([...watch,...confirmed].filter(r=>r.team===p.team).map(r=>[r.player_id,r]));
      if(!history)for(const button of shell.querySelectorAll('[data-player-id]')){
        const r=map.get(button.dataset.playerId);
        if(!r||button.querySelector('.cl-card'))continue;
        const mark=marker(r);
        button.append(mark);
        button.setAttribute('aria-label',(button.getAttribute('aria-label')||'')+' · '+mark.title);
      }
      const nav=node('div','cl-filters'),body=node('div','cl-rows'),foot=node('div','cl-foot');
      nav.setAttribute('role','group');nav.setAttribute('aria-label','Filtrar disciplina');
      const label=catalog.clubsById?.get(p.team)?.name||'Equipo';
      const title=node('div','cl-dtitle');title.append(node('strong','','Disciplina'),node('span','','J'+day));
      body.setAttribute('aria-live','polite');
      const filters=[['club',label],['all','Todos'],['bans','Sancionados'],['warnings','Apercibidos']];
      if(!history)filters.push(['mine','Mi plantilla']);
      async function select(key){
        const seq=++revision;mode=key;
        for(const el of nav.children)el.setAttribute('aria-pressed',String(key===el.dataset.filter));
        body.replaceChildren();
        let rows=all;
        if(key==='club')rows=rows.filter(r=>r.team===p.team);
        if(key==='mine'){
          const id=choice();
          if(!Number.isInteger(id)||id<1||id>19){body.append(node('p','cl-empty','Selecciona tu perfil de la liga para ver tu plantilla.'));return;}
          body.append(node('p','cl-empty','Comprobando tu plantilla…'));
          try{
            const m=await window.CubanLeagueMarket.read();
            if(seq!==revision)return;
            if(choice()!==id)return select('mine');
            const owners=m.managers.filter(x=>x.participantId===id);
            if(owners.length!==1||!owners[0].id)throw Error();
            const ids=new Set(m.players.filter(x=>x.ownerId===owners[0].id).map(x=>String(x.id)));
            if(!ids.size)throw Error();
            rows=rows.filter(r=>ids.has(String(catalog.playersById.get(r.player_id)?.misterId)));
            body.replaceChildren();
          }catch{if(seq===revision)body.replaceChildren(node('p','cl-empty','Plantilla sin verificar. Vuelve a intentarlo.'));return;}
        }
        for(const [status,text] of [['suspended','Sancionados'],['one_away','Apercibidos']]){
          const yellow=status==='one_away';
          if(key===(yellow?'bans':'warnings'))continue;
          const selected=rows.filter(r=>r.status===status);
          const pending=yellow&&!feed.warnings;
          const unresolved=(yellow?feed.warningsUnmatched:feed.unmatched)||[];
          const hasPending=unresolved.some(ref=>key!=='club'||ref.startsWith(p.team+'/'));
          const h=node('h4',yellow?'cl-yellow-title':'cl-red-title',text);
          h.append(node('span','',pending?'—':String(selected.length)));
          body.append(h);
          if(yellow&&feed.warningsPending)body.append(node('p','cl-empty',pending?'Lectura pendiente.':'Última lista verificada · '+date(feed.warningsAt)+' Miami. Revisión pendiente.'));
          if(hasPending)body.append(node('p','cl-empty','Lista parcial · Hay jugadores pendientes de identificar. Solo se muestran los confirmados.'));
          if(!selected.length){
            if(hasPending)continue;
            if(!pending)body.append(node('p','cl-empty','Sin '+text.toLowerCase()+' en esta selección.'));
            else if(!feed.warningsPending)body.append(node('p','cl-empty','Pendiente de verificar.'));
            continue;
          }
          const list=node('ul','cl-list');
          for(const row of selected)list.append(record(row,feed,catalog,key!=='club'));
          body.append(list);
        }
      }
      for(const [k,v] of filters){
        const b=node('button','',v);b.type='button';b.dataset.filter=k;
        b.addEventListener('click',()=>select(k));nav.append(b);
      }
      foot.append(node('small','','Lectura del '+date(feed.at)+' · Miami'),
        link('Sanciones','https://www.futbolfantasy.com/laliga/sancionados/'+day),
        link('Apercibidos actuales','https://www.futbolfantasy.com/laliga/apercibidos'),
        link('Recursos y acuerdos','https://rfef.es/es/federacion/normativas-y-circulares/sanciones'));
      if(/^Comite_de_Apelacion_\d{8}\.pdf$/.test(feed.appeal))foot.append(link('Apelaciones · J'+(day-1),'https://rfef.es/sites/default/files/sanciones/'+feed.appeal));
      host.replaceChildren(title,nav,body,foot);
      host.addEventListener('cl-reset',()=>{if(mode==='mine')select('club');});
      return select('club');
    }).catch(()=>host.replaceChildren(node('p','cl-empty','No se pudo verificar la disciplina de esta jornada.')));
  }
  window.addEventListener('cuban-viewer-change',()=>document.querySelectorAll('.cl-discipline').forEach(h=>h.dispatchEvent(new Event('cl-reset'))));
  window.CubanDiscipline={mount,marker};
})();
