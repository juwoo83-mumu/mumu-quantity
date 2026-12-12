// Vercel server-side only. Never use VITE_ for the service-role key or export token.
import { createClient } from '@supabase/supabase-js';

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const url=process.env.VITE_SUPABASE_URL;
 const publishable=process.env.VITE_SUPABASE_ANON_KEY;
 const serviceKey=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const endpoint=process.env.DISPATCH_ADDRESS_EXPORT_URL;
 const exportToken=process.env.DISPATCH_ADDRESS_EXPORT_TOKEN;
 if(!url||!publishable||!serviceKey||!endpoint||!exportToken)
  return res.status(503).json({error:'배송 주소록 연결 설정이 완료되지 않았습니다. 관리자에게 알려주세요.'});
 const header=String(req.headers.authorization||'');
 if(!header.startsWith('Bearer '))return res.status(401).json({error:'로그인 후 이용해 주세요.'});
 const accessToken=header.slice(7);
 try{
  const authDb=createClient(url,publishable,{
   auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:header}}
  });
  const {data:authResult,error:userError}=await authDb.auth.getUser(accessToken);
  if(userError||!authResult?.user?.id)return res.status(401).json({error:'로그인이 만료되었습니다.'});
  const {data:profile,error:profileError}=await authDb.from('profiles').select('approved,role').eq('id',authResult.user.id).single();
  if(profileError||!profile?.approved)return res.status(403).json({error:'승인된 직원만 주소를 검색할 수 있습니다.'});

  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:syncState,error:syncStateError}=await admin.from('delivery_address_sync_state')
   .select('last_success_at').eq('id',1).maybeSingle();
  if(syncStateError)throw new Error('주소록 데이터베이스 설정을 확인해 주세요.');
  const recent=syncState?.last_success_at&&Date.now()-new Date(syncState.last_success_at).getTime()<5*60*1000;
  const force=req.query?.refresh==='1';
  if(!recent||force){
   const parsed=new URL(endpoint);
   if(parsed.protocol!=='https:')throw new Error('배송 주소록 서버 주소는 HTTPS여야 합니다.');
   const headers={Authorization:'Bearer '+exportToken};
   if(process.env.DISPATCH_VERCEL_BYPASS_TOKEN)headers['x-vercel-protection-bypass']=process.env.DISPATCH_VERCEL_BYPASS_TOKEN;
   let response;
   try{
    response=await fetch(parsed,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(9000)});
   }catch(e){throw new Error('배송 주소록 서버에 연결하지 못했습니다. 관리자에게 확인해 주세요.');}
   if(!response.ok)throw new Error('배송 주소록 서버에서 목록을 받아오지 못했습니다.');
   const payload=await response.json();
   if(!Array.isArray(payload.rooms)||payload.rooms.length<1||payload.rooms.length>5000)
    throw new Error('배송 주소록 목록이 비어 있거나 잘못되었습니다.');
   const ids=new Set();
   const rooms=payload.rooms.map(r=>{
    const id=String(r?.id??'').trim();
    const address=String(r?.address??'').trim();
    const name=String(r?.name??'').trim();
    const host_id=String(r?.host_id??'').trim();
    const host_name=String(r?.host_name??'').trim();
    if(!id||!name||address.length>500||name.length>300||host_id.length>250||host_name.length>300||ids.has(id))
     throw new Error('배송 주소록 숙소 정보가 누락되거나 중복되었습니다.');
    ids.add(id);
    return {id,address,name,host_id,host_name,active:r.active===true};
   });
   const {error:syncError}=await admin.rpc('sync_delivery_address_directory',{p_rooms:rooms});
   if(syncError)throw new Error('배송 주소록 동기화 실패: '+syncError.message);
   // Legacy rooms may have no host assigned yet. Keep their address searchable
   // while syncing only valid host relationships for owner settlement.
   const linkedHostRooms=rooms.filter(r=>r.host_id);
   if(linkedHostRooms.length){
    const {error:hostSyncError}=await admin.rpc('sync_settlement_host_map',{p_rooms:linkedHostRooms});
    if(hostSyncError)throw new Error('호스트 연결 정보 동기화에 실패했습니다.');
   }
  }
  const {data:directory,error:listError}=await admin.from('delivery_address_directory')
   .select('id,source,alias,building_address,room_name,display_address')
   .eq('active',true).order('display_address').limit(5000);
  if(listError)throw new Error('배송 주소록 조회에 실패했습니다.');
  return res.status(200).json({rooms:directory||[]});
 }catch(err){
  // Do not reveal credentials, source URL, or private dispatch details to staff.
  return res.status(503).json({error:err.message||'배송 주소록 연결을 확인해 주세요.'});
 }
}
