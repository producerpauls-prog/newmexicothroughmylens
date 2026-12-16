const PRICE=2500;
const ORIGIN='https://newmexicothroughmylens.com';
const ID=/^NM-\d{3,9}$/;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const stripe=async(env,path,init={})=>fetch('https://api.stripe.com/v1/'+path,{...init,headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,...init.headers}});
const enabled=env=>env.DIGITAL_ENABLED!=='false'&&/^([rs]k)_live_/.test(env.STRIPE_SECRET_KEY)&&env.DIGITAL_ASSETS&&env.STRIPE_SECRET_KEY;
// Existing gallery predates automated uploads. Read both catalogs from this deployment.
const original=["NM-001","NM-006","NM-007","NM-008","NM-009","NM-010","NM-011","NM-012","NM-013","NM-014","NM-015","NM-016","NM-017","NM-018","NM-019","NM-020","NM-021","NM-022","NM-023","NM-024","NM-026","NM-027","NM-028","NM-029","NM-030","NM-031","NM-032","NM-033","NM-034","NM-035","NM-036","NM-037","NM-038","NM-039","NM-040","NM-041","NM-042","NM-043","NM-044","NM-045","NM-046","NM-047"];
async function catalogIds(env){
 const read=async path=>{
  const response=await env.ASSETS.fetch(new Request(ORIGIN+'/'+path));
  if(!response.ok)throw Error('Catalog unavailable');
  const {photos}=await response.json();
  if(!Array.isArray(photos))throw Error('Invalid catalog');
  return photos;
 };
 const [uploads,figures]=await Promise.all([read('photos.json'),read('figure-studies.json')]);
 const blocked=new Set(['NM-002','NM-025','NM-049',...figures.map(p=>String(p.id).toUpperCase())]);
 const ids=new Set(original);
 for(const p of uploads){
  const id=String(p.id).toUpperCase();
  if(p.published!==true||p.adultConsentConfirmed||p.figureStudy||p.digitalSalesAuthorized===false)blocked.add(id);
  else if(ID.test(id))ids.add(id);
 }
 return [...ids].filter(id=>!blocked.has(id)).sort((a,b)=>Number(a.slice(3))-Number(b.slice(3)));
}
async function prepare(env,id){
 const bucket=env.DIGITAL_ASSETS;
 const existing=await bucket.head(key(id));
 if(existing)return existing.size>=10000;
 const r=await env.ASSETS.fetch(new Request(ORIGIN+'/print-assets/'+id+'.jpg'));
 if(!r.ok||!r.headers.get('Content-Type')?.startsWith('image/jpeg'))return false;
 const bytes=new Uint8Array(await r.arrayBuffer());
 if(bytes.length<10000||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return false;
 await bucket.put(key(id),bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'image/jpeg'}});
 return (await bucket.head(key(id)))?.size===bytes.length;
}
const key=id=>'digital/'+id+'.jpg';
export async function onRequestGet({request,env}){
 const u=new URL(request.url), action=u.searchParams.get('action');
 if(action==='catalog'){
  if(!enabled(env))return json({enabled:false,photos:[]});
  if(u.origin!==ORIGIN)return json({enabled:false,photos:[]});
  const available=await catalogIds(env);
  const stored=await env.DIGITAL_ASSETS.list({prefix:'digital/',limit:1000});
  const ready=new Set(stored.objects.filter(o=>o.size>=10000).map(o=>o.key));
  const offset=Number(u.searchParams.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>available.length)return json({error:'Invalid offset'},400);
  // Bound memory and storage requests while copying the initial catalog.
  let copied=0, next=null;
  for(let i=offset;i<available.length;i++){
   const id=available[i];
   if(ready.has(key(id)))continue;
   if(copied===4){next=i;break}
   copied++;
   if(await prepare(env,id).catch(()=>false))ready.add(key(id));
  }
  return json({enabled:true,photos:available.filter(id=>ready.has(key(id))),next,total:available.length});
 }
 if(action==='comments'){
  if(!env.DIGITAL_ASSETS)return json({comments:[]});
  const list=await env.DIGITAL_ASSETS.list({prefix:'comments/approved/',limit:100});
  const comments=await Promise.all(list.objects.map(async o=>{try{return await (await env.DIGITAL_ASSETS.get(o.key)).json()}catch{return null}}));
  return json({accepting:env.COMMENTS_ENABLED!=='false',comments:comments.filter(Boolean)});
 }
 if(action==='recent'){
  const orders=[];
  if(env.DIGITAL_ASSETS){
   const cookies=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim().match(/^nm_dl_([a-f0-9-]{36})=([a-f0-9-]{36})$/)).filter(Boolean).slice(-20);
   for(const [,purchase,secret] of cookies){
    const entry=await env.DIGITAL_ASSETS.get('orders/'+purchase+'.json');
    if(!entry)continue;
    const record=await entry.json();
    if(record.owner===await sha(secret)&&record.session&&ID.test(record.photo))orders.push({photo:record.photo,session:record.session});
   }
  }
  return json({orders});
 }
 if(action!=='download'||!env.DIGITAL_ASSETS||!env.STRIPE_SECRET_KEY)return json({error:'Unavailable'},503);
 const sid=u.searchParams.get('session_id')||'';
 if(!/^cs_(live|test)_[A-Za-z0-9]+$/.test(sid))return json({error:'Invalid session'},400);
 const res=await stripe(env,'checkout/sessions/'+encodeURIComponent(sid)+'?expand[]=payment_intent.latest_charge');
 if(!res.ok)return json({error:'Could not verify payment'},502);
 const s=await res.json();
 const purchase=s.metadata?.purchase;
 if(!/^[a-f0-9-]{36}$/.test(purchase||''))return json({error:'Not a digital purchase'},403);
 const cookie=(request.headers.get('Cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('nm_dl_'+purchase+'='))?.split('=')[1];
 if(!cookie||await sha(cookie)!==s.metadata?.owner)return json({error:'Open the download in the browser that purchased it'},403);
 const id=s.metadata?.photo;
 if(s.metadata?.kind!=='digital-v1'||s.mode!=='payment'||s.status!=='complete'||s.payment_status!=='paid'||s.currency!=='usd'||s.amount_subtotal!==PRICE||s.amount_total!==PRICE||s.payment_intent?.status!=='succeeded'||s.payment_intent?.latest_charge?.refunded!==false||s.payment_intent?.latest_charge?.amount_refunded!==0||s.payment_intent?.latest_charge?.disputed!==false||!ID.test(id))return json({error:'Payment not confirmed or no longer eligible'},403);
 const o=await env.DIGITAL_ASSETS.get(key(id));
 if(!o)return json({error:'File temporarily unavailable; contact support'},503);
 return new Response(o.body,{headers:{'Content-Type':'image/jpeg','Content-Disposition':'attachment; filename="'+id+'.jpg"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
export async function onRequestPost({request,env}){
 if(request.headers.get('Origin')!==ORIGIN)return json({error:'Invalid origin'},403);
 if(Number(request.headers.get('Content-Length')||0)>4096)return json({error:'Too large'},413);
 let data;try{const body=await request.text();if(body.length>4096)return json({error:'Too large'},413);data=JSON.parse(body)}catch{return json({error:'Invalid request'},400)}
 if(data.action==='comment'){
  if(!env.DIGITAL_ASSETS||env.COMMENTS_ENABLED==='false')return json({error:'Comments are unavailable'},503);
  const name=String(data.name||'').trim(), comment=String(data.comment||'').trim();
  if(data.website||name.length<1||name.length>60||comment.length<3||comment.length>500)return json({error:'Check your name and comment'},400);
  const id=await sha(env.STRIPE_SECRET_KEY+'|'+request.headers.get('CF-Connecting-IP')+'|'+Math.floor(Date.now()/600000));
  const saved=await env.DIGITAL_ASSETS.put('comments/pending/'+id+'.json',JSON.stringify({name,comment,createdAt:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:'*'}});
  if(!saved)return json({error:'Please wait ten minutes between comments.'},429);
  return json({message:'Thank you! Your comment is awaiting review.'},201);
 }
 if(data.action!=='checkout'||!enabled(env))return json({error:'Downloads are not available yet'},503);
 const id=String(data.photo||'');
 const available=await catalogIds(env);
 if(!available.includes(id)||data.acceptLicense!==true||!await env.DIGITAL_ASSETS.head(key(id)))return json({error:'Photo unavailable or license not accepted'},400);
 const purchase=String(data.purchase||''),secret=String(data.secret||'');
 if(!/^[a-f0-9-]{36}$/.test(purchase)||! /^[a-f0-9-]{36}$/.test(secret))return json({error:'Invalid order'},400);
 const owner=await sha(secret);
 const orderKey='orders/'+purchase+'.json';
 const existing=await env.DIGITAL_ASSETS.get(orderKey);
 if(existing){const record=await existing.json();if(record.owner!==owner||record.photo!==id)return json({error:'Order conflict'},409);}
 else await env.DIGITAL_ASSETS.put(orderKey,JSON.stringify({owner,photo:id}));
 const params=new URLSearchParams({mode:'payment',success_url:ORIGIN+'/downloads?session_id={CHECKOUT_SESSION_ID}',cancel_url:ORIGIN+'/downloads','line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(PRICE),'line_items[0][price_data][product_data][name]':'Personal-use digital photograph '+id,'line_items[0][quantity]':'1','metadata[kind]':'digital-v1','metadata[photo]':id,'metadata[purchase]':purchase,'metadata[owner]':owner});
 const response=await stripe(env,'checkout/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'digital-'+purchase},body:params});
 if(!response.ok)return json({error:'Checkout unavailable; please retry'},502);
 const session=await response.json();
 if(!session.url||!session.id?.startsWith('cs_live_'))return json({error:'Please start a new checkout.'},409);
 const check=await stripe(env,'checkout/sessions/'+encodeURIComponent(session.id)+'?expand[]=payment_intent.latest_charge');
 if(!check.ok)return json({error:'Payment verification unavailable.'},503);
 const verified=await check.json();
 if(verified.metadata?.owner!==owner||verified.metadata?.photo!==id||verified.amount_total!==PRICE||verified.currency!=='usd'||verified.status!=='open')return json({error:'Could not confirm checkout details.'},503);
 await env.DIGITAL_ASSETS.put(orderKey,JSON.stringify({owner,photo:id,session:session.id}));
 return Response.json({url:session.url},{headers:{'Cache-Control':'no-store','Set-Cookie':'nm_dl_'+purchase+'='+secret+'; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax; Path=/api/digital'}});
}
