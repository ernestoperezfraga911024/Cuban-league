import {kinds} from './alerts.mjs';

export function preferences(value){
  return Array.isArray(value)&&value.length>0&&value.length<=kinds.length&&
    value.every(k=>kinds.includes(k))&&new Set(value).size===value.length;
}
// This server can only target real Web Push services. Never follow a redirect.
export function subscription(value){
  try{
    const url=new URL(value.endpoint);
    const {p256dh,auth}=value.keys;
    if(!['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com'].includes(url.hostname)||
       url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
       url.pathname.length<6||url.href.length>3000||url.href!==value.endpoint||
       typeof auth!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(auth)||
       typeof p256dh!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(p256dh))return null;
    return {endpoint:url.href,keys:{p256dh,auth}};
  }catch{return null;}
}
