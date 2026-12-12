// Settlement completion proof; only approved business owners may query this.
import {createClient} from '@supabase/supabase-js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET')return res.status(405).json({error:'GET only'});
 const day=String(req.query?.date||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Number.isNaN(new Date(day+'T00:00:00Z').getTime())||
   new Date(day+'T00:00:00Z').toISOString().slice(0,10)!==day)
  return res.status(400).json({error:'올바른 조회 날짜를 선택해 주세요'});
 const access=String(req.headers.authorization||'');
 const url=process.env.VITE_SUPABASE_URL;
 const anon=process.env.VITE_SUPABASE_ANON_KEY;
 const key=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const source=process.env.DISPATCH_ADDRESS_EXPORT_URL;
 const token=process.env.DISPATCH_ADDRESS_EXPORT_TOKEN;
 if(!url||!anon||!key||!source||!token)return res.status(503).json({error:'정산 연결 설정이 완료되지 않았습니다.'});
 if(!access.startsWith('Bearer '))return res.status(401).json({error:'로그인 후 이용해 주세요.'});
 try{
  const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await client.auth.getUser(access.slice(7));
  if(authError||!user)return res.status(401).json({error:'로그인이 만료되었습니다.'});
  const authDb=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false},
    global:{headers:{Authorization:access}}});
  const {data:profile,error:profileError}=await authDb.from('profiles').select('role,approved').eq('id',user.id).single();
  if(profileError||profile?.role!=='owner'||!profile.approved)return res.status(403).json({error:'사업주 전용 기능입니다.'});
  const exportUrl=new URL(source);
  if(exportUrl.protocol!=='https:')throw new Error('배송관리 연결 주소를 확인해 주세요');
  exportUrl.pathname='/api/integrations/settlement-day';
  exportUrl.search='?date='+encodeURIComponent(day);
  const headers={Authorization:'Bearer '+token};
  if(process.env.DISPATCH_VERCEL_BYPASS_TOKEN)headers['x-vercel-protection-bypass']=process.env.DISPATCH_VERCEL_BYPASS_TOKEN;
  const response=await fetch(exportUrl.toString(),{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('배송관리 완료 기록을 불러올 수 없습니다.');
  const data=await response.json();
  if(data.date!==day||typeof data.plan_exists!=='boolean'||!Array.isArray(data.completed)||data.completed.length>1000)
   throw new Error('배송완료 응답을 확인할 수 없습니다.');
  const rooms=data.completed.map(row=>({room_id:String(row?.room_id||''),stop_key:String(row?.stop_key||'')}));
  if(rooms.some(row=>!row.room_id||row.room_id.length>250))throw new Error('잘못된 숙소 ID가 포함되어 있습니다.');
  const ids=[...new Set(rooms.map(r=>'dispatch:'+r.room_id))];
  const stopKeys=Object.fromEntries(rooms.map(r=>['dispatch:'+r.room_id,r.stop_key]));
  if(data.plan_exists){
   const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
   const {error}=await admin.rpc('settlement_sync_completed',{p_day:day,p_room_ids:ids,p_stop_keys:stopKeys});
   if(error)throw new Error('완료 정보 저장 실패: '+error.message);
  }
  return res.status(200).json({date:day,plan_exists:data.plan_exists,completed_ids:ids});
 }catch(error){
  return res.status(503).json({error:error.message||'정산 배송완료 연동 실패'});
 }
}
