const PRICE=2500;
const ORIGIN='https://newmexicothroughmylens.com';
const ID=/^NM-\d{3,9}$/;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const stripe=async(env,path,init={})=>fetch('https://api.stripe.com/v1/'+path,{...init,headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,...init.headers}});
const enabled=env=>env.DIGITAL_ENABLED==='true'&&env.DIGITAL_ASSETS&&env.STRIPE_SECRET_KEY;
const key=id=>'digital/'+id+'.jpg';
export async function onRequestGet({request,env}){
 const u=new URL(request.url), action=u.searchParams.get('action');
 if(action==='catalog'){
  if(!enabled(env))return json({enabled:false,photos:[]});
  const list=await env.DIGITAL_ASSETS.list({prefix:'digital/',limit:1000});
  return json({enabled:true,photos:list.objects.map(o=>o.key.match(/^digital\/(NM-\d{3,9})\.jpg$/)?.[1]).filter(Boolean)});
 }
 if(action==='comments'){
  if(!env.DIGITAL_ASSETS)return json({comments:[]});
  const list=await env.DIGITAL_ASSETS.list({prefix:'comments/approved/',limit:100});
  const comments=await Promise.all(list.objects.map(async o=>{try{return await (await env.DIGITAL_ASSETS.get(o.key)).json()}catch{return null}}));
  return json({accepting:env.COMMENTS_ENABLED==='true',comments:comments.filter(Boolean)});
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
  if(!env.DIGITAL_ASSETS||env.COMMENTS_ENABLED!=='true')return json({error:'Comments are unavailable'},503);
  const name=String(data.name||'').trim(), comment=String(data.comment||'').trim();
  if(data.website||name.length<1||name.length>60||comment.length<3||comment.length>500)return json({error:'Check your name and comment'},400);
  const id=crypto.randomUUID();await env.DIGITAL_ASSETS.put('comments/pending/'+id+'.json',JSON.stringify({name,comment,createdAt:new Date().toISOString()}));
  return json({message:'Thank you! Your comment is awaiting review.'},201);
 }
 if(data.action!=='checkout'||!enabled(env))return json({error:'Downloads are not available yet'},503);
 const id=String(data.photo||'');
 if(!ID.test(id)||data.acceptLicense!==true||!await env.DIGITAL_ASSETS.head(key(id)))return json({error:'Photo unavailable or license not accepted'},400);
 const purchase=String(data.purchase||''),secret=String(data.secret||'');
 if(!/^[a-f0-9-]{36}$/.test(purchase)||! /^[a-f0-9-]{36}$/.test(secret))return json({error:'Invalid order'},400);
 const owner=await sha(secret);
 const orderKey='orders/'+purchase+'.json';
 const existing=await env.DIGITAL_ASSETS.get(orderKey);
 if(existing){const record=await existing.json();if(record.owner!==owner||record.photo!==id)return json({error:'Order conflict'},409);}
 else await env.DIGITAL_ASSETS.put(orderKey,JSON.stringify({owner,photo:id}));
 const params=new URLSearchParams({mode:'payment',success_url:ORIGIN+'/downloads.html?session_id={CHECKOUT_SESSION_ID}',cancel_url:ORIGIN+'/downloads.html','line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(PRICE),'line_items[0][price_data][product_data][name]':'Personal-use digital photograph '+id,'line_items[0][quantity]':'1','metadata[kind]':'digital-v1','metadata[photo]':id,'metadata[purchase]':purchase,'metadata[owner]':owner});
 const response=await stripe(env,'checkout/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'digital-'+purchase},body:params});
 if(!response.ok)return json({error:'Checkout unavailable; please retry'},502);
 const session=await response.json();
 await env.DIGITAL_ASSETS.put(orderKey,JSON.stringify({owner,photo:id,session:session.id}));
 return Response.json({url:session.url},{headers:{'Cache-Control':'no-store','Set-Cookie':'nm_dl_'+purchase+'='+secret+'; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax; Path=/api/digital'}});
}
