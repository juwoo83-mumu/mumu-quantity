// Owner-only independent read of exact-room work for the selected DELIVERY date.
// Do not depend on account ledger, pending history scans or dispatch status.
// This endpoint NEVER charges or changes quantity records.
import {createClient} from '@supabase/supabase-js';
import {validDate} from './settlement-targets.js';

const todayKST=()=>new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'
}).format(new Date());
export const roomWorkBounds=day=>{
 const from=Date.parse(day+'T00:00:00+09:00')-60*86400000;
 const to=Date.parse(day+'T00:00:00+09:00')+86400000;
 return [new Date(from).toISOString(),new Date(to).toISOString()];
};

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Vary','Authorization');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const day=req.query?.date,roomId=req.query?.room_id;
 if(!validDate(day,todayKST()))
  return res.status(400).json({error:'정산 조회 날짜는 최근 30일 안에서 선택해 주세요.'});
 if(typeof roomId!=='string'||!/^dispatch:[a-zA-Z0-9_-]{4,160}$/.test(roomId))
  return res.status(400).json({error:'숙소 ID를 확인해 주세요.'});
 const authHeader=String(req.headers.authorization||'');
 if(!authHeader.startsWith('Bearer ')||authHeader.length<=8)
  return res.status(401).json({error:'대표자 로그인 후 정산할 작업을 조회할 수 있습니다.'});
 const url=process.env.VITE_SUPABASE_URL,anon=process.env.VITE_SUPABASE_ANON_KEY;
 const service=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||
  process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!anon||!service)return res.status(503).json({error:'작업내역 서버 연결 설정을 확인해 주세요.'});
 try{
  const accessToken=authHeader.slice(7);
  const client=createClient(url,anon,{
   auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:authHeader}}
  });
  const {data:user,error:authError}=await client.auth.getUser(accessToken);
  if(authError||!user?.user?.id)return res.status(401).json({error:'로그인이 만료됐습니다.'});
  const {data:profile,error:profileError}=await client.from('profiles')
   .select('role,approved').eq('id',user.user.id).single();
  if(profileError||profile?.role!=='owner'||profile?.approved!==true)
   return res.status(403).json({error:'대표자만 작업내역을 확인할 수 있습니다.'});

  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:room,error:roomError}=await admin.from('delivery_address_directory')
   .select('id,source,active').eq('id',roomId).maybeSingle();
  if(roomError)throw Error('숙소 확인 조회 실패');
  if(!room||room.source!=='dispatch'||room.active===false)
   return res.status(404).json({error:'해당 숙소를 주소록에서 찾지 못했습니다.'});
  const [from,to]=roomWorkBounds(day);
  const entries=[];
  for(let offset=0;offset<3000;offset+=1000){
   const {data,error}=await admin.from('entries')
    .select('id,address,duvet,small,large,created_at,delivery_address_id')
    .eq('delivery_address_id',roomId)
    .gte('created_at',from).lt('created_at',to)
    .order('created_at',{ascending:false}).order('id',{ascending:false})
    .range(offset,offset+999);
   if(error)throw Error('숙소 작업내역 직접 조회 실패');
   entries.push(...(data||[]));
   if(!data||data.length<1000)break;
  }
  if(entries.length>=3000)return res.status(503).json({error:'숙소 작업내역이 조회 한도를 초과했습니다.'});
  const entryIds=entries.map(row=>row.id),completedIds=new Set();
  for(let i=0;i<entryIds.length;i+=100){
   const ids=entryIds.slice(i,i+100);
   const [charges,prior]=await Promise.all([
    admin.from('settlement_charge_entries').select('entry_id').in('entry_id',ids),
    admin.from('settlement_prior_completed_entries').select('entry_id').in('entry_id',ids)
   ]);
   if(charges.error||prior.error)throw Error('작업의 정산완료 상태 조회 실패');
   for(const row of [...(charges.data||[]),...(prior.data||[])])completedIds.add(row.entry_id);
  }
  return res.status(200).json({
   date:day,room_id:roomId,entries,completedEntryIds:[...completedIds],total:entries.length,
   pending:entries.length-completedIds.size
  });
 }catch(e){return res.status(503).json({error:e?.message||'숙소 작업내역 직접 조회 실패'});}
}
