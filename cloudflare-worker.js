import { DurableObject } from "cloudflare:workers";

const SHARD_COUNT = 16;
const PAGE_SIZE = 30;
const MAX_MSG_LEN = 2000;
const MAX_IMG_LEN = 950000;
const MAX_AVATAR_LEN = 300000;
const RATE_LIMIT = 8;
const ALLOWED_ORIGINS = new Set(["https://glasschat-d99.pages.dev"]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://glasschat-d99.pages.dev",
  "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};
function json(data, status=200, extra={}) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type":"application/json; charset=utf-8", ...extra } });
}
function text(value, status=200, extra={}) {
  return new Response(value, { status, headers: { ...corsHeaders, "Content-Type":"text/plain; charset=utf-8", ...extra } });
}
function cleanString(value, max=2000) {
  return String(value ?? "").replace(/</g,"&lt;").replace(/>/g,"&gt;").trim().slice(0,max);
}
function cleanCode(value) { return String(value ?? "").replace(/\D/g,"").slice(0,4); }
function validAvatar(value) { return typeof value==="string" && value.startsWith("data:image") && value.length<MAX_AVATAR_LEN ? value : null; }
function randomId() { return crypto.randomUUID().replace(/-/g,"").slice(0,22); }
function identityKey(name,code) { return String(name||"").toLowerCase()+"#"+code; }
function roomSlug(value) { return String(value||"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,30)||"room"; }
function parseJson(value, fallback) { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } }
function publicMessage(row, sessionId=null) {
  const reactions = parseJson(row.reactions, {});
  return {
    id: row.id, user: row.user_name, avatar: row.avatar || null, profileId: row.profile_id || null,
    socketId: sessionId || row.socket_id || null, roomId: row.room_id, ts: row.ts,
    text: row.text || "", image: row.image || null, edited: !!row.edited, deleted: !!row.deleted,
    replyTo: parseJson(row.reply_to, null), seenBy: parseJson(row.seen_by, []),
    reactions: Object.entries(reactions).map(([emoji,users])=>({emoji,users}))
  };
}
function compactDeviceMessage(message={}) {
  return {
    id: message.id || "",
    user: message.user || message.user_name || "Someone",
    roomId: message.roomId || message.room_id || "general",
    ts: Number(message.ts) || 0,
    text: message.text || (message.image ? "Shared an image" : ""),
    deleted: !!message.deleted
  };
}
function isPublicIPv4(ip){
 const p=ip.split(".").map(Number);if(p.length!==4||p.some(n=>!Number.isInteger(n)||n<0||n>255))return false;
 const [a,b,c]=p;
 if(a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===168||b===0||b===2))||(a===100&&b>=64&&b<=127)||(a===198&&(b===18||b===19||b===51))||(a===203&&b===0&&c===113))return false;
 return true;
}
function isPublicIPv6(ip){
 const v=ip.toLowerCase();
 if(v==="::"||v==="::1"||v.startsWith("fc")||v.startsWith("fd")||v.startsWith("fe8")||v.startsWith("fe9")||v.startsWith("fea")||v.startsWith("feb")||v.startsWith("ff")||v.startsWith("2001:db8"))return false;
 const mapped=v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
 if(mapped)return isPublicIPv4(mapped[1]);
 return v.includes(":");
}
async function dnsAnswers(host,type){
 try{
  const endpoint="https://cloudflare-dns.com/dns-query?name="+encodeURIComponent(host)+"&type="+type;
  const response=await fetch(endpoint,{headers:{Accept:"application/dns-json"},signal:AbortSignal.timeout(2500)});
  if(!response.ok)return [];
  const data=await response.json();
  if(data.Status!==0)return [];
  return (data.Answer||[]).filter(x=>x.type===type).map(x=>String(x.data||""));
 }catch{return [];}
}
async function isSafePreviewUrl(raw){
 let u;try{u=new URL(raw);}catch{return false;}
 if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return false;
 const h=u.hostname.toLowerCase().replace(/^\[|\]$/g,"");
 if(!h||h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal")||h.endsWith(".lan")||h.endsWith(".home")||h.endsWith(".test")||!h.includes("."))return false;
 if(h.includes(":")||/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h))return false;
 const [a,aaaa]=await Promise.all([dnsAnswers(h,1),dnsAnswers(h,28)]);
 const ips=[...a,...aaaa];if(!ips.length)return false;
 return ips.every(ip=>ip.includes(":")?isPublicIPv6(ip):isPublicIPv4(ip));
}
function extractMeta(html,key){
 const tags=html.match(/<meta\b[^>]*>/gi)||[];
 for(const tag of tags){
  const n=tag.match(/(?:property|name)\s*=\s*([\'"])(.*?)\1/i),c=tag.match(/content\s*=\s*([\'"])(.*?)\1/i);
  if(n&&c&&n[2].toLowerCase()===key.toLowerCase())return c[2];
 }return null;
}
const previewCache=new Map();
async function fetchLinkPreview(raw,depth=0){
 if(previewCache.has(raw))return previewCache.get(raw);if(depth>3||!(await isSafePreviewUrl(raw)))return null;
 try{
  const response=await fetch(raw,{redirect:"manual",signal:AbortSignal.timeout(4000),headers:{"User-Agent":"Mozilla/5.0 GlassChatPreview/1.0","Accept":"text/html,application/xhtml+xml"}});
  if(response.status>=300&&response.status<400){const loc=response.headers.get("location");if(!loc)return null;return fetchLinkPreview(new URL(loc,raw).toString(),depth+1);}
  if(!response.ok||!response.body||!(response.headers.get("content-type")||"").toLowerCase().includes("text/html"))return null;
  const reader=response.body.getReader(),chunks=[];let size=0;
  while(true){const part=await reader.read();if(part.done)break;const remain=500000-size;if(remain<=0){await reader.cancel();break;}const take=part.value.byteLength>remain?part.value.slice(0,remain):part.value;chunks.push(take);size+=take.byteLength;if(size>=500000){await reader.cancel();break;}}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const html=new TextDecoder("utf-8").decode(bytes),parsed=new URL(raw);
  const title=extractMeta(html,"og:title")||(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]||parsed.hostname;
  const desc=extractMeta(html,"og:description")||extractMeta(html,"description")||"";let image=extractMeta(html,"og:image")||null;
  if(image){try{image=new URL(image,raw).toString();if(!(await isSafePreviewUrl(image)))image=null;}catch{image=null;}}
  const clean=v=>String(v||"").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&quot;/g,String.fromCharCode(34)).replace(/&#39;|&apos;/g,String.fromCharCode(39)).replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/\s+/g," ").trim().slice(0,500);
  const preview={url:raw,title:clean(title)||parsed.hostname,desc:clean(desc),image};if(previewCache.size>=150)previewCache.delete(previewCache.keys().next().value);previewCache.set(raw,preview);return preview;
 }catch{return null;}
}
async function socialList(db,targetProfileId,kind,viewerProfileId,q="",offset=0){
  const target=await queryOne(db,"SELECT profile_id,followers FROM identities WHERE profile_id=?",targetProfileId);
  if(!target)return null;
  const targetFollowers=parseJson(target.followers,[]);
  let people=[];
  if(kind==="followers"||kind==="friends"){
    if(targetFollowers.length){
      people=await queryAll(db,"SELECT i.profile_id,i.name,i.avatar,i.followers,i.updated_at FROM json_each(?) AS f JOIN identities i ON i.profile_id=CAST(f.value AS TEXT)",target.followers||"[]");
    }
    if(kind==="friends")people=people.filter(p=>parseJson(p.followers,[]).includes(targetProfileId));
  }else{
    people=await queryAll(db,"SELECT i.profile_id,i.name,i.avatar,i.followers,i.updated_at FROM identities i WHERE EXISTS (SELECT 1 FROM json_each(i.followers) f WHERE f.value=?) ORDER BY i.updated_at DESC",targetProfileId);
  }
  const query=String(q||"").trim();
  if(query)people=people.map(p=>({p,score:searchScore(query,p.name)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||b.p.updated_at-a.p.updated_at).map(x=>x.p);
  else people.sort((a,b)=>(b.updated_at||0)-(a.updated_at||0));
  const viewer=viewerProfileId?await queryOne(db,"SELECT followers FROM identities WHERE profile_id=?",viewerProfileId):null;
  const viewerFollowers=parseJson(viewer?.followers,[]);
  const pageSize=40,start=Math.max(0,Number(offset)||0);
  const rows=people.slice(start,start+pageSize).map(p=>{
    const followers=parseJson(p.followers,[]);
    return {profileId:p.profile_id,name:p.name,avatar:p.avatar||null,isFollowing:!!viewerProfileId&&followers.includes(viewerProfileId),isFollowedByViewer:viewerFollowers.includes(p.profile_id),isFriend:!!viewerProfileId&&followers.includes(viewerProfileId)&&viewerFollowers.includes(p.profile_id)};
  });
  return {profileId:targetProfileId,type:kind,people:rows,count:people.length,query,offset:start,hasMore:start+rows.length<people.length};
}
async function profileCounts(db,profile){
  const followers=parseJson(profile.followers,[]);
  const followingRow=await queryOne(db,"SELECT count(*) AS n FROM identities i WHERE EXISTS (SELECT 1 FROM json_each(i.followers) f WHERE f.value=?)",profile.profile_id);
  return {followerCount:followers.length,followingCount:followingRow?.n||0};
}

async function ipHash(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(ip));
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function queryAll(db,sql,...params) {
  const result = await db.prepare(sql).bind(...params).all();
  return result.results || [];
}
async function queryOne(db,sql,...params) { return await db.prepare(sql).bind(...params).first(); }
async function run(db,sql,...params) { return await db.prepare(sql).bind(...params).run(); }
function gcEditDistance(a,b) {
  if(a===b)return 0;if(!a.length)return b.length;if(!b.length)return a.length;
  const d=Array.from({length:a.length+1},(_,i)=>[i]);for(let j=0;j<=b.length;j++)d[0][j]=j;
  for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){const c=a[i-1]===b[j-1]?0:1;d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+c);if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);}
  return d[a.length][b.length];
}
function searchScore(query,label) {
  const q=String(query||"").toLowerCase().trim(),v=String(label||"").toLowerCase();
  if(!q)return 1;if(v===q)return 100;if(v.startsWith(q))return 80;if(v.includes(q))return 65;
  const words=v.split(/[^a-z0-9]+/).filter(Boolean),tokens=q.split(/[^a-z0-9]+/).filter(Boolean);let score=0;
  for(const token of tokens){let best=0;for(const word of words){if(word.startsWith(token))best=Math.max(best,50-Math.abs(word.length-token.length));const max=token.length>=7?2:token.length>=4?1:0;if(max&&Math.abs(word.length-token.length)<=max){const d=gcEditDistance(token,word);if(d<=max)best=Math.max(best,42-d*8);}}if(!best)return 0;score+=best;}
  return score;
}
async function publicRoomInfo(db,room,clientId) {
  const isAdmin=room.admin_client_id===clientId;
  const member=await queryOne(db,"SELECT role FROM room_members WHERE room_id=? AND client_id=?",room.id,clientId);
  const role=member?.role || (isAdmin?"admin":null);
  const isCoAdmin=role==="co-admin";
  const privileged=isAdmin||isCoAdmin;
  const members=privileged?await queryAll(db,"SELECT client_id,name,role FROM room_members WHERE room_id=? ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'co-admin' THEN 1 ELSE 2 END,name",room.id):[];
  return {
    id:room.id,name:room.name,icon:room.icon,adminName:room.admin_name,
    isAdmin,isCoAdmin,isPrivileged:privileged,memberCount:await (async()=>{const r=await queryOne(db,"SELECT count(*) AS n FROM room_members WHERE room_id=?",room.id);return r?.n||0;})(),
    pendingRequests:privileged?parseJson(room.pending_requests,[]):[],
    bans:privileged?parseJson(room.bans,[]).map(b=>({clientId:b.clientId,name:b.name,until:b.until})):[],
    members:members.map(m=>({clientId:m.client_id,name:m.name,role:m.role}))
  };
}
async function myRoomsList(db,clientId) {
  const mine=await queryAll(db,"SELECT r.* FROM rooms r JOIN room_members m ON m.room_id=r.id WHERE m.client_id=? ORDER BY r.created_at DESC",clientId);
  const output=[{id:"general",name:"General",icon:"💬",adminName:null,isAdmin:false,isCoAdmin:false,isPrivileged:false,memberCount:null,pendingRequests:[],members:[],isDefault:true}];
  for(const room of mine)output.push(await publicRoomInfo(db,room,clientId));
  return output;
}
async function historyFor(db,roomId) {
  const rows=await queryAll(db,"SELECT * FROM messages WHERE room_id=? ORDER BY ts DESC LIMIT ?",roomId,PAGE_SIZE);
  rows.reverse();
  return rows.map(row=>publicMessage(row));
}
async function makeNotification(db,name,notif,profileId=null) {
  const legacyKey=String(name||"").toLowerCase();
  const key=profileId?"profile:"+String(profileId):legacyKey;
  if(!key)return;
  const id=notif.id||randomId(),payload={...notif,id,read:false};
  await run(db,"INSERT OR REPLACE INTO notifications(id,username_key,payload,created_at) VALUES(?,?,?,?)",id,key,JSON.stringify(payload),payload.ts||Date.now());
  await run(db,"DELETE FROM notifications WHERE username_key=? AND id NOT IN (SELECT id FROM notifications WHERE username_key=? ORDER BY created_at DESC LIMIT 50)",key,key);
  return payload;
}
async function notificationKeys(db,name,profileId=null) {
  const legacyKey=String(name||"").toLowerCase();
  if(!profileId)return [legacyKey,legacyKey];
  const matches=await queryOne(db,"SELECT count(*) AS n FROM identities WHERE lower(name)=lower(?)",name);
  const profileKey="profile:"+String(profileId);
  // Old notifications only have a display-name key. Never expose those
  // ambiguous records to two accounts that happen to share a display name.
  return matches?.n<=1?[profileKey,legacyKey]:[profileKey,profileKey];
}
async function notificationList(db,name,profileId=null) {
  const keys=await notificationKeys(db,name,profileId);
  const rows=await queryAll(db,"SELECT payload FROM notifications WHERE username_key IN (?,?) ORDER BY created_at DESC LIMIT 100",keys[0],keys[1]);
  return rows.map(r=>parseJson(r.payload,{}));
}
function banned(room,clientId) {
  return parseJson(room.bans,[]).some(b=>b.clientId===clientId&&b.until>Date.now());
}
function roomPrivileged(room,clientId,role) {
  return room.admin_client_id===clientId || role==="co-admin";
}
function threadKey(a,b) { return [a,b].sort().join("::"); }

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
    if(url.pathname==="/health")return json({ok:true,service:"glasschat-api",storage:"d1",presenceShards:SHARD_COUNT});
    if(url.pathname==="/socket"){
      if(request.headers.get("Upgrade")!=="websocket")return text("Expected WebSocket",426);
      const clientId=url.searchParams.get("clientId")||randomId();
      const shardNo=hashShard(clientId);
      return env.PRESENCE.getByName("presence-"+shardNo).fetch(request);
    }
    if(url.pathname==="/api/profile"&&request.method==="GET"){
      const key=await ipHash(request),profile=await queryOne(env.DB,"SELECT * FROM profiles WHERE ip_hash=?",key);
      return json(profile?{exists:true,name:profile.name,avatar:profile.avatar||null,code:profile.code||null}:{exists:false});
    }
    if(url.pathname==="/api/profile"&&request.method==="POST"){
      const body=await request.json().catch(()=>({})),name=cleanString(body.name,24),key=await ipHash(request);
      if(!name)return json({error:"Name required"},400);
      const existing=await queryOne(env.DB,"SELECT * FROM profiles WHERE ip_hash=?",key);
      const avatar="avatar" in body?(body.avatar===null?null:validAvatar(body.avatar)):(existing?.avatar||null);
      const code=cleanCode(body.code)||existing?.code||null,now=Date.now();
      await run(env.DB,"INSERT INTO profiles(ip_hash,name,avatar,code,client_id,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(ip_hash) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,code=excluded.code,updated_at=excluded.updated_at",key,name,avatar,code,existing?.client_id||null,now);
      return json({ok:true,name,avatar,code});
    }
    if(url.pathname==="/api/profile"&&request.method==="DELETE"){
      await run(env.DB,"DELETE FROM profiles WHERE ip_hash=?",await ipHash(request));return json({ok:true});
    }
    if(url.pathname==="/api/suggest-code"){
      const name=cleanString(url.searchParams.get("name"),24)||"user";
      for(let i=0;i<60;i++){const code=String(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000);const exists=await queryOne(env.DB,"SELECT 1 AS hit FROM identities WHERE identity_key=?",identityKey(name,code));if(!exists)return json({code});}
      return json({code:String(1000+Math.floor(Math.random()*9000))});
    }
    if(url.pathname==="/api/check-code"){
      const name=cleanString(url.searchParams.get("name"),24),code=cleanCode(url.searchParams.get("code")),clientId=String(url.searchParams.get("clientId")||"").slice(0,64);
      if(!name||code.length!==4)return json({available:false});
      const row=await queryOne(env.DB,"SELECT client_id FROM identities WHERE identity_key=?",identityKey(name,code));
      return json({available:!row||row.client_id===clientId});
    }
    if(url.pathname==="/api/rooms/search"){
      const q=String(url.searchParams.get("q")||"").toLowerCase().trim(),rooms=await queryAll(env.DB,"SELECT * FROM rooms");
      const ranked=rooms.map(r=>({r,score:searchScore(q,r.name)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||b.r.created_at-a.r.created_at).slice(0,25);
      const result=[];
      for(const item of ranked){const count=await queryOne(env.DB,"SELECT count(*) AS n FROM room_members WHERE room_id=?",item.r.id);result.push({id:item.r.id,name:item.r.name,icon:item.r.icon,memberCount:count?.n||0,adminName:item.r.admin_name});}
      return json(result);
    }
    if(url.pathname==="/api/people/search"){
      const q=String(url.searchParams.get("q")||"").toLowerCase().trim();
      if(q.length<1)return json([]);
      const profiles=await queryAll(env.DB,"SELECT name,avatar,profile_id,updated_at FROM identities WHERE name IS NOT NULL ORDER BY updated_at DESC");
      const ranked=profiles.map(p=>({p,score:searchScore(q,p.name)})).filter(x=>x.score>0);
      ranked.sort((a,b)=>b.score-a.score||b.p.updated_at-a.p.updated_at);
      return json(ranked.slice(0,30).map(({p})=>({name:p.name,avatar:p.avatar||null,profileId:p.profile_id||null})));
    }
    return text("Not found",404);
  }
};
function hashShard(clientId) {
  let h=2166136261;for(let i=0;i<clientId.length;i++){h^=clientId.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0)%SHARD_COUNT;
}

export class PresenceShard extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;}

  async fetch(request){
    const pair=new WebSocketPair(),[client,server]=Object.values(pair);
    const url=new URL(request.url),clientId=url.searchParams.get("clientId")||randomId(),sid=randomId(),ipKey=await ipHash(request);
    const clientType=url.searchParams.get("clientType")==="round"?"round":null;
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({id:sid,clientId,clientType,name:null,avatar:null,profileId:null,roomId:"general",unread:{},sleepOn:false,ipHash:ipKey,rateLimit:null});
    server.send(JSON.stringify({event:"connect",data:{id:sid}}));
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,message){
    let item;try{item=JSON.parse(typeof message==="string"?message:"");}catch{return;}
    if(!item||typeof item.event!=="string")return;
    try{await this.handle(ws,item.event,item.data||{});}
    catch(err){console.error(JSON.stringify({event:item.event,error:err?.message||String(err)}));this.send(ws,"error-msg","Something went wrong. Please try again.");}
  }
  async webSocketClose(ws,code,reason,wasClean){await this.disconnect(ws);}
  async webSocketError(ws,error){console.error("GC socket error",error);await this.disconnect(ws);}
  session(ws){return ws.deserializeAttachment()||{};}
  saveSession(ws,s){ws.serializeAttachment(s);}
  send(ws,event,data){
    try{
      const session=this.session(ws);
      if(session.clientType==="round"&&data){
        if(event==="history"&&Array.isArray(data))data=data.map(compactDeviceMessage);
        else if(event==="message")data=compactDeviceMessage(data);
        else if(event==="more-history"&&Array.isArray(data.msgs))data={...data,msgs:data.msgs.map(compactDeviceMessage)};
        else if(event==="room-history"&&Array.isArray(data.msgs))data={...data,msgs:data.msgs.map(compactDeviceMessage)};
      }
      if(ws.readyState===1)ws.send(JSON.stringify({event,data}));
    }catch{}
  }
  async broadcast(event,data,filter={}){
    for(const ws of this.ctx.getWebSockets()){
      const s=this.session(ws);let match=true;
      if(filter.scope==="room")match=s.roomId===filter.roomId;
      if(filter.scope==="user")match=!!s.name&&s.name.toLowerCase()===String(filter.name||"").toLowerCase();
      if(filter.scope==="profile")match=s.profileId===filter.profileId;
      if(filter.scope==="clients")match=Array.isArray(filter.clientIds)&&filter.clientIds.includes(s.clientId);
      if(filter.scope==="all")match=true;
      if(filter.excludeId&&s.id===filter.excludeId)match=false;
      if(filter.scope==="user"&&s.sleepOn)match=false;
      if(match)this.send(ws,event,data);
    }
    return true;
  }
  async bumpUnread(roomId,senderName,clientIds){
    for(const ws of this.ctx.getWebSockets()){
      const s=this.session(ws);
      if(!clientIds.includes(s.clientId)||!s.name||s.name===senderName||s.roomId===roomId)continue;
      s.unread=s.unread||{};s.unread[roomId]=(s.unread[roomId]||0)+1;this.saveSession(ws,s);
      this.send(ws,"unread-update",{roomId,count:s.unread[roomId]});
    }
  }
  async fanout(event,data,filter={}){
    await Promise.all(Array.from({length:SHARD_COUNT},(_,i)=>this.env.PRESENCE.getByName("presence-"+i).broadcast(event,data,filter)));
  }
  async fanoutUnread(roomId,senderName,clientIds){
    await Promise.all(Array.from({length:SHARD_COUNT},(_,i)=>this.env.PRESENCE.getByName("presence-"+i).bumpUnread(roomId,senderName,clientIds)));
  }
  async notifyUser(name,notif){
    const payload=await makeNotification(this.env.DB,name,notif);if(payload)await this.fanout("notification",payload,{scope:"user",name});
    return payload;
  }
  async notifyProfile(profileId,notif){
    if(!profileId)return null;
    const identity=await queryOne(this.env.DB,"SELECT name FROM identities WHERE profile_id=?",profileId);
    if(!identity?.name)return null;
    const payload=await makeNotification(this.env.DB,identity.name,notif,profileId);
    if(payload)await this.fanout("notification",payload,{scope:"profile",profileId});
    return payload;
  }
  async notifyClient(clientId,name,notif){
    const identity=await queryOne(this.env.DB,"SELECT profile_id,name FROM identities WHERE client_id=? ORDER BY updated_at DESC LIMIT 1",clientId);
    if(identity?.profile_id)return this.notifyProfile(identity.profile_id,notif);
    return this.notifyUser(name,notif);
  }
  async getUserRoomRole(roomId,clientId){
    if(roomId==="general")return "member";
    const r=await queryOne(this.env.DB,"SELECT role FROM room_members WHERE room_id=? AND client_id=?",roomId,clientId);return r?.role||null;
  }
  async disconnect(ws){
    const s=this.session(ws);if(!s?.clientId)return;
    await run(this.env.DB,"DELETE FROM online_sessions WHERE client_id=? AND socket_id=?",s.clientId,s.id);
    const count=await queryOne(this.env.DB,"SELECT count(*) AS n FROM online_sessions");
    await this.fanout("user-count",Math.max(0,(count?.n||0)-1),{scope:"all"});
    if(s.name)await this.fanout("system",s.name+" left",{scope:"all",excludeId:s.id});
  }

  async handle(ws,event,d){
    const s=this.session(ws),db=this.env.DB;
    const requireUser=()=>{if(!s.name||!s.clientId){this.send(ws,"error-msg","Join the chat first");return false;}return true;};
    if(event==="join"){
      const name=cleanString(d.name,24),clientId=cleanString(d.clientId,64)||s.clientId,code=cleanCode(d.code),avatar=validAvatar(d.avatar);
      if(!name||!clientId){this.send(ws,"error-msg","Invalid name");return;}
      const conflict=await queryOne(db,"SELECT client_id FROM online_sessions WHERE lower(name)=lower(?) AND client_id<>?",name,clientId);
      if(conflict){
        const loginIdentity=d.mode==="signin"&&code.length===4
          ?await queryOne(db,"SELECT client_id FROM identities WHERE identity_key=?",identityKey(name,code))
          :null;
        if(!loginIdentity||loginIdentity.client_id!==conflict.client_id){this.send(ws,"name-taken");return;}
      }
      let identity=null,finalCode=code;
      if(code.length===4){
        const key=identityKey(name,code);identity=await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",key);
        if(d.mode==="signup"&&identity&&identity.client_id!==clientId){this.send(ws,"error-msg","That name + code is already taken — pick a different code");return;}
        if(d.mode==="signin"&&!identity){this.send(ws,"error-msg","No account found with that name and code");return;}
        if(!identity){
          const profileId=randomId();
          await run(db,"INSERT INTO identities(identity_key,name,code,client_id,profile_id,avatar,updated_at) VALUES(?,?,?,?,?,?,?)",key,name,code,clientId,profileId,avatar,Date.now());
          identity=await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",key);
        }else{
          const oldClient=identity.client_id;
          if(oldClient&&oldClient!==clientId)await this.migrateClientId(oldClient,clientId);
          await run(db,"UPDATE identities SET client_id=?,avatar=COALESCE(?,avatar),updated_at=? WHERE identity_key=?",clientId,avatar,Date.now(),key);
          identity=await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",key);
        }
      }
      const ipKey=s.ipHash||"";
      if(ipKey)await run(db,"INSERT INTO profiles(ip_hash,name,avatar,code,client_id,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(ip_hash) DO UPDATE SET name=excluded.name,avatar=COALESCE(excluded.avatar,profiles.avatar),code=COALESCE(excluded.code,profiles.code),client_id=excluded.client_id,updated_at=excluded.updated_at",ipKey,name,avatar,finalCode||null,clientId,Date.now());
      const old=await queryOne(db,"SELECT * FROM online_sessions WHERE client_id=?",clientId);
      if(old&&old.socket_id!==s.id){await this.env.PRESENCE.getByName("presence-"+old.shard_no).closeSession(old.socket_id);await run(db,"DELETE FROM online_sessions WHERE client_id=?",clientId);}
      Object.assign(s,{clientId,name,avatar:avatar||identity?.avatar||null,profileId:identity?.profile_id||null,code:finalCode||null,roomId:"general",unread:s.unread||{},sleepOn:false,ipHash:ipKey});
      this.saveSession(ws,s);
      await run(db,"INSERT INTO online_sessions(client_id,socket_id,shard_no,name,avatar,profile_id,room_id,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET socket_id=excluded.socket_id,shard_no=excluded.shard_no,name=excluded.name,avatar=excluded.avatar,profile_id=excluded.profile_id,room_id='general',updated_at=excluded.updated_at",clientId,s.id,hashShard(clientId),name,s.avatar,s.profileId,"general",Date.now());
      this.send(ws,"join-success",{code:finalCode||null,name,avatar:s.avatar,profileId:s.profileId});
      const history=await historyFor(db,"general");
      this.send(ws,"history",history);const more=await queryOne(db,"SELECT count(*) AS n FROM messages WHERE room_id='general'");
      this.send(ws,"history-has-more",(more?.n||0)>PAGE_SIZE);
      this.send(ws,"my-rooms",await myRoomsList(db,clientId));
      this.send(ws,"notifications",await notificationList(db,name,identity?.profile_id||null));
      await this.fanout("system",name+" joined",{scope:"all",excludeId:s.id});
      const online=await queryOne(db,"SELECT count(*) AS n FROM online_sessions");
      await this.fanout("user-count",Math.max(0,(online?.n||0)-1),{scope:"all"});
      return;
    }
    if(event==="disconnect"){await this.disconnect(ws);return;}
    if(!requireUser())return;
    if(event==="switch-room"){
      const rid=cleanString(d.roomId,40)||"general";
      const room=rid==="general"?null:await queryOne(db,"SELECT * FROM rooms WHERE id=?",rid);
      if(rid!=="general"&&!room){this.send(ws,"error-msg","Room not found");return;}
      if(rid!=="general"&&!(await this.getUserRoomRole(rid,s.clientId))){this.send(ws,"error-msg","You're not a member of that room");return;}
      s.roomId=rid;s.unread=s.unread||{};s.unread[rid]=0;this.saveSession(ws,s);
      await run(db,"UPDATE online_sessions SET room_id=?,updated_at=? WHERE client_id=?",rid,Date.now(),s.clientId);
      this.send(ws,"unread-update",{roomId:rid,count:0});
      const msgs=await historyFor(db,rid);
      const count=await queryOne(db,"SELECT count(*) AS n FROM messages WHERE room_id=?",rid);
      this.send(ws,"room-history",{roomId:rid,msgs,hasMore:(count?.n||0)>PAGE_SIZE,room:rid==="general"?{id:"general",name:"General",icon:"💬",isDefault:true,isAdmin:false}:await publicRoomInfo(db,room,s.clientId)});
      return;
    }
    if(event==="message"){
      const rid=cleanString(d.roomId,40)||"general",role=await this.getUserRoomRole(rid,s.clientId);
      if(rid!=="general"&&!role)return;
      if(this.rateLimit(s,ws)){this.send(ws,"error-msg","Slow down a little");return;}
      const clean=cleanString(d.text||"",MAX_MSG_LEN),image=typeof d.image==="string"&&d.image.length<MAX_IMG_LEN?d.image:null;
      if(!clean&&!image)return;
      const id=randomId(),ts=Date.now(),reply=d.replyTo?{id:d.replyTo.id,user:cleanString(d.replyTo.user,24),text:cleanString(d.replyTo.text,100)}:null;
      const msg={id,user:s.name,avatar:s.avatar||null,profileId:s.profileId||null,socketId:s.id,roomId:rid,ts,text:clean,image,edited:false,deleted:false,replyTo:reply,seenBy:[],reactions:[]};
      await run(db,"INSERT INTO messages(id,room_id,user_name,avatar,profile_id,socket_id,ts,text,image,reply_to,reactions,seen_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",id,rid,s.name,s.avatar,s.profileId,s.id,ts,clean,image,reply?JSON.stringify(reply):null,"{}","[]");
      await this.fanout("message",msg,{scope:"room",roomId:rid});
      const urlMatch=clean.match(/https?:\/\/[^\s<]+/i);
      if(urlMatch){const preview=await fetchLinkPreview(urlMatch[0].replace(/[),.!?]+$/, ""));if(preview)await this.fanout("link-preview",{msgId:id,preview},{scope:"room",roomId:rid});}
      const members=rid==="general"?await queryAll(db,"SELECT client_id FROM online_sessions WHERE room_id<>?",rid):await queryAll(db,"SELECT DISTINCT o.client_id FROM room_members m JOIN online_sessions o ON o.client_id=m.client_id WHERE m.room_id=? AND o.room_id<>?",rid,rid);
      const clients=members.map(x=>x.client_id).filter(x=>x!==s.clientId);
      await this.fanoutUnread(rid,s.name,clients);
      return;
    }
    if(event==="load-more"){
      const rid=cleanString(d.roomId,40)||"general",before=Number(d.before)||Number.MAX_SAFE_INTEGER;
      const rows=await queryAll(db,"SELECT * FROM messages WHERE room_id=? AND ts<? ORDER BY ts DESC LIMIT ?",rid,before,PAGE_SIZE);rows.reverse();
      const count=await queryOne(db,"SELECT count(*) AS n FROM messages WHERE room_id=? AND ts<?",rid,before);
      this.send(ws,"more-history",{msgs:rows.map(r=>publicMessage(r)),hasMore:(count?.n||0)>PAGE_SIZE});return;
    }
    if(event==="edit-msg"){
      const rid=cleanString(d.roomId,40)||"general",clean=cleanString(d.text,MAX_MSG_LEN);
      const msg=await queryOne(db,"SELECT * FROM messages WHERE id=? AND room_id=? AND lower(user_name)=lower(?)",d.id,rid,s.name);if(!msg)return;
      await run(db,"UPDATE messages SET text=?,edited=1 WHERE id=?",clean,d.id);await this.fanout("msg-edited",{id:d.id,text:clean},{scope:"room",roomId:rid});return;
    }
    if(event==="delete-msg"){
      const rid=cleanString(d.roomId,40)||"general",msg=await queryOne(db,"SELECT * FROM messages WHERE id=? AND room_id=? AND lower(user_name)=lower(?)",d.id,rid,s.name);if(!msg)return;
      await run(db,"UPDATE messages SET deleted=1,text='',image=NULL WHERE id=?",d.id);await this.fanout("msg-deleted",{id:d.id},{scope:"room",roomId:rid});return;
    }
    if(event==="react"){
      const rid=cleanString(d.roomId,40)||"general",msg=await queryOne(db,"SELECT * FROM messages WHERE id=? AND room_id=?",d.msgId,rid);if(!msg||!d.emoji)return;if(this.rateLimit(s,ws)){this.send(ws,"error-msg","Slow down a little");return;}
      const map=parseJson(msg.reactions,{}),users=map[d.emoji]||[];const next=users.includes(s.name)?users.filter(x=>x!==s.name):[...users,s.name];if(next.length)map[d.emoji]=next;else delete map[d.emoji];
      await run(db,"UPDATE messages SET reactions=? WHERE id=?",JSON.stringify(map),d.msgId);
      this.sendRoom("reaction-update",{msgId:d.msgId,reactions:Object.entries(map).map(([emoji,users])=>({emoji,users}))},rid);return;
    }
    if(event==="seen"){
      const rid=cleanString(d.roomId,40)||"general",msg=await queryOne(db,"SELECT seen_by FROM messages WHERE id=? AND room_id=?",d.id,rid);if(!msg)return;
      const seen=parseJson(msg.seen_by,[]);if(!seen.includes(s.name)){seen.push(s.name);await run(db,"UPDATE messages SET seen_by=? WHERE id=?",JSON.stringify(seen),d.id);await this.fanout("seen-update",{id:d.id,reader:s.name},{scope:"room",roomId:rid});}return;
    }
    if(event==="typing"){
      const rid=cleanString(d.roomId,40)||"general";await this.fanout("typing",{user:s.name,roomId:rid},{scope:"room",roomId:rid,excludeId:s.id});return;
    }
    if(event==="set-sleep-mode"){
      s.sleepOn=!!d.on;this.saveSession(ws,s);this.send(ws,"sleep-mode-updated",{on:s.sleepOn});
      if(!s.sleepOn)this.send(ws,"notifications",await notificationList(db,s.name,s.profileId));return;
    }
    if(event==="mark-notification-read"){
      const keys=await notificationKeys(db,s.name,s.profileId);
      const row=await queryOne(db,"SELECT payload FROM notifications WHERE id=? AND username_key IN (?,?)",d.id,keys[0],keys[1]);if(row){const p=parseJson(row.payload,{});p.read=true;await run(db,"UPDATE notifications SET payload=? WHERE id=?",JSON.stringify(p),d.id);}return;
    }
    if(event==="dismiss-notification"){
      const keys=await notificationKeys(db,s.name,s.profileId);
      await run(db,"DELETE FROM notifications WHERE id=? AND username_key IN (?,?)",d.id,keys[0],keys[1]);return;
    }
    await this.handleExtended(ws,event,d,s);
  }
  rateLimit(s,ws){
    const now=Date.now();if(!s.rateLimit||s.rateLimit.resetAt<now)s.rateLimit={count:0,resetAt:now+3000};
    s.rateLimit.count++;this.saveSession(ws,s);return s.rateLimit.count>RATE_LIMIT;
  }
  async sendRoom(event,data,roomId){await this.fanout(event,data,{scope:"room",roomId});}
  async migrateClientId(oldId,newId){
    const db=this.env.DB;
    const oldSession=await queryOne(db,"SELECT shard_no,socket_id FROM online_sessions WHERE client_id=?",oldId);
    if(oldSession){
      await this.env.PRESENCE.getByName("presence-"+oldSession.shard_no).closeSession(oldSession.socket_id);
    }
    await run(db,"UPDATE room_members SET client_id=? WHERE client_id=?",newId,oldId);
    await run(db,"UPDATE profiles SET client_id=? WHERE client_id=?",newId,oldId);
    await run(db,"UPDATE rooms SET admin_client_id=? WHERE admin_client_id=?",newId,oldId);
    const rooms=await queryAll(db,"SELECT id,co_admins,pending_requests,bans,invites FROM rooms");
    const columns=["co_admins","pending_requests","bans","invites"];
    for(const room of rooms){
      for(const column of columns){
        const items=parseJson(room[column],[]);let changed=false;
        for(const item of items)if(item.clientId===oldId){item.clientId=newId;changed=true;}
        if(changed)await run(db,"UPDATE rooms SET "+column+"=? WHERE id=?",JSON.stringify(items),room.id);
      }
    }
  }
  async closeSession(socketId){
    for(const ws of this.ctx.getWebSockets()){const s=this.session(ws);if(s.id===socketId){try{ws.close(4001,"Session replaced");}catch{};await this.disconnect(ws);}}
    return true;
  }
  async handleExtended(ws,event,d,s){
    const db=this.env.DB;
    if(event==="get-friends"||event==="get-profile-connections"){
      const targetId=event==="get-friends"?s.profileId:(cleanString(d.profileId,64)||s.profileId);
      if(!targetId){this.send(ws,event==="get-friends"?"friends-results":"profile-connections",{people:[],count:0,error:"Set up an account with a code first"});return;}
      const kind=event==="get-friends"?"friends":(["friends","followers","following"].includes(d.type)?d.type:"followers");
      const result=await socialList(db,targetId,kind,s.profileId,cleanString(d.q,48),d.offset);
      this.send(ws,event==="get-friends"?"friends-results":"profile-connections",result||{profileId:targetId,type:kind,people:[],count:0});
      return;
    }
    if(event==="search-people"){
      const q=cleanString(d.q,48).toLowerCase().trim();
      if(!q){this.send(ws,"people-search-results",{query:q,people:[]});return;}
      const profiles=await queryAll(db,"SELECT profile_id,name,avatar,followers,updated_at FROM identities WHERE name IS NOT NULL ORDER BY updated_at DESC");
      const ranked=profiles.map(p=>({p,score:searchScore(q,p.name)})).filter(x=>x.score>0);
      ranked.sort((a,b)=>b.score-a.score||b.p.updated_at-a.p.updated_at);
      const viewer=s.profileId?await queryOne(db,"SELECT followers FROM identities WHERE profile_id=?",s.profileId):null;
      const viewerFollowers=parseJson(viewer?.followers,[]);
      const people=ranked.slice(0,30).map(({p})=>{
        const followers=parseJson(p.followers,[]);
        const isFollowing=!!s.profileId&&followers.includes(s.profileId);
        const isFollowedByViewer=viewerFollowers.includes(p.profile_id);
        return {profileId:p.profile_id,name:p.name,avatar:p.avatar||null,isFollowing,isFollowedByViewer,isFriend:isFollowing&&isFollowedByViewer};
      });
      this.send(ws,"people-search-results",{query:q,people});
      return;
    }
    if(event==="search-messages"){
      const q=cleanString(d.q,80).toLowerCase();
      if(q.length<2){this.send(ws,"message-search-results",{query:q,results:[]});return;}
      const like="%"+q+"%";
      let rows=await queryAll(db,"SELECT m.*,COALESCE(r.name,'General') AS room_name,COALESCE(r.icon,'💬') AS room_icon FROM messages m LEFT JOIN rooms r ON r.id=m.room_id WHERE (m.room_id='general' OR EXISTS(SELECT 1 FROM room_members rm WHERE rm.room_id=m.room_id AND rm.client_id=?)) AND (lower(m.text) LIKE lower(?) OR lower(m.user_name) LIKE lower(?)) ORDER BY m.ts DESC LIMIT 120",s.clientId,like,like);
      let ranked=rows.map(m=>({m,score:searchScore(q,(m.text||"")+" "+m.user_name)})).filter(x=>x.score>0);
      if(!ranked.length){
        const recent=await queryAll(db,"SELECT m.*,COALESCE(r.name,'General') AS room_name,COALESCE(r.icon,'💬') AS room_icon FROM messages m LEFT JOIN rooms r ON r.id=m.room_id WHERE (m.room_id='general' OR EXISTS(SELECT 1 FROM room_members rm WHERE rm.room_id=m.room_id AND rm.client_id=?)) ORDER BY m.ts DESC LIMIT 1200",s.clientId);
        ranked=recent.map(m=>({m,score:searchScore(q,(m.text||"")+" "+m.user_name)})).filter(x=>x.score>0);
      }
      ranked.sort((a,b)=>b.score-a.score||b.m.ts-a.m.ts);
      this.send(ws,"message-search-results",{query:q,results:ranked.slice(0,30).map(({m})=>({id:m.id,roomId:m.room_id,roomName:m.room_name,roomIcon:m.room_icon,user:m.user_name,text:m.text|| (m.image?"Photo":"(empty message)"),ts:m.ts}))});
      return;
    }
    if(event==="jump-to-message"){
      const msg=await queryOne(db,"SELECT * FROM messages WHERE id=?",cleanString(d.id,64));
      if(!msg){this.send(ws,"error-msg","That message could not be found");return;}
      const role=await this.getUserRoomRole(msg.room_id,s.clientId);
      if(msg.room_id!=="general"&&!role){this.send(ws,"error-msg","You no longer have access to that room");return;}
      const [before,after]=await Promise.all([
        queryAll(db,"SELECT * FROM messages WHERE room_id=? AND ts<? ORDER BY ts DESC LIMIT 14",msg.room_id,msg.ts),
        queryAll(db,"SELECT * FROM messages WHERE room_id=? AND ts>? ORDER BY ts ASC LIMIT 15",msg.room_id,msg.ts)
      ]);
      const context=[...before.reverse(),msg,...after];
      const room=msg.room_id==="general"?{id:"general",name:"General",icon:"💬",isDefault:true,isAdmin:false}:await publicRoomInfo(db,await queryOne(db,"SELECT * FROM rooms WHERE id=?",msg.room_id),s.clientId);
      this.send(ws,"room-history",{roomId:msg.room_id,msgs:context.map(m=>publicMessage(m)),hasMore:true,room});
      this.send(ws,"search-jump",{id:msg.id});
      return;
    }
    if(event==="leave-room"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));
      if(!room){this.send(ws,"error-msg","Room not found");return;}
      if(room.admin_client_id===s.clientId){this.send(ws,"error-msg","The room owner must delete the room or transfer ownership first");return;}
      const member=await queryOne(db,"SELECT role FROM room_members WHERE room_id=? AND client_id=?",room.id,s.clientId);
      if(!member){this.send(ws,"error-msg","You're not a member of that room");return;}
      await run(db,"DELETE FROM room_members WHERE room_id=? AND client_id=?",room.id,s.clientId);
      await this.fanout("my-rooms",await myRoomsList(db,s.clientId),{scope:"clients",clientIds:[s.clientId]});
      await this.fanout("removed-from-room",{roomId:room.id},{scope:"clients",clientIds:[s.clientId]});
      await this.sendRoomUpdated(room.id);
      this.send(ws,"info-msg","You left "+room.name);
      return;
    }
    if(event==="rename-room"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));
      if(!room||room.admin_client_id!==s.clientId){this.send(ws,"error-msg","Only the room owner can rename this room");return;}
      const name=cleanString(d.name,30);if(name.length<2){this.send(ws,"error-msg","Room names must be at least 2 characters");return;}
      const duplicate=await queryOne(db,"SELECT id FROM rooms WHERE lower(name)=lower(?) AND id<>?",name,room.id);
      if(duplicate){this.send(ws,"error-msg","A room with that name already exists");return;}
      await run(db,"UPDATE rooms SET name=? WHERE id=?",name,room.id);
      await this.sendRoomUpdated(room.id);
      const members=await queryAll(db,"SELECT client_id FROM room_members WHERE room_id=?",room.id);
      for(const m of members)await this.fanout("my-rooms",await myRoomsList(db,m.client_id),{scope:"clients",clientIds:[m.client_id]});
      this.send(ws,"info-msg","Room renamed");
      return;
    }
    if(event==="create-room"){
      const name=cleanString(d.name,30);if(!name){this.send(ws,"error-msg","Enter a room name");return;}
      let id=roomSlug(name),existing=await queryOne(db,"SELECT id FROM rooms WHERE id=?",id),n=2;while(id==="general"||existing){id=roomSlug(name)+"-"+n++;existing=await queryOne(db,"SELECT id FROM rooms WHERE id=?",id);}
      const now=Date.now();await run(db,"INSERT INTO rooms(id,name,icon,admin_client_id,admin_name,created_at) VALUES(?,?,?,?,?,?)",id,name,"🫧",s.clientId,s.name,now);
      await run(db,"INSERT INTO room_members(room_id,client_id,name,role) VALUES(?,?,?,'admin')",id,s.clientId,s.name);
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",id);
      this.send(ws,"room-created",await publicRoomInfo(db,room,s.clientId));this.send(ws,"room-updated",await publicRoomInfo(db,room,s.clientId));return;
    }
    if(event==="unban-member"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));
      if(!room||room.admin_client_id!==s.clientId){this.send(ws,"error-msg","Only the room owner can remove bans");return;}
      const bans=parseJson(room.bans,[]),next=bans.filter(b=>b.clientId!==d.clientId);
      if(next.length===bans.length)return;
      await run(db,"UPDATE rooms SET bans=? WHERE id=?",JSON.stringify(next),room.id);
      await this.sendRoomUpdated(room.id);
      this.send(ws,"info-msg","Ban removed");
      return;
    }
    if(event==="set-room-icon"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room)return;
      const role=await this.getUserRoomRole(room.id,s.clientId);if(!roomPrivileged(room,s.clientId,role)){this.send(ws,"error-msg","Only room admins can do that");return;}
      const icon=cleanString(d.icon,8);if(!icon)return;await run(db,"UPDATE rooms SET icon=? WHERE id=?",icon,room.id);await this.sendRoomUpdated(room.id);return;
    }
    if(event==="delete-room"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room||room.admin_client_id!==s.clientId){this.send(ws,"error-msg","Only the room admin can delete this room");return;}
      const members=await queryAll(db,"SELECT name,client_id FROM room_members WHERE room_id=?",room.id);
      await run(db,"DELETE FROM rooms WHERE id=?",room.id);await run(db,"DELETE FROM room_members WHERE room_id=?",room.id);await run(db,"DELETE FROM messages WHERE room_id=?",room.id);
      for(const m of members){await this.fanout("room-deleted",{roomId:room.id},{scope:"clients",clientIds:[m.client_id]});await this.fanout("my-rooms",await myRoomsList(db,m.client_id),{scope:"clients",clientIds:[m.client_id]});}
      return;
    }
    if(event==="request-join"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room){this.send(ws,"error-msg","Room not found");return;}
      const role=await this.getUserRoomRole(room.id,s.clientId);if(role){this.send(ws,"error-msg","You're already in that room");return;}
      if(banned(room,s.clientId)){this.send(ws,"error-msg","You can't join this room right now");return;}
      const pending=parseJson(room.pending_requests,[]);if(pending.some(p=>p.clientId===s.clientId)){this.send(ws,"error-msg","Request already sent");return;}
      pending.push({clientId:s.clientId,name:s.name,ts:Date.now()});await run(db,"UPDATE rooms SET pending_requests=? WHERE id=?",JSON.stringify(pending),room.id);
      const admins=await queryAll(db,"SELECT client_id,name FROM room_members WHERE room_id=? AND role IN ('admin','co-admin')",room.id);
      const notif={type:"join-request",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name,fromClientId:s.clientId,fromProfileId:s.profileId||null};
      for(const a of admins)await this.notifyClient(a.client_id,a.name,notif);await this.sendRoomUpdated(room.id);this.send(ws,"info-msg","Request sent to join "+room.name);return;
    }
    if(event==="respond-join"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room)return;
      const role=await this.getUserRoomRole(room.id,s.clientId);if(!roomPrivileged(room,s.clientId,role)){this.send(ws,"error-msg","Only room admins can do that");return;}
      const pending=parseJson(room.pending_requests,[]),idx=pending.findIndex(p=>p.clientId===d.requesterClientId);if(idx<0)return;
      const req=pending[idx];pending.splice(idx,1);await run(db,"UPDATE rooms SET pending_requests=? WHERE id=?",JSON.stringify(pending),room.id);
      if(d.approve){
        await run(db,"INSERT OR IGNORE INTO room_members(room_id,client_id,name,role) VALUES(?,?,?,'member')",room.id,req.clientId,req.name);
        await this.fanout("my-rooms",await myRoomsList(db,req.clientId),{scope:"clients",clientIds:[req.clientId]});
      }
      await this.notifyClient(req.clientId,req.name,{type:d.approve?"join-approved":"join-denied",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon});
      await this.sendRoomUpdated(room.id);return;
    }
    if(event==="invite-to-room"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room)return;
      const role=await this.getUserRoomRole(room.id,s.clientId);if(!roomPrivileged(room,s.clientId,role)){this.send(ws,"error-msg","Only room admins can invite people");return;}
      const targetProfileId=cleanString(d.profileId,64);
      if(!targetProfileId){this.send(ws,"error-msg","Choose a person from the search results first");return;}
      const profile=await queryOne(db,"SELECT profile_id,client_id,name FROM identities WHERE profile_id=?",targetProfileId);
      if(!profile?.client_id){this.send(ws,"error-msg","That account couldn't be found. Ask them to sign in again.");return;}
      if(profile.profile_id===s.profileId||profile.client_id===s.clientId){this.send(ws,"error-msg","You can't invite yourself");return;}
      const targetName=profile.name;
      if(room.admin_client_id===profile.client_id||await this.getUserRoomRole(room.id,profile.client_id)){this.send(ws,"error-msg",targetName+" is already in this room");return;}
      if(banned(room,profile.client_id)){this.send(ws,"error-msg",targetName+" is banned from that room");return;}
      const currentInvites=parseJson(room.invites,[]);
      if(currentInvites.some(i=>i.clientId===profile.client_id)){this.send(ws,"info-msg",targetName+" already has a pending invite");return;}
      const invites=currentInvites;
      invites.push({clientId:profile.client_id,profileId:profile.profile_id,name:targetName,asCoAdmin:!!d.asCoAdmin,fromName:s.name,fromProfileId:s.profileId||null,ts:Date.now()});
      await run(db,"UPDATE rooms SET invites=? WHERE id=?",JSON.stringify(invites),room.id);
      await this.notifyProfile(profile.profile_id,{type:d.asCoAdmin?"coadmin-invite":"room-invite",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name,fromProfileId:s.profileId||null,targetClientId:profile.client_id});
      this.send(ws,"info-msg","Invite sent to "+targetName);return;
    }
    if(event==="respond-invite"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room){this.send(ws,"error-msg","Room not found");return;}
      const invites=parseJson(room.invites,[]),idx=invites.findIndex(i=>i.clientId===s.clientId);if(idx<0){this.send(ws,"error-msg","That invite is no longer available");return;}
      const inv=invites[idx];invites.splice(idx,1);
      await run(db,"UPDATE rooms SET invites=? WHERE id=?",JSON.stringify(invites),room.id);
      if(d.approve&&banned(room,s.clientId)){this.send(ws,"error-msg","You can no longer join this room because you are banned");return;}
      if(d.approve&&(await this.getUserRoomRole(room.id,s.clientId)||room.admin_client_id===s.clientId)){this.send(ws,"error-msg","You're already in that room");return;}
      if(!d.approve){
        if(inv.fromProfileId)await this.notifyProfile(inv.fromProfileId,{type:"invite-declined",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name,fromProfileId:s.profileId||null});
        else await this.notifyUser(inv.fromName,{type:"invite-declined",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name});
        return;
      }
      await run(db,"INSERT INTO room_members(room_id,client_id,name,role) VALUES(?,?,?,?) ON CONFLICT(room_id,client_id) DO UPDATE SET name=excluded.name,role=excluded.role",room.id,s.clientId,s.name,inv.asCoAdmin?"co-admin":"member");
      this.send(ws,"my-rooms",await myRoomsList(db,s.clientId));
      if(inv.fromProfileId)await this.notifyProfile(inv.fromProfileId,{type:"invite-accepted",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name,fromProfileId:s.profileId||null});
      else await this.notifyUser(inv.fromName,{type:"invite-accepted",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,fromName:s.name});
      await this.sendRoomUpdated(room.id);return;
    }
    if(event==="promote-member"||event==="demote-member"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room)return;
      const actorRole=await this.getUserRoomRole(room.id,s.clientId),target=await queryOne(db,"SELECT * FROM room_members WHERE room_id=? AND client_id=?",room.id,d.clientId);
      if(!target||target.client_id===s.clientId){this.send(ws,"error-msg","That member couldn't be changed");return;}
      const isOwner=room.admin_client_id===s.clientId,isCoAdmin=actorRole==="co-admin";
      if(event==="promote-member"){
        if((!isOwner&&!isCoAdmin)||target.role!=="member"){this.send(ws,"error-msg","Only room admins can promote members");return;}
        await run(db,"UPDATE room_members SET role='co-admin' WHERE room_id=? AND client_id=?",room.id,target.client_id);
        this.send(ws,"info-msg",target.name+" is now a co-admin");
      }else{
        if(!isOwner||target.role!=="co-admin"){this.send(ws,"error-msg","Only the room owner can remove co-admin access");return;}
        await run(db,"UPDATE room_members SET role='member' WHERE room_id=? AND client_id=?",room.id,target.client_id);
        this.send(ws,"info-msg",target.name+" is no longer a co-admin");
      }
      await this.sendRoomUpdated(room.id);return;
    }
    if(event==="kick-member"||event==="ban-member"){
      const room=await queryOne(db,"SELECT * FROM rooms WHERE id=?",cleanString(d.roomId,40));if(!room)return;
      const actorRole=await this.getUserRoomRole(room.id,s.clientId),target=await queryOne(db,"SELECT * FROM room_members WHERE room_id=? AND client_id=?",room.id,d.clientId);if(!target||target.client_id===s.clientId)return;
      const admin=room.admin_client_id===s.clientId,co=actorRole==="co-admin";
      if(target.role==="admin"||(!admin&&(!co||target.role!=="member"))){this.send(ws,"error-msg","You can't do that");return;}
      await run(db,"DELETE FROM room_members WHERE room_id=? AND client_id=?",room.id,target.client_id);
      if(event==="ban-member"){
        const duration={"1h":3600000,"1d":86400000,"1w":604800000,"30d":2592000000}[d.duration]||3600000;
        const bans=parseJson(room.bans,[]).filter(b=>b.clientId!==target.client_id);bans.push({clientId:target.client_id,name:target.name,until:Date.now()+duration});await run(db,"UPDATE rooms SET bans=? WHERE id=?",JSON.stringify(bans),room.id);
        await this.notifyClient(target.client_id,target.name,{type:"banned",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon,until:Date.now()+duration});
      }else await this.notifyClient(target.client_id,target.name,{type:"kicked",ts:Date.now(),read:false,roomId:room.id,roomName:room.name,roomIcon:room.icon});
      await this.fanout("my-rooms",await myRoomsList(db,target.client_id),{scope:"clients",clientIds:[target.client_id]});
      await this.fanout("removed-from-room",{roomId:room.id},{scope:"clients",clientIds:[target.client_id]});
      await this.sendRoomUpdated(room.id);return;
    }
    if(event==="change-code"){
      const code=cleanCode(d.newCode);if(code.length!==4){this.send(ws,"error-msg","Code must be 4 digits");return;}
      const newKey=identityKey(s.name,code),existing=await queryOne(db,"SELECT client_id FROM identities WHERE identity_key=?",newKey);if(existing&&existing.client_id!==s.clientId){this.send(ws,"error-msg","That code is already taken for this name");return;}
      const identity=s.code?await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",identityKey(s.name,s.code)):null;
      if(s.code)await run(db,"DELETE FROM identities WHERE identity_key=?",identityKey(s.name,s.code));
      await run(db,"INSERT INTO identities(identity_key,name,code,client_id,profile_id,avatar,bio,theme,followers,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(identity_key) DO UPDATE SET code=excluded.code,updated_at=excluded.updated_at",newKey,s.name,code,s.clientId,identity?.profile_id||randomId(),s.avatar,identity?.bio||"",identity?.theme||null,identity?.followers||"[]",Date.now());
      s.code=code;this.saveSession(ws,s);this.send(ws,"code-changed",{code});return;
    }
    if(event==="update-profile"){
      const old=s.name,newName=typeof d.name==="string"?(cleanString(d.name,24)||old):old;
      const conflict=await queryOne(db,"SELECT client_id FROM online_sessions WHERE lower(name)=lower(?) AND client_id<>?",newName,s.clientId);
      if(conflict){this.send(ws,"error-msg","That name is already taken");return;}
      const avatar="avatar" in d?(d.avatar===null?null:validAvatar(d.avatar)):s.avatar;
      const ident=s.code?await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",identityKey(old,s.code)):null;
      if(ident&&old.toLowerCase()!==newName.toLowerCase()){
        const identityConflict=await queryOne(db,"SELECT client_id FROM identities WHERE identity_key=?",identityKey(newName,s.code));
        if(identityConflict&&identityConflict.client_id!==s.clientId){this.send(ws,"error-msg","That name and code already belong to another account");return;}
        await run(db,"UPDATE identities SET identity_key=?,name=?,updated_at=? WHERE identity_key=?",identityKey(newName,s.code),newName,Date.now(),identityKey(old,s.code));
        await run(db,"UPDATE notifications SET username_key=? WHERE username_key=?",newName.toLowerCase(),old.toLowerCase());
      }
      await run(db,"UPDATE profiles SET name=?,avatar=?,updated_at=? WHERE client_id=?",newName,avatar,Date.now(),s.clientId);
      await run(db,"UPDATE room_members SET name=? WHERE client_id=?",newName,s.clientId);
      await run(db,"UPDATE rooms SET admin_name=? WHERE admin_client_id=?",newName,s.clientId);
      const roomRows=await queryAll(db,"SELECT id,co_admins,pending_requests,bans,invites FROM rooms");
      for(const room of roomRows){
        for(const column of ["co_admins","pending_requests","bans","invites"]){
          const entries=parseJson(room[column],[]);let changed=false;
          for(const entry of entries)if(entry.clientId===s.clientId&&entry.name!==newName){entry.name=newName;changed=true;}
          if(changed)await run(db,"UPDATE rooms SET "+column+"=? WHERE id=?",JSON.stringify(entries),room.id);
        }
      }
      s.name=newName;s.avatar=avatar;this.saveSession(ws,s);
      if(s.code)await run(db,"UPDATE identities SET avatar=?,updated_at=? WHERE identity_key=?",avatar,Date.now(),identityKey(newName,s.code));
      await run(db,"UPDATE online_sessions SET name=?,avatar=?,updated_at=? WHERE client_id=?",newName,avatar,Date.now(),s.clientId);
      this.send(ws,"profile-updated",{name:newName,avatar});
      if(old!==newName)await this.fanout("system",old+" is now known as "+newName,{scope:"all"});
      return;
    }
    if(event==="get-profile"){
      const target=d.profileId?await queryOne(db,"SELECT * FROM identities WHERE profile_id=?",d.profileId):(s.code?await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",identityKey(s.name,s.code)):null);
      if(!target){this.send(ws,"error-msg",d.profileId?"That profile couldn't be found":"Set up a 4-digit code (in your profile settings) to get a profile page");return;}
      const followers=parseJson(target.followers,[]);
      const viewer=s.profileId?await queryOne(db,"SELECT followers FROM identities WHERE profile_id=?",s.profileId):null;
      const viewerFollowers=parseJson(viewer?.followers,[]);
      const stats=await profileCounts(db,target);
      const isFollowing=!!s.profileId&&followers.includes(s.profileId),isFollowedBy=viewerFollowers.includes(target.profile_id);
      let dm=null;if(s.profileId&&target.profile_id!==s.profileId){const key=threadKey(s.profileId,target.profile_id),t=await queryOne(db,"SELECT * FROM dm_threads WHERE thread_key=?",key);dm=t?{key,accepted:!!t.accepted,pending:!t.accepted,isRequester:t.requested_by===s.profileId}:{key,accepted:false,pending:false,isRequester:false};}
      this.send(ws,"profile-data",{profileId:target.profile_id,name:target.name,avatar:target.avatar||null,bio:target.bio||"",theme:target.theme||null,...stats,isFollowing,isFollowedBy,isFriend:isFollowing&&isFollowedBy,isSelf:!!s.profileId&&target.profile_id===s.profileId,dm});return;
    }
    if(event==="update-my-bio-theme"){
      if(!s.code){this.send(ws,"error-msg","Set up an account (with a code) first");return;}
      const key=identityKey(s.name,s.code),identity=await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",key);if(!identity){this.send(ws,"error-msg","Set up an account (with a code) first");return;}
      await run(db,"UPDATE identities SET bio=?,theme=?,updated_at=? WHERE identity_key=?",typeof d.bio==="string"?cleanString(d.bio,200):identity.bio,typeof d.theme==="string"?cleanString(d.theme,24):identity.theme,Date.now(),key);
      const fresh=await queryOne(db,"SELECT * FROM identities WHERE identity_key=?",key),stats=await profileCounts(db,fresh);
      this.send(ws,"profile-data",{profileId:fresh.profile_id,name:fresh.name,avatar:fresh.avatar,bio:fresh.bio,theme:fresh.theme,...stats,isFollowing:false,isFollowedBy:false,isFriend:false,isSelf:true,dm:null});return;
    }
    if(event==="follow-profile"||event==="unfollow-profile"){
      if(!s.profileId){this.send(ws,"error-msg","Set up an account (with a code) first");return;}
      if(d.profileId===s.profileId)return;
      const target=await queryOne(db,"SELECT * FROM identities WHERE profile_id=?",d.profileId);if(!target){this.send(ws,"error-msg","That profile couldn't be found");return;}
      const followers=parseJson(target.followers,[]),was=followers.includes(s.profileId);
      const next=event==="follow-profile"?(was?followers:[...followers,s.profileId]):followers.filter(x=>x!==s.profileId);
      await run(db,"UPDATE identities SET followers=?,updated_at=? WHERE profile_id=?",JSON.stringify(next),Date.now(),d.profileId);
      if(event==="follow-profile"&&!was)await this.notifyProfile(target.profile_id,{type:"follow",ts:Date.now(),read:false,fromName:s.name,fromProfileId:s.profileId});
      const fresh=await queryOne(db,"SELECT * FROM identities WHERE profile_id=?",d.profileId),viewer=await queryOne(db,"SELECT followers FROM identities WHERE profile_id=?",s.profileId);
      const viewerFollowers=parseJson(viewer?.followers,[]),stats=await profileCounts(db,fresh),isFollowedBy=viewerFollowers.includes(fresh.profile_id);
      const isFollowing=event==="follow-profile";
      this.send(ws,"profile-data",{profileId:fresh.profile_id,name:fresh.name,avatar:fresh.avatar||null,bio:fresh.bio||"",theme:fresh.theme||null,...stats,isFollowing,isFollowedBy,isFriend:isFollowing&&isFollowedBy,isSelf:false});return;
    }
    if(event==="dm-request"||event==="dm-respond"||event==="dm-open"||event==="dm-send"||event==="dm-load-more"){
      await this.handleDm(ws,event,d,s);return;
    }
    if(event==="delete-account"){
      const profileId=s.profileId;
      if(profileId){
        const followerRows=await queryAll(db,"SELECT profile_id,followers FROM identities WHERE followers LIKE ?",'%"'+profileId+'"%');
        for(const row of followerRows){
          const followers=parseJson(row.followers,[]).filter(id=>id!==profileId);
          await run(db,"UPDATE identities SET followers=?,updated_at=? WHERE profile_id=?",JSON.stringify(followers),Date.now(),row.profile_id);
        }
        const threads=await queryAll(db,"SELECT thread_key FROM dm_threads WHERE participants LIKE ?",'%"'+profileId+'"%');
        for(const thread of threads){
          await run(db,"DELETE FROM dm_messages WHERE thread_key=?",thread.thread_key);
          await run(db,"DELETE FROM dm_threads WHERE thread_key=?",thread.thread_key);
        }
      }
      const adminRooms=await queryAll(db,"SELECT id,name FROM rooms WHERE admin_client_id=?",s.clientId);
      for(const room of adminRooms){
        const promoted=await queryOne(db,"SELECT client_id,name FROM room_members WHERE room_id=? AND role='co-admin' AND client_id<>? LIMIT 1",room.id,s.clientId);
        if(promoted){
          await run(db,"UPDATE rooms SET admin_client_id=?,admin_name=? WHERE id=?",promoted.client_id,promoted.name,room.id);
          await run(db,"UPDATE room_members SET role='admin' WHERE room_id=? AND client_id=?",room.id,promoted.client_id);
          await this.fanout("my-rooms",await myRoomsList(db,promoted.client_id),{scope:"clients",clientIds:[promoted.client_id]});
        }else{
          const members=await queryAll(db,"SELECT client_id FROM room_members WHERE room_id=?",room.id);
          for(const member of members)await this.fanout("room-deleted",{roomId:room.id},{scope:"clients",clientIds:[member.client_id]});
          await run(db,"DELETE FROM messages WHERE room_id=?",room.id);
          await run(db,"DELETE FROM room_members WHERE room_id=?",room.id);
          await run(db,"DELETE FROM rooms WHERE id=?",room.id);
        }
      }
      await run(db,"DELETE FROM room_members WHERE client_id=?",s.clientId);
      await run(db,"DELETE FROM profiles WHERE client_id=?",s.clientId);
      await run(db,"DELETE FROM identities WHERE client_id=?",s.clientId);
      await run(db,"DELETE FROM notifications WHERE username_key IN (?,?)",s.name.toLowerCase(),"profile:"+String(s.profileId||""));
      this.send(ws,"account-deleted");await this.disconnect(ws);try{ws.close(1000,"Account deleted");}catch{}return;
    }
    this.send(ws,"error-msg","That action isn't supported by this GlassChat build yet.");
  }
  async sendRoomUpdated(roomId){
    const room=await queryOne(this.env.DB,"SELECT * FROM rooms WHERE id=?",roomId);if(!room)return;
    const members=await queryAll(this.env.DB,"SELECT client_id FROM room_members WHERE room_id=?",roomId);
    for(const m of members){const info=await publicRoomInfo(this.env.DB,room,m.client_id);await this.fanout("room-updated",info,{scope:"clients",clientIds:[m.client_id]});}
  }
  async handleDm(ws,event,d,s){
    const db=this.env.DB;
    if(!s.profileId){this.send(ws,"error-msg","Set up an account (with a code) first");return;}
    if(event==="dm-request"){
      const target=await queryOne(db,"SELECT * FROM identities WHERE profile_id=?",d.profileId);if(!target||target.profile_id===s.profileId){this.send(ws,"error-msg",target?"That's you!":"That profile couldn't be found");return;}
      const key=threadKey(s.profileId,target.profile_id);let t=await queryOne(db,"SELECT * FROM dm_threads WHERE thread_key=?",key);
      if(t?.accepted){this.send(ws,"dm-thread",{key,accepted:true,pending:false,isRequester:false,otherProfileId:target.profile_id});return;}
      if(t&&!t.accepted&&t.requested_by===s.profileId){this.send(ws,"dm-thread",{key,accepted:false,pending:true,isRequester:true,otherProfileId:target.profile_id});return;}
      if(t&&!t.accepted&&t.requested_by!==s.profileId){
        await run(db,"UPDATE dm_threads SET accepted=1,updated_at=? WHERE thread_key=?",Date.now(),key);
        await this.fanout("dm-thread-status",{key,accepted:true},{scope:"profile",profileId:t.requested_by});
        await this.notifyProfile(t.requested_by,{type:"dm-accepted",ts:Date.now(),read:false,fromName:s.name,fromProfileId:s.profileId});
        this.send(ws,"dm-thread",{key,accepted:true,pending:false,isRequester:false,otherProfileId:target.profile_id});return;
      }
      await run(db,"INSERT INTO dm_threads(thread_key,participants,accepted,requested_by,messages,last_read,updated_at) VALUES(?,?,0,?,'[]','{}',?)",key,JSON.stringify([s.profileId,target.profile_id]),s.profileId,Date.now());
      await this.notifyProfile(target.profile_id,{type:"dm-request",ts:Date.now(),read:false,fromName:s.name,fromProfileId:s.profileId,threadKey:key});
      this.send(ws,"dm-thread",{key,accepted:false,pending:true,isRequester:true,otherProfileId:target.profile_id});return;
    }
    const t=await queryOne(db,"SELECT * FROM dm_threads WHERE thread_key=?",event==="dm-request"?threadKey(s.profileId,d.profileId):d.threadKey);
    if(!t||!parseJson(t.participants,[]).includes(s.profileId))return;
    if(event==="dm-respond"){
      if(t.requested_by===s.profileId)return;
      if(d.approve)await run(db,"UPDATE dm_threads SET accepted=1,updated_at=? WHERE thread_key=?",Date.now(),t.thread_key);
      else await run(db,"DELETE FROM dm_threads WHERE thread_key=?",t.thread_key);
      await this.fanout("dm-thread-status",{key:t.thread_key,accepted:!!d.approve,declined:!d.approve},{scope:"profile",profileId:t.requested_by});
      if(d.approve)await this.notifyProfile(t.requested_by,{type:"dm-accepted",ts:Date.now(),read:false,fromName:s.name,fromProfileId:s.profileId});
      this.send(ws,"dm-thread-status",{key:t.thread_key,accepted:!!d.approve,declined:!d.approve});return;
    }
    if(event==="dm-open"){
      const last=parseJson(t.last_read,{});last[s.profileId]=Date.now();await run(db,"UPDATE dm_threads SET last_read=?,updated_at=? WHERE thread_key=?",JSON.stringify(last),Date.now(),t.thread_key);
      const other=parseJson(t.participants,[]).find(p=>p!==s.profileId),identity=await queryOne(db,"SELECT name,avatar FROM identities WHERE profile_id=?",other);
      let stored=t.accepted?await queryAll(db,"SELECT id,from_profile,text,ts FROM dm_messages WHERE thread_key=? ORDER BY ts DESC LIMIT 50",t.thread_key):[];
      if(t.accepted&&!stored.length){
        const legacy=parseJson(t.messages,[]);
        for(const m of legacy)await run(db,"INSERT OR IGNORE INTO dm_messages(id,thread_key,from_profile,text,ts) VALUES(?,?,?,?,?)",m.id||randomId(),t.thread_key,m.from||s.profileId,cleanString(m.text,MAX_MSG_LEN),Number(m.ts)||Date.now());
        if(legacy.length)stored=await queryAll(db,"SELECT id,from_profile,text,ts FROM dm_messages WHERE thread_key=? ORDER BY ts DESC LIMIT 50",t.thread_key);
      }
      stored.reverse();
      const count=t.accepted?await queryOne(db,"SELECT count(*) AS n FROM dm_messages WHERE thread_key=?",t.thread_key):{n:0};
      this.send(ws,"dm-thread-full",{key:t.thread_key,accepted:!!t.accepted,otherProfileId:other,otherName:identity?.name||"Someone",otherAvatar:identity?.avatar||null,messages:stored.map(m=>({id:m.id,from:m.from_profile,text:m.text,ts:m.ts})),hasMore:(count?.n||0)>stored.length});return;
    }
    if(event==="dm-load-more"){
      if(!t.accepted)return;
      const before=Number(d.before)||Number.MAX_SAFE_INTEGER;
      const rows=await queryAll(db,"SELECT id,from_profile,text,ts FROM dm_messages WHERE thread_key=? AND ts<? ORDER BY ts DESC LIMIT 50",t.thread_key,before);
      rows.reverse();
      const count=await queryOne(db,"SELECT count(*) AS n FROM dm_messages WHERE thread_key=? AND ts<?",t.thread_key,before);
      this.send(ws,"dm-more",{key:t.thread_key,messages:rows.map(m=>({id:m.id,from:m.from_profile,text:m.text,ts:m.ts})),hasMore:(count?.n||0)>rows.length});return;
    }
    if(event==="dm-send"){
      if(!t.accepted)return;if(this.rateLimit(s,ws)){this.send(ws,"error-msg","Slow down a little");return;}
      const clean=cleanString(d.text,MAX_MSG_LEN);if(!clean)return;
      const msg={id:randomId(),from:s.profileId,text:clean,ts:Date.now()};
      await run(db,"INSERT INTO dm_messages(id,thread_key,from_profile,text,ts) VALUES(?,?,?,?,?)",msg.id,t.thread_key,s.profileId,clean,msg.ts);
      const last=parseJson(t.last_read,{});last[s.profileId]=Date.now();
      await run(db,"UPDATE dm_threads SET last_read=?,updated_at=? WHERE thread_key=?",JSON.stringify(last),Date.now(),t.thread_key);
      const participants=parseJson(t.participants,[]);
      for(const pid of participants)await this.fanout("dm-message",{key:t.thread_key,message:msg},{scope:"profile",profileId:pid});
    }
  }
}
