// Hacker Bel Araby backend (Cloudflare Worker, free tier)
// Secrets (Worker Settings > Variables, encrypted): TIKTOK_PROD_SECRET, TIKTOK_SANDBOX_SECRET
// Optional vars: TIKTOK_PROD_KEY, TIKTOK_SANDBOX_KEY, ALLOWED_ORIGIN
// Stateless encrypted sessions (AES-GCM, key derived from the TikTok client secret):
// survive isolate restarts / different isolates, no KV or extra binding needed.
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const ub64u=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const sessKey=async secret=>crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hba-session:'+secret)),{name:'AES-GCM'},false,['encrypt','decrypt']);
async function makeSession(secret,data){const iv=crypto.getRandomValues(new Uint8Array(12));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await sessKey(secret),new TextEncoder().encode(JSON.stringify(data)));return b64u(iv)+'.'+b64u(ct)}
async function readSession(env,session){if(!session||!session.includes('.'))return null;const[a,b]=session.split('.');for(const secret of[env.TIKTOK_SANDBOX_SECRET,env.TIKTOK_PROD_SECRET]){if(!secret)continue;try{const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:ub64u(a)},await sessKey(secret),ub64u(b));return JSON.parse(new TextDecoder().decode(pt))}catch(_){}}return null}
const cors=env=>({'Access-Control-Allow-Origin':env.ALLOWED_ORIGIN||'https://azizragab.github.io','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type'});
const json=(env,d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json',...cors(env)}});
const creds=(env,e)=>e==='sandbox'?{key:env.TIKTOK_SANDBOX_KEY||'sbawlpp7pbwyj7en3v',secret:env.TIKTOK_SANDBOX_SECRET}:{key:env.TIKTOK_PROD_KEY||'awn326tw6zab4iem',secret:env.TIKTOK_PROD_SECRET};
export default{async fetch(req,env){const u=new URL(req.url);
if(req.method==='OPTIONS')return new Response(null,{headers:cors(env)});
if(u.pathname==='/health')return json(env,{ok:true,service:'hacker-bel-araby'});
try{
if(u.pathname==='/auth/exchange'&&req.method==='POST'){const{ code,env:e }=await req.json();const c=creds(env,e);
if(!c.secret)return json(env,{error:'backend secret not configured'},500);
const body=new URLSearchParams({client_key:c.key,client_secret:c.secret,code:code,grant_type:'authorization_code',redirect_uri:'https://azizragab.github.io/hacker-bel-araby/callback.html'});
const r=await fetch('https://open.tiktokapis.com/v2/oauth/token/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body});const d=await r.json();
if(!d.access_token)return json(env,{error:'token exchange failed',detail:d},400);
let name='';try{const ui=await(await fetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name',{headers:{Authorization:'Bearer '+d.access_token}})).json();name=ui.data&&ui.data.user?ui.data.user.display_name:''}catch(_){}
const session=await makeSession(c.secret,{token:d.access_token,open_id:d.open_id,env:e||'prod',exp:Date.now()+Math.min((d.expires_in||86400),4*3600)*1000});
return json(env,{session:session,open_id:d.open_id,display_name:name})}
if(u.pathname==='/post'&&req.method==='POST'){const fd=await req.formData();const s=await readSession(env,fd.get('session'));
if(!s||s.exp<Date.now())return json(env,{error:'session expired, log in again'},401);
const file=fd.get('video');if(!file)return json(env,{error:'video file required'},400);
const mode=fd.get('mode')||'publish',size=file.size,chunk=Math.min(size,10*1024*1024),count=Math.ceil(size/chunk);
const source_info={source:'FILE_UPLOAD',video_size:size,chunk_size:chunk,total_chunk_count:count};
const endpoint=mode==='publish'?'https://open.tiktokapis.com/v2/post/publish/video/init/':'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';
const payload=mode==='publish'?{post_info:{title:fd.get('title')||'درس أمن سيبراني بالعربي',privacy_level:fd.get('privacy_level')||'SELF_ONLY',disable_duet:false,disable_comment:false,disable_stitch:false,video_cover_timestamp_ms:1000},source_info:source_info}:{source_info:source_info};
const r=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json; charset=UTF-8'},body:JSON.stringify(payload)});const d=await r.json();
const data=d.data||{};if(!data.upload_url)return json(env,{error:'init failed',detail:d},400);
const bytes=await file.arrayBuffer();
for(let i=0;i<count;i++){const start=i*chunk,end=Math.min(size,start+chunk)-1;
const up=await fetch(data.upload_url,{method:'PUT',headers:{'Content-Type':file.type||'video/mp4','Content-Length':String(end-start+1),'Content-Range':'bytes '+start+'-'+end+'/'+size},body:bytes.slice(start,end+1)});
if(!up.ok&&up.status!==206)return json(env,{error:'upload chunk failed',status:up.status},400)}
return json(env,{ok:true,mode:mode,publish_id:data.publish_id})}
return json(env,{error:'not found'},404)}catch(e){return json(env,{error:String(e)},500)}}};
// Deployed free via Cloudflare Workers Builds from GitHub.

