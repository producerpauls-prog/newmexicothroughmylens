const PRICE=2500, ORIGIN='https://newmexicothroughmylens.com', PURPOSE='nm-digital-personal-v1';
const valid=id=>typeof id==='string'&&/^NM-\d{3,9}$/.test(id);
const configured=env=>!!env.DIGITAL_DOWNLOADS&&/^(sk|rk)_(test|live)_/.test(env.DIGITAL_STRIPE_SECRET_KEY||'');
const ready=env=>env.DIGITAL_SALES_ENABLED==='true'&&configured(env);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const error=(message,status)=>json({error:message},status);
async function stripe(env,path,form){const res=await fetch('https://api.stripe.com/v1/'+path,{method:form?'POST':'GET',headers:{Authorization:'Bearer '+env.DIGITAL_STRIPE_SECRET_KEY,...(form?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(form?{body:form}:{})});if(!res.ok)throw Error('Stripe request failed');return res.json()}
async function catalog(env){
 const ids=[];let cursor;do{const page=await env.DIGITAL_DOWNLOADS.list({prefix:'approved/',cursor});for(const obj of page.objects){const id=obj.key.match(/^approved\/(NM-\d{3,9})\.jpg$/)?.[1];if(id&&obj.size>0)ids.push(id)}cursor=page.truncated?page.cursor:undefined}while(cursor);return ids.sort((a,b)=>Number(a.slice(3))-Number(b.slice(3)));
}
export async function onRequestPost({request,env}){
 try{
 if(request.headers.get('Origin')!==new URL(request.url).origin)return error('Invalid request origin',403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return error('Invalid content type',415);
 const raw=await request.text();if(raw.length>2048)return error('Invalid request',400);
 let body;try{body=JSON.parse(raw)}catch{return error('Invalid request',400)}
 if(body.action==='catalog'){
  if(!env.DIGITAL_DOWNLOADS)return error('Digital catalog not configured',503);
  return json({ids:await catalog(env),enabled:ready(env)});
 }
 if(body.action==='checkout'){
  if(!ready(env))return error('Digital sales are not open yet.',503);
  if(!valid(body.id))return error('Unknown photograph',400);
  const obj=await env.DIGITAL_DOWNLOADS.head('approved/'+body.id+'.jpg');if(!obj||!obj.size)return error('Photograph not available',404);
  const form=new URLSearchParams({mode:'payment','payment_method_types[0]':'card','line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(PRICE),'line_items[0][price_data][product_data][name]':'Digital photograph '+body.id+' · Personal-use license','line_items[0][quantity]':'1','metadata[purpose]':PURPOSE,'metadata[photo_id]':body.id,'success_url':ORIGIN+'/digital-downloads.html?session_id={CHECKOUT_SESSION_ID}','cancel_url':ORIGIN+'/digital-downloads.html','custom_text[submit][message]':'Edited JPEG for personal display and home printing only. No physical item or copyright transfer.'});
  const s=await stripe(env,'checkout/sessions',form);if(typeof s.url!=='string'||!s.url.startsWith('https://checkout.stripe.com/'))throw Error('No Stripe checkout URL');return json({url:s.url});
 }
 if(body.action==='download'){
  if(!configured(env))return error('Digital delivery unavailable. Contact support with your receipt.',503);
  if(typeof body.session!=='string'||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(body.session)||body.session.length>250)return error('Invalid purchase reference',400);
  const s=await stripe(env,'checkout/sessions/'+encodeURIComponent(body.session)+'?expand%5B%5D=payment_intent.latest_charge');
  const id=s.metadata?.photo_id, charge=s.payment_intent?.latest_charge;
  if(s.metadata?.purpose!==PURPOSE||!valid(id)||s.mode!=='payment'||s.status!=='complete'||s.payment_status!=='paid'||s.currency!=='usd'||s.amount_subtotal!==PRICE||s.amount_total<PRICE||!charge||charge.disputed||charge.refunded||charge.amount_refunded>0||!charge.paid)return error('Payment not verified. Contact support with your receipt.',403);
  if(s.livemode!==/^(sk|rk)_live_/.test(env.DIGITAL_STRIPE_SECRET_KEY))return error('Payment environment does not match',403);
  const obj=await env.DIGITAL_DOWNLOADS.get('approved/'+id+'.jpg');if(!obj)return error('Purchased file unavailable. Contact support with your receipt.',404);
  return new Response(obj.body,{headers:{'Content-Type':'image/jpeg','Content-Disposition':'attachment; filename="'+id+'.jpg"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 }
 return error('Unknown action',400);
 }catch(e){console.error('Digital shop operation failed');return error('Digital service unavailable. Please contact support.',503)}
}
