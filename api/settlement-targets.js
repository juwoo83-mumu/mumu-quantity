// Owner-only, server-to-server projection of the actual delivery list.
// Never decides targets from quantity entries or driver completion status.
import {createClient} from '@supabase/supabase-js';

const kstDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const validDate=(selected,today)=>{
 if(typeof selected!=='string'||!/^\d{4}-\d\d-\d\d$/.test(selected))return false;
 const d=new Date(selected+'T00:00:00Z'),current=new Date(today+'T00:00:00Z');
 return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===selected
  &&d<=current&&(current-d)/86400000<=30;
};

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const day=req.query?.date;
 if(!validDate(day,kstDay()))return res.status(400).json({error:'정산 배송리스트는 최근 30일까지만 조회할 수 있습니다.'});
 const url=process.env.VITE_SUPABASE_URL,anon=process.env.VITE_SUPABASE_ANON_KEY;
 const serviceKey=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const exportUrl=process.env.DISPATCH_ADDRESS_EXPORT_URL,exportToken=process.env.DISPATCH_ADDRESS_EXPORT_TOKEN;
 if(!url||!anon||!serviceKey||!exportUrl||!exportToken)
  return res.status(503).json({error:'배송리스트 연동 서버 설정이 없습니다.'});
 const authHeader=String(req.headers.authorization||'');
 if(!authHeader.startsWith('Bearer '))return res.status(401).json({error:'대표자 로그인 후 이용해 주세요.'});
 try{
  const token=authHeader.slice(7);
  const authDb=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:authHeader}}});
  const {data:session,error:authError}=await authDb.auth.getUser(token);
  if(authError||!session?.user?.id)return res.status(401).json({error:'로그인이 만료되었습니다.'});
  const {data:profile,error:profileError}=await authDb.from('profiles').select('role,approved').eq('id',session.user.id).single();
  if(profileError||!profile?.approved||profile.role!=='owner')
   return res.status(403).json({error:'대표자만 정산 배송리스트를 조회할 수 있습니다.'});
  const privateUrl=new URL(exportUrl);
  if(privateUrl.protocol!=='https:')throw new Error('연동 서버 HTTPS 설정이 필요합니다.');
  const endpoint=new URL('/api/integrations/settlement-list',privateUrl.origin);
  endpoint.searchParams.set('date',day);
  const headers={Authorization:'Bearer '+exportToken};
  if(process.env.DISPATCH_VERCEL_BYPASS_TOKEN)
   headers['x-vercel-protection-bypass']=process.env.DISPATCH_VERCEL_BYPASS_TOKEN;
  let response;
  try{
   response=await fetch(endpoint,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(12000)});
  }catch{throw new Error('배송관리의 당일 배송리스트를 가져오지 못했습니다.');}
  if(!response.ok){
   if(response.status===400)throw new Error('선택 날짜의 배송리스트 저장 이력을 확인해 주세요.');
   throw new Error('배송관리 배송리스트 연동이 실패했습니다.');
  }
  const payload=await response.json();
  if(payload?.date!==day||!Array.isArray(payload.rooms)||payload.rooms.length>5000)
   throw new Error('배송리스트 응답 형식이 올바르지 않습니다.');
  const ids=[...new Set(payload.rooms.map(r=>String(r?.id||'').trim()))];
  if(ids.some(id=>!id||id.length>250))throw new Error('배송리스트 숙소 ID를 확인해 주세요.');
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const existing=new Set();
  for(let i=0;i<ids.length;i+=100){
   const {data,error}=await admin.from('delivery_address_directory').select('id').in('id',ids.slice(i,i+100).map(id=>'dispatch:'+id)).limit(100);
   if(error)throw new Error('숙소 주소록 조회에 실패했습니다.');
   for(const row of data||[])existing.add(row.id);
  }
  const matched=ids.map(id=>'dispatch:'+id).filter(id=>existing.has(id));
  const missing=ids.length-matched.length;
  if(ids.length>0&&matched.length===0)throw new Error('배송리스트 숙소가 수량관리 주소록에 연결되지 않았습니다.');
  if(matched.length){
   const {error}=await admin.from('settlement_delivery_targets').upsert(
    matched.map(room_id=>({delivery_date:day,room_id,source:String(payload.source||'today-list').slice(0,40),synced_at:new Date().toISOString()})),
    {onConflict:'delivery_date,room_id'});
   if(error)throw new Error('정산대상 배송리스트를 저장하지 못했습니다.');
  }
  const {data:targets,error:readError}=await admin.from('settlement_delivery_targets')
   .select('room_id').eq('delivery_date',day).limit(5000);
  if(readError)throw new Error('정산대상 배송리스트를 읽지 못했습니다.');
  return res.status(200).json({day,roomIds:(targets||[]).map(x=>x.room_id),
    deliveryCount:ids.length,missing,source:payload.source||'today-list'});
 }catch(err){
  return res.status(503).json({error:err?.message||'배송리스트 연동을 확인해 주세요.'});
 }
}
