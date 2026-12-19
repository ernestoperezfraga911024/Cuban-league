'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom'),fs=require('node:fs'),vm=require('node:vm');
const {mountAlerts}=require('../director/push-panel.mjs');
const {kinds}=require('../director/alerts.mjs');

for(const peer of [false,true])test((peer?'league':'private')+' opt-in only, nine controls, permission on tap, one test, settings and unsubscribe',async t=>{
  const {window:w}=new JSDOM('<section><div class="dd-head"></div></section>');
  const doc=w.document,panel=doc.querySelector('section'),life=new w.AbortController();
  const requests=[];let permissions=0,removed=0;
  const subscription={endpoint:'https://web.push.apple.com/device',toJSON(){return {endpoint:this.endpoint};},
    unsubscribe:async()=>{removed++;return true;}};
  const manager={getSubscription:async()=>null,subscribe:async args=>{
    assert.equal(args.userVisibleOnly,true);assert.equal(args.applicationServerKey.length,65);return subscription;
  }};
  const globals={
    document:doc,window:w,navigator:{userAgent:'iPhone',standalone:true,serviceWorker:{ready:Promise.resolve({pushManager:manager})}},
    Notification:w.Notification={permission:'default',requestPermission:async()=>{permissions++;return 'granted';}},
    PushManager:w.PushManager=class{},
    AbortSignal:{any:()=>undefined,timeout:()=>undefined},
    fetch:async(url,init)=>{
      const body=JSON.parse(init.body);requests.push(body);
      assert.equal(init.headers.Authorization,peer?undefined:'Bearer private');
      assert.equal(url,'https://api.test/functions/v1/'+(peer?'director-league-push':'director-push'));
      assert.equal(init.credentials,'omit');
      return Response.json(body.action==='status'?{publicKey:'A'.repeat(87),active:false,enabled:kinds}:{ok:true,projected:true});
    }
  };
  for(const [key,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  }
  t.after(()=>w.close());
  const wait=()=>new Promise(resolve=>setTimeout(resolve,12));
  const button=name=>[...doc.querySelectorAll('button')].find(b=>b.textContent===name);
  mountAlerts(panel,life.signal,{auth:{getSession:async()=>({data:{session:{access_token:'private'}}})}},
    {url:'https://api.test',publishableKey:'public'},peer?{id:2,name:'Azul'}:undefined);
  assert.equal(requests.length,0);
  doc.querySelector('details').open=true;await wait();
  assert.equal(doc.querySelectorAll('input:checked').length,9);
  if(peer){
    assert.equal(requests[0].id,2);
    const input=doc.querySelector('.dd-limit input');
    input.value='-7';
    button('Activar en este teléfono').click();await wait();
    assert.equal(requests.length,1);
    input.value='4,5';
  }else assert.equal(requests[0].marketSettings,true);
  assert.equal(permissions,0);
  button('Activar en este teléfono').click();
  assert.equal(permissions,1);
  await wait();assert.deepEqual(requests[1].enabled,kinds);
  if(peer)assert.equal(requests[1].limit,4500000);
  doc.querySelector('input').click();doc.querySelector('[value="protect"]').click();
  button('Guardar cambios').click();await wait();
  assert.deepEqual(requests[2].enabled,kinds.slice(1).filter(k=>k!=='protect'));
  button('Enviar prueba').click();await wait();
  button('Desactivar avisos').click();await wait();
  assert.deepEqual(requests.map(r=>r.action),['status','activate','settings','test','disable']);
  if(peer)assert.ok(requests.every(r=>r.id===2&&!r.endpoint&&!r.marketSettings));
  assert.equal(removed,1);
  life.abort();assert.equal(doc.querySelector('details'),null);
});
test('worker displays the received notice and opens only the trusted Director route',async()=>{
  const listeners={},scope='https://example.org/Cuban-league/';
  let shown,opened,pending;
  const self={addEventListener:(key,fn)=>listeners[key]=fn,registration:{scope,showNotification:async(title,info)=>{shown={title,info};}},
    clients:{matchAll:async()=>[],openWindow:async url=>{opened=url;}}};
  vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{self,URL});
  const waitUntil=p=>{pending=p;};
  listeners.push({data:{json:()=>({title:'Cuban League',body:'Nuevo capitán',url:'https://example.com'})},waitUntil});
  await pending;
  assert.equal(shown.info.body,'Nuevo capitán');
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.equal(opened,scope+'?notice=director');
  let focused=false,messaged;
  self.clients.matchAll=async()=>[{url:scope,focus:async()=>{focused=true;},postMessage:m=>{messaged=m;}}];
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.equal(focused,true);assert.equal(messaged,'cl-open-director');
  listeners.push({data:{json:()=>({market:true,url:'https://example.com'})},waitUntil});await pending;
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.equal(messaged,'cl-open-director-market');
  self.clients.matchAll=async()=>[];
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.equal(opened,scope+'?notice=director-market');
  listeners.push({data:{json:()=>({market:true,participant:19,url:'https://example.com'})},waitUntil});await pending;
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.equal(opened,scope+'?notice=director-market&team=19');
  self.clients.matchAll=async()=>[{url:scope,focus:async()=>{},postMessage:m=>{messaged=m;}}];
  listeners.notificationclick({notification:{data:shown.info.data,close(){}},waitUntil});await pending;
  assert.deepEqual({...messaged},{type:'cl-open-league-director',participant:19,market:true});
});
