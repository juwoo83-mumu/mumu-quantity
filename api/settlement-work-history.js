// Owner-only, read-only full-history search, NOT restricted by selected
// delivery day, 60-day pending lists, or the old client-side RPC permissions.
// The coarse first-character filter makes the query match original addresses
// even when spaces/punctuation separate a building name from its number.
import {createClient} from '@supabase/supabase-js';
import {historyNeedle,historyRowMatches} from '../src/settlementHistorySearch.js';

const CANDIDATE_PAGE=1000;
const MAX_SCANNED=30000;
const MAX_MATCHES=500;

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Vary','Authorization');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const raw=req.query?.q;
 if(typeof raw!=='string'||raw.length>100)
  return res.status(400).json({error:'작업 주소 검색어는 100자 이하로 입력해 주세요.'});
 const term=historyNeedle(raw);
 if(term.length<2)return res.status(400).json({error:'작업 주소 검색어를 2글자 이상 입력해 주세요.'});
 const authHeader=String(req.headers.authorization||'');
 if(!authHeader.startsWith('Bearer ')||authHeader.length<=8)
  return res.status(401).json({error:'대표자 로그인 후 작업내역을 검색해 주세요.'});
 const url=process.env.VITE_SUPABASE_URL,anon=process.env.VITE_SUPABASE_ANON_KEY;
 const service=process.env.QUANTITY_SUPABASE_SERVICE_ROLE_KEY||
  process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!anon||!service)
  return res.status(503).json({error:'과거 작업내역 서버 연결 설정이 없습니다.'});
 try{
  const token=authHeader.slice(7);
  const authDb=createClient(url,anon,{
   auth:{persistSession:false,autoRefreshToken:false},
   global:{headers:{Authorization:authHeader}}
  });
  const {data:user,error:authError}=await authDb.auth.getUser(token);
  if(authError||!user?.user?.id)return res.status(401).json({error:'로그인이 만료되었습니다.'});
  const {data:profile,error:profileError}=await authDb.from('profiles')
   .select('role,approved').eq('id',user.user.id).single();
  if(profileError||!profile?.approved||profile.role!=='owner')
   return res.status(403).json({error:'대표자만 과거 작업내역을 검색할 수 있습니다.'});

  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const matched=[];
  let scanned=0,truncated=false;
  for(let offset=0;offset<MAX_SCANNED;offset+=CANDIDATE_PAGE){
   // The first normalized character is necessarily present in the original
   // Korean address. Then apply the full shared normalized match in JS.
   const {data,error}=await admin.from('entries')
    .select('id,address,duvet,small,large,created_at,delivery_address_id')
    .ilike('address','%'+term[0]+'%')
    .order('created_at',{ascending:false}).order('id',{ascending:false})
    .range(offset,offset+CANDIDATE_PAGE-1);
   if(error)throw new Error('과거 작업내역 주소 조회 실패');
   const batch=data||[];
   scanned+=batch.length;
   for(const entry of batch){
    if(historyRowMatches(entry,term))matched.push(entry);
   }
   if(matched.length>MAX_MATCHES){truncated=true;break;}
   if(batch.length<CANDIDATE_PAGE)break;
   if(offset+CANDIDATE_PAGE>=MAX_SCANNED)truncated=true;
  }
  const entries=matched.slice(0,MAX_MATCHES),completedEntryIds=new Set();
  for(let i=0;i<entries.length;i+=100){
   const ids=entries.slice(i,i+100).map(entry=>entry.id);
   const [charged,prior]=await Promise.all([
    admin.from('settlement_charge_entries').select('entry_id').in('entry_id',ids),
    admin.from('settlement_prior_completed_entries').select('entry_id').in('entry_id',ids)
   ]);
   if(charged.error||prior.error)throw new Error('과거 작업의 정산완료 이력 조회 실패');
   for(const row of [...(charged.data||[]),...(prior.data||[])])completedEntryIds.add(row.entry_id);
  }
  return res.status(200).json({
   query:raw,entries,completedEntryIds:[...completedEntryIds],
   total:truncated?null:entries.length,truncated
  });
 }catch(e){
  return res.status(503).json({error:e?.message||'과거 작업내역 검색을 완료하지 못했습니다.'});
 }
}
