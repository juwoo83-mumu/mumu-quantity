// Read-only owner endpoint: actual work registered on a selected KST calendar
// day. This is NOT the delivery list and does not create invoices.
import {createClient} from '@supabase/supabase-js';
import {validDate} from './settlement-targets.js';

const kstDay=()=>new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'
}).format(new Date());

export const workDateBounds=day=>{
 const start=Date.parse(day+'T00:00:00+09:00');
 return [new Date(start).toISOString(),new Date(start+86400000).toISOString()];
};

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Vary','Authorization');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const day=req.query?.date;
 if(!validDate(day,kstDay()))
  return res.status(400).json({error:'작업내역 조회 날짜는 최근 30일 이내여야 합니다.'});
 const authHeader=String(req.headers.authorization||'');
 if(!authHeader.startsWith('Bearer ')||authHeader.length<=8)
  return res.status(401).json({error:'대표자 로그인 후 작업내역을 조회해 주세요.'});
 const url=process.env.VITE_SUPABASE_URL,anon=process.env.VITE_SUPABASE_ANON_KEY;
 const serviceKey=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||
  process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!anon||!serviceKey)
  return res.status(503).json({error:'수량 조회 서버 설정을 확인해 주세요.'});
 try{
  const token=authHeader.slice(7);
  const authenticated=createClient(url,anon,{
   auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:authHeader}}
  });
  const {data:identity,error:authError}=await authenticated.auth.getUser(token);
  if(authError||!identity?.user?.id)
   return res.status(401).json({error:'로그인이 만료됐습니다. 다시 로그인해 주세요.'});
  const {data:profile,error:profileError}=await authenticated.from('profiles')
   .select('role,approved').eq('id',identity.user.id).single();
  if(profileError||!profile?.approved||profile.role!=='owner')
   return res.status(403).json({error:'대표자 계정만 작업내역을 조회할 수 있습니다.'});

  const admin=createClient(url,serviceKey,{
   auth:{persistSession:false,autoRefreshToken:false}
  });
  const [from,to]=workDateBounds(day);
  const entries=[];
  for(let offset=0;offset<10000;offset+=1000){
   const {data,error}=await admin.from('entries')
    .select('id,address,duvet,small,large,created_at,delivery_address_id')
    .gte('created_at',from).lt('created_at',to)
    .order('created_at',{ascending:false}).order('id',{ascending:false})
    .range(offset,offset+999);
   if(error)throw new Error('작업 수량 데이터 조회 실패');
   entries.push(...(data||[]));
   if(!data||data.length<1000)break;
  }
  if(entries.length>=10000)
   return res.status(503).json({error:'작업내역이 조회 한도를 초과했습니다. 서버 설정을 확인해 주세요.'});
  return res.status(200).json({date:day,entries,count:entries.length});
 }catch(err){
  return res.status(503).json({error:err?.message||'작업내역 조회 서버 연결 실패'});
 }
}
