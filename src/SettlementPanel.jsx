import React,{useEffect,useMemo,useState,useRef} from 'react';
import {suggestedUnlinkedEntries,searchUnlinkedEntries,uniqueLegacyRoomForEntry,legacyWorkForRoom,isWorkWithinSettlementWindow} from './settlementCandidates.js';
import {matchingSettlementRooms,possiblyDuplicateRoomIds,todaySettlementWorkRooms} from './settlementRoomSearch.js';
import {compact} from './deliveryAddresses.js';
import {unmatchedDailyWork} from './settlementWorkIdentity.js';
import {uniqueHistoricalRoomCandidates,pendingSettlementWorkRooms} from './settlementPendingWork.js';

const todayKST=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
import {krw,settlementCharge,settlementCopyText,revenueFromLedger,settlementReady,countValue,amount,settlementAdjustedCharge} from './settlementMath.js';
const emptyCounts=()=>({duvet:'',small:'',large:''});
const isoDaysBefore=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10)};
const isoDaysAfter=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
// Read legacy work records in pages: PostgREST deployments can cap results at 1,000 rows.
async function loadLegacyRows(db,day){
 const collected=[];
 for(let offset=0;offset<5000;offset+=1000){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at,delivery_address_id')
   .is('delivery_address_id',null)
   .gte('created_at',isoDaysBefore(day,60)+'T00:00:00+09:00')
   .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00')
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+999);
  if(error)throw error;
  collected.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return collected;
}

// Laundry is entered between deliveries, often before the selected delivery day.
async function loadLinkedWorkRows(db,day){
 const rows=[];
 for(let offset=0;offset<10000;offset+=1000){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at,delivery_address_id')
   .not('delivery_address_id','is',null)
   .gte('created_at',isoDaysBefore(day,60)+'T00:00:00+09:00')
   .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00')
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
async function loadChargeWorkLocks(db){
 const rows=[];
 for(let offset=0;offset<20000;offset+=1000){
  const {data,error}=await db.from('settlement_charge_entries')
   .select('entry_id').order('entry_id').range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
// Owner-only links are paged to avoid silently omitting old completed records.
async function loadPriorCompleted(db){
 const rows=[];
 for(let offset=0;offset<20000;offset+=1000){
  const {data,error}=await db.from('settlement_prior_completed_entries')
   .select('entry_id,room_id,charge_id').order('entry_id').range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
async function loadWorkByIds(db,ids){
 const rows=[];
 for(let i=0;i<ids.length;i+=100){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at')
   .in('id',ids.slice(i,i+100));
  if(error)throw error;
  rows.push(...(data||[]));
 }
 return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at));
}
export default function SettlementPanel({db,session}){
 const[day,setDay]=useState(todayKST);
 const[rooms,setRooms]=useState([]);
 const[hostMap,setHostMap]=useState([]);
 const[modes,setModes]=useState([]);
 const[sharedLinks,setSharedLinks]=useState([]);
 const[pricing,setPricing]=useState([]);
 const[accounts,setAccounts]=useState([]);
 const[dailyEntries,setDailyEntries]=useState([]);
 // Independent read of the ACTUAL calendar day of quantity registration.
 // Do not tie this to the chosen delivery date or other settlement fetches.
 const[actualTodayEntries,setActualTodayEntries]=useState([]);
 const[actualTodayLoading,setActualTodayLoading]=useState(true);
 const[actualTodayError,setActualTodayError]=useState('');
 const[actualTodayReadAt,setActualTodayReadAt]=useState(null);
 const[showAllActualToday,setShowAllActualToday]=useState(false);
 const[pendingLinkedWork,setPendingLinkedWork]=useState([]);
 const[completedWorkIds,setCompletedWorkIds]=useState([]);
 const[deliveryTargetIds,setDeliveryTargetIds]=useState([]);
 const[targetError,setTargetError]=useState('');
 const[targetMissing,setTargetMissing]=useState(0);
 const[recentUnlinked,setRecentUnlinked]=useState([]);
 const[legacyQuery,setLegacyQuery]=useState('');
 const[nowTick,setNowTick]=useState(Date.now());
 const[dayLedger,setDayLedger]=useState([]);
 const[workReadAt,setWorkReadAt]=useState(null);
 const lastWorkPollRef=useRef(0);
 const[accountLedger,setAccountLedger]=useState([]);
 const[entries,setEntries]=useState([]);
 const[billedEntries,setBilledEntries]=useState([]);
 const[settledEntries,setSettledEntries]=useState([]);
 const[refundedWorkEntries,setRefundedWorkEntries]=useState([]);
 const[confirmedReceipt,setConfirmedReceipt]=useState(null);
 const[query,setQuery]=useState('');
 const[workSearchRows,setWorkSearchRows]=useState([]);
 const[showAllWorkSearch,setShowAllWorkSearch]=useState(false);
 const[directPickedWorks,setDirectPickedWorks]=useState([]);
 const pendingWorkPickRef=useRef(null);
 const[workSearchLoading,setWorkSearchLoading]=useState(false);
 const[workSearchError,setWorkSearchError]=useState('');
 const[showUnmatchedWork,setShowUnmatchedWork]=useState(false);
 const[selectedRoomId,setSelectedRoomId]=useState('');
 const[initialInput,setInitialInput]=useState('');
 const[topUpInput,setTopUpInput]=useState('');
 const[topUpNote,setTopUpNote]=useState('');
 const[adjustInput,setAdjustInput]=useState('');
 const[adjustNote,setAdjustNote]=useState('');
 const[counts,setCounts]=useState(emptyCounts);
 const[chosenEntryIds,setChosenEntryIds]=useState([]);
 const[chargeNote,setChargeNote]=useState('');
 const[extraInput,setExtraInput]=useState('');
 const[extraReason,setExtraReason]=useState('');
 const[discountInput,setDiscountInput]=useState('0');
 const[roomToLink,setRoomToLink]=useState('');
 const[loading,setLoading]=useState(false);
 const[busy,setBusy]=useState(false);
 const[error,setError]=useState('');
 const[syncWarning,setSyncWarning]=useState('');
 const[notice,setNotice]=useState('');
 const[refresh,setRefresh]=useState(0);
 const[showAdjust,setShowAdjust]=useState(false);
 const selected=rooms.find(room=>room.id===selectedRoomId);
 const host=hostMap.find(row=>row.room_id===selectedRoomId);
 const linkForSelected=sharedLinks.find(row=>row.room_id===selectedRoomId);
 const groupAnchor=linkForSelected?.primary_room_id||selectedRoomId;
 const separate=modes.some(r=>r.room_id===selectedRoomId&&r.separate_balance)||!!linkForSelected;
 const accountKey=selected?(linkForSelected?'room:'+groupAnchor:separate||!host?.host_id?'room:'+selected.id:'host:'+host.host_id):'';
 const groupMembers=sharedLinks.filter(row=>row.primary_room_id===groupAnchor);
 const groupedRoomIds=[groupAnchor,...groupMembers.map(row=>row.room_id)];
 const roomDiscount=Number(pricing.find(row=>row.room_id===selectedRoomId)?.recurring_discount||0);
 const current=accounts.find(row=>row.account_key===accountKey);
 const hasHostMapping=selected?.source==='special'||!!host?.host_id||!!linkForSelected;
 const isInitialized=current?.opening_balance!==null&&current?.opening_balance!==undefined;
  const targetRoomIds=new Set(deliveryTargetIds);
 const legacyCandidateCounts=useMemo(()=>uniqueHistoricalRoomCandidates(
  rooms,recentUnlinked,completedWorkIds
 ),[rooms,recentUnlinked,completedWorkIds]);
 const pendingDeliveryRooms=useMemo(()=>pendingSettlementWorkRooms(
  rooms,hostMap,deliveryTargetIds,pendingLinkedWork,completedWorkIds,
  legacyCandidateCounts,query,dayLedger
 ),[rooms,hostMap,deliveryTargetIds,pendingLinkedWork,completedWorkIds,
    legacyCandidateCounts,query,dayLedger]);
 const completedWorkIdSet=new Set(completedWorkIds);
 const actualToday= todayKST();
 const todayQuery=compact(query);
 const matchingActualToday=useMemo(()=>actualTodayEntries.filter(row=>{
  if(todayQuery.length<2)return true;
  const linked=rooms.find(room=>room.id===row.delivery_address_id);
  return [row.address,linked?.room_name,linked?.alias,linked?.building_address]
   .some(value=>compact(value).includes(todayQuery));
 }),[actualTodayEntries,rooms,todayQuery]);
 const recordedTargetCount=new Set(pendingLinkedWork.filter(e=>!completedWorkIdSet.has(e.id))
  .map(e=>e.delivery_address_id).filter(id=>targetRoomIds.has(id))).size;
 const mismatchedTodayWork=useMemo(()=>unmatchedDailyWork(dailyEntries,rooms,hostMap,deliveryTargetIds),
  [dailyEntries,rooms,hostMap,deliveryTargetIds]);
 const waitingForOne= !settlementReady(day,new Date(nowTick));
 const billed=dayLedger.find(row=>row.entry_type==='charge'&&row.source_room_id===selectedRoomId);
 const refunded=!!billed&&dayLedger.some(row=>row.entry_type==='refund'&&row.reversal_of===billed.id);
 const charges=dayLedger.filter(row=>row.entry_type==='charge');
 const eligibleRevenue=revenueFromLedger(dayLedger);
 const suggestedEntries=useMemo(()=>suggestedUnlinkedEntries(recentUnlinked,selected,rooms),
  [recentUnlinked,selectedRoomId,rooms]);
 const foundEntries=useMemo(()=>legacyWorkForRoom(
   searchUnlinkedEntries(recentUnlinked,legacyQuery),selected,rooms
  ),[recentUnlinked,legacyQuery,selectedRoomId,rooms]);
 const suggestionIds=new Set(suggestedEntries.map(row=>row.id));
 const availableEntries=useMemo(()=>{
  const selectedHistorical=legacyWorkForRoom(
   recentUnlinked.filter(row=>chosenEntryIds.includes(row.id)),selected,rooms
  );
  const selectedDirect=directPickedWorks.filter(row=>chosenEntryIds.includes(row.id)
   &&(row.delivery_address_id===selectedRoomId
    ||uniqueLegacyRoomForEntry(row,rooms)?.id===selectedRoomId));
  return [...new Map([...entries,...suggestedEntries,...foundEntries,...selectedHistorical,...selectedDirect]
   .map(row=>[row.id,row])).values()]
   .filter(row=>!billedEntries.includes(row.id))
   .sort((a,b)=>b.created_at.localeCompare(a.created_at))
   .slice(0,120);
 },[entries,suggestedEntries,foundEntries,recentUnlinked,chosenEntryIds,billedEntries,selectedRoomId,rooms,directPickedWorks]);
 const currentCounts=useMemo(()=>{
  if(!chosenEntryIds.length)return {duvet:countValue(counts.duvet),small:countValue(counts.small),large:countValue(counts.large)};
  const chosen=new Set(chosenEntryIds);
  return availableEntries.filter(row=>chosen.has(row.id)).reduce((tot,row)=>({
   duvet:tot.duvet+row.duvet,small:tot.small+row.small,large:tot.large+row.large
  }),{duvet:0,small:0,large:0});
 },[chosenEntryIds,availableEntries,counts]);
 const extraAmount=extraInput.trim()===''?0:amount(extraInput);
 const extraValid=extraAmount!==null&&extraAmount>=0&&extraAmount<=100000000;
 const estimated=extraValid?settlementAdjustedCharge(currentCounts,roomDiscount,extraAmount):0;
 const searchResults=useMemo(()=>matchingSettlementRooms(rooms,hostMap,deliveryTargetIds,query,dayLedger),
  [rooms,query,deliveryTargetIds,hostMap,dayLedger]);
 const similarRoomIds=useMemo(()=>possiblyDuplicateRoomIds(selected,rooms),[selectedRoomId,rooms]);
 const similarLinkedCount=pendingLinkedWork.filter(row=>!completedWorkIdSet.has(row.id)&&similarRoomIds.some(other=>other.id===row.delivery_address_id)).length;
 const selectedPaidBalance=current?.balance===null||current?.balance===undefined?null:Number(current.balance);
 const balanceAfter=selectedPaidBalance===null?null:selectedPaidBalance-estimated;
 const canCharge=!!selected&&targetRoomIds.has(selected.id)&&!targetError&&isInitialized&&!billed&&estimated>0&&!waitingForOne&&extraValid&&(extraAmount===0||extraReason.trim().length>=2);
 const lastCharge=dayLedger.find(row=>row.entry_type==='charge'&&row.source_room_id===selectedRoomId);
 const localReceipt=confirmedReceipt?.roomId===selectedRoomId&&confirmedReceipt?.day===day&&!refunded?confirmedReceipt.text:'';
 const confirmedCopyText=localReceipt||(lastCharge&&!refunded&&selectedPaidBalance!==null?settlementCopyText(lastCharge,selectedPaidBalance):'');
 const previewText=!billed&&!!selected&&estimated>0&&balanceAfter!==null
  ?settlementCopyText({...currentCounts,extra_amount:extraAmount,discount_amount:roomDiscount,extra_note:extraReason.trim()},balanceAfter):'';
 const copyText=confirmedCopyText||previewText;

 async function load(){
  setLoading(true);setError('');setTargetError('');setDeliveryTargetIds([]);setTargetMissing(0);
  try{
   // Fetch fresh host/room identities only; billing never requests dispatch completion.
   // A failed refresh does not erase the last valid accounting ledger.
   setSyncWarning('');
   try{
    const syncResponse=await fetch('/api/shipping-addresses?refresh=1',{
      headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'
    });
    if(!syncResponse.ok)setSyncWarning('배송관리 숙소·호스트 정보가 갱신되지 않았습니다. 호스트 연결을 확인해 주세요.');
   }catch{setSyncWarning('배송관리 숙소·호스트 정보 갱신에 실패했습니다. 기존 정보를 표시합니다.');}
   // Never infer settlement targets from quantity entries or default to every room.
   try{
    const response=await fetch('/api/settlement-targets?date='+encodeURIComponent(day),{
     headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'
    });
    const payload=await response.json();
    if(!response.ok)throw new Error(payload?.error||'배송리스트 조회 오류');
    if(!Array.isArray(payload.roomIds))throw new Error('배송리스트 응답 오류');
    setDeliveryTargetIds(payload.roomIds);
    setTargetMissing(Number(payload.missing)||0);
   }catch(err){setTargetError('해당 날짜 배송리스트를 가져오지 못했습니다. 정산대상을 확인할 수 없습니다: '+(err.message||''));}
   const [{data:roomData,error:roomError},{data:hostData,error:hostError},
     {data:modeData,error:modeError},{data:accData,error:accError},
     {data:dayData,error:dayError},{data:dailyData,error:dailyError},
     {data:linkData,error:linkError},{data:priceData,error:priceError},
     legacyData,linkedWorkData,chargeLocks,priorLocks]=await Promise.all([
     db.from('delivery_address_directory').select('id,source,active,alias,room_name,building_address,display_address').order('room_name').limit(5000),
     db.from('settlement_host_map').select('room_id,host_id,host_name').limit(5000),
     db.from('settlement_room_modes').select('room_id,separate_balance').limit(5000),
     db.from('settlement_balances').select('*').limit(5000),
     db.from('settlement_ledger').select('*').eq('delivery_date',day).limit(5000),
     db.from('entries').select('id,address,duvet,small,large,created_at,delivery_address_id').gte('created_at',day+'T00:00:00+09:00')
       .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00').limit(5000),
     db.from('settlement_shared_room_accounts').select('room_id,primary_room_id').limit(5000),
     db.from('settlement_room_pricing').select('room_id,recurring_discount').limit(5000),
     loadLegacyRows(db,day),
     loadLinkedWorkRows(db,day),
     loadChargeWorkLocks(db),
     loadPriorCompleted(db)
   ]);
   const e=roomError||hostError||modeError||accError||dayError||dailyError||linkError||priceError;
   if(e)throw e;
   setRooms(roomData||[]);setHostMap(hostData||[]);setModes(modeData||[]);
   setAccounts(accData||[]);setDayLedger(dayData||[]);setDailyEntries(dailyData||[]);
   setSharedLinks(linkData||[]);setPricing(priceData||[]);setRecentUnlinked(legacyData);
   setPendingLinkedWork(linkedWorkData);
   setCompletedWorkIds([...new Set([
    ...chargeLocks.map(x=>x.entry_id),...priorLocks.map(x=>x.entry_id)
   ])]);
   setWorkReadAt(Date.now());
   lastWorkPollRef.current=Date.now();
  }catch(e){setError(e.message||'정산 목록을 불러오지 못했습니다');setDailyEntries([]);setRecentUnlinked([]);setPendingLinkedWork([]);setCompletedWorkIds([]);}
  finally{setLoading(false);}
 }
 useEffect(()=>{if(session?.access_token)load();},[day,refresh,session?.access_token]);
 // These records are today's REAL quantity registrations, regardless of the
 // delivery day chosen in the settlement date picker. A failure in the long
 // history/ledger load must not hide the worker's latest quantity records.
 useEffect(()=>{
  if(!db||!session?.access_token)return;
  let active=true,requestId=0;
  const readActualToday=async()=>{
   if(!active)return;
   const request=++requestId;
   setActualTodayLoading(true);
   setActualTodayError('');
   const today=todayKST();
   try{
    const {data,error:readError}=await db.from('entries')
     .select('id,address,duvet,small,large,created_at,delivery_address_id')
     .gte('created_at',today+'T00:00:00+09:00')
     .lt('created_at',isoDaysAfter(today,1)+'T00:00:00+09:00')
     .order('created_at',{ascending:false}).limit(1000);
    if(readError)throw readError;
    if(active&&request===requestId){
     setActualTodayEntries(data||[]);
     setActualTodayReadAt(Date.now());
    }
   }catch(e){
    if(active&&request===requestId)setActualTodayError(
     '오늘 작업내역을 읽지 못했습니다: '+(e.message||'접근 권한을 확인해 주세요'));
   }finally{
    if(active&&request===requestId)setActualTodayLoading(false);
   }
  };
  readActualToday();
  const timer=window.setInterval(()=>{
   if(document.visibilityState==='visible')readActualToday();
  },60000);
  const onFocus=()=>readActualToday();
  window.addEventListener('focus',onFocus);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',onFocus);};
 },[db,session?.access_token,refresh]);

 // Laundry is recorded between deliveries: refresh pending work from prior
 // dates as well. Only read quantity/completion state, never change billing.
 useEffect(()=>{
  if(!db||!session?.access_token)return;
  let active=true;
  lastWorkPollRef.current=Date.now();
  const refreshWork=async()=>{
   if(!active||document.visibilityState!=='visible'
     ||Date.now()-lastWorkPollRef.current<45000)return;
   lastWorkPollRef.current=Date.now();
   try{
    const [linked,legacy,charged,prior]=await Promise.all([
     loadLinkedWorkRows(db,day),loadLegacyRows(db,day),
     loadChargeWorkLocks(db),loadPriorCompleted(db)
    ]);
    if(active){
     setPendingLinkedWork(linked);
     setRecentUnlinked(legacy);
     setCompletedWorkIds([...new Set([
      ...charged.map(row=>row.entry_id),...prior.map(row=>row.entry_id)
     ])]);
     setWorkReadAt(Date.now());
    }
   }catch{
    // Preserve last successful snapshot until manual refresh.
   }
  };
  const timer=window.setInterval(refreshWork,30000);
  const onVisible=()=>{if(document.visibilityState==='visible')refreshWork();};
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('focus',refreshWork);
  return()=>{active=false;window.clearInterval(timer);
   document.removeEventListener('visibilitychange',onVisible);
   window.removeEventListener('focus',refreshWork);};
 },[db,day,session?.access_token]);
 // Search actual work-entry history, not just the chosen day's delivery directory.
 // Server enforces owner-only access; addresses are normalized across all dates.
 useEffect(()=>{
  const text=compact(query);
  if(!db||!session?.access_token||text.length<2){
   setWorkSearchRows([]);setWorkSearchError('');setWorkSearchLoading(false);return;
  }
  let active=true;
  setWorkSearchLoading(true);setWorkSearchError('');
  const timer=window.setTimeout(async()=>{
   try{
    const {data,error:searchError}=await db.rpc('settlement_search_work_entries',{
     p_query:query,p_limit:200
    });
    if(searchError)throw searchError;
    if(active)setWorkSearchRows(data||[]);
   }catch(e){
    if(active){setWorkSearchRows([]);setWorkSearchError(e.message||'작업내역 검색에 실패했습니다.');}
   }finally{if(active)setWorkSearchLoading(false);}
  },200);
  return()=>{active=false;window.clearTimeout(timer);};
 },[db,query,session?.access_token,refresh]);
 useEffect(()=>{const timer=setInterval(()=>setNowTick(Date.now()),30000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{
  if(!selectedRoomId){setEntries([]);setAccountLedger([]);setBilledEntries([]);setSettledEntries([]);setRefundedWorkEntries([]);return;}
  setError('');setChosenEntryIds([]);setCounts(emptyCounts());setChargeNote('');setSettledEntries([]);setRefundedWorkEntries([]);
  let stop=false;
  Promise.all([
   db.from('entries').select('id,address,duvet,small,large,created_at,delivery_address_id')
     .eq('delivery_address_id',selectedRoomId)
     .gte('created_at',isoDaysBefore(day,60)+'T00:00:00+09:00')
     .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00')
     .order('created_at',{ascending:false}).limit(120),
   db.from('settlement_ledger').select('*').eq('account_key',accountKey)
     .order('created_at',{ascending:false}).limit(100),
   db.from('settlement_charge_entries').select('entry_id,charge_id').limit(5000),
   loadPriorCompleted(db),
   billed?.id?db.from('settlement_refund_restored_work')
     .select('entry_id,completion_kind,original_charge_id')
     .eq('original_charge_id',billed.id).limit(5000):Promise.resolve({data:[],error:null})
  ]).then(async result=>{
   if(stop)return;
   const bad=result.find(x=>x.error);
   if(bad)throw bad.error;
   setEntries(result[0].data||[]);
   setAccountLedger(result[1].data||[]);
   const links=result[2].data||[];
   const prior=result[3]||[];
   const restored=result[4].data||[];
   setBilledEntries([...links.map(x=>x.entry_id),...prior.map(x=>x.entry_id)]);
   if(restored.length){
    const restoredFlags=new Map(restored.map(x=>[x.entry_id,x.completion_kind]));
    const restoredWork=await loadWorkByIds(db,restored.map(x=>x.entry_id));
    if(!stop)setRefundedWorkEntries(restoredWork.map(row=>({
      ...row,restoredKind:restoredFlags.get(row.id)
    })));
   }else if(!stop)setRefundedWorkEntries([]);
   const selection=pendingWorkPickRef.current;
   if(selection&&selection.roomId===selectedRoomId){
    pendingWorkPickRef.current=null;
    setChosenEntryIds([selection.entry.id]);
    setLegacyQuery(selection.entry.address);
    setNotice('작업내역 1건을 '+selection.roomName+' 정산 수량으로 선택했습니다. 청구는 아직 진행하지 않았습니다.');
   }
   const currentLinks=[
    ...links.filter(row=>row.charge_id===billed?.id).map(row=>({id:row.entry_id,autoPrior:false})),
    ...prior.filter(row=>row.charge_id===billed?.id).map(row=>({id:row.entry_id,autoPrior:true}))
   ];
   if(!currentLinks.length){setSettledEntries([]);return;}
   const flags=new Map(currentLinks.map(row=>[row.id,row.autoPrior]));
   const linkedWork=await loadWorkByIds(db,currentLinks.map(row=>row.id));
   if(!stop)setSettledEntries(linkedWork.map(row=>({...row,autoPrior:flags.get(row.id)===true})));
  }).catch(e=>{if(!stop)setError(e.message||'작업 내역을 찾지 못했습니다');});
  return()=>{stop=true;};
 },[selectedRoomId,accountKey,day,refresh,billed?.id]);

 function choose(roomId){
  pendingWorkPickRef.current=null;
  setDirectPickedWorks([]);
  setSelectedRoomId(roomId);setLegacyQuery('');setChosenEntryIds([]);
  setInitialInput('');setTopUpInput('');setTopUpNote('');
  setExtraInput('');setExtraReason('');setRoomToLink('');
  setDiscountInput(String(pricing.find(row=>row.room_id===roomId)?.recurring_discount||0));
  setAdjustInput('');setAdjustNote('');setNotice('');setError('');
 }
 function selectFromAddressSearch(entry,room){
  if(busy||loading||!room)return;
  if(!targetRoomIds.has(room.id)){
   setError('선택 배송일 배송리스트에 없는 숙소입니다. 배송 날짜와 숙소를 확인해 주세요.');return;
  }
  if(!isWorkWithinSettlementWindow(entry,day)){
   setError('선택 배송일 기준 최근 60일 이내의 작업만 선택할 수 있습니다. 작업일과 배송일을 확인해 주세요.');return;
  }
  if(completedWorkIdSet.has(entry.id)){
   setError('이미 청구에 사용되거나 정산완료된 작업은 다시 선택할 수 없습니다.');return;
  }
  if(dayLedger.some(row=>row.entry_type==='charge'&&row.source_room_id===room.id)){
   setError('선택한 날짜에 이미 청구된 숙소이므로 중복 청구할 수 없습니다.');return;
  }
  if(entry.delivery_address_id==null){
   if(uniqueLegacyRoomForEntry(entry,rooms)?.id!==room.id){
    setError('다른 호실과 구분할 수 없는 작업입니다. 숙소 주소와 호실을 확인해 주세요.');return;
   }
  }else if(entry.delivery_address_id!==room.id){
   setError('작업에 연결된 숙소 ID가 다르므로 합치지 않습니다.');return;
  }
  if(!window.confirm('작업 주소: '+entry.address+'\\n정산 숙소: '+room.room_name
    +'\\n작업 날짜를 확인한 뒤 이번 배송 청구 수량으로 선택할까요? (이 단계에서는 차감 없음)'))return;
  const same=selectedRoomId===room.id;
  if(!same)choose(room.id);
  setDirectPickedWorks(previous=>same
    ?[...new Map([...previous,entry].map(row=>[row.id,row])).values()]
    :[entry]);
  setLegacyQuery(entry.address);
  if(same){
   setChosenEntryIds(old=>old.includes(entry.id)?old:[...old,entry.id]);
   setNotice('이 작업을 정산 수량에 추가했습니다. 청구는 아직 확정되지 않았습니다.');
  }else pendingWorkPickRef.current={roomId:room.id,roomName:room.room_name,entry};
  window.requestAnimationFrame(()=>{
   document.getElementById('settlement-entry-selection')?.scrollIntoView({behavior:'smooth',block:'start'});
  });
 }
 async function relinkDailyWork(entry,target){
  if(!entry||!target||busy)return;
  const msg='작업 '+entry.address+' (이불 '+entry.duvet+'개)을\\n'
   +target.room_name+' 배송리스트 숙소 ID로 연결할까요?\\n'
   +'동일 주소·호실·호스트인지 확인해 주세요. 금액을 청구하거나 잔액을 차감하지는 않습니다.';
  if(!window.confirm(msg))return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data,error:e}=await db.rpc('settlement_relink_work_entry',{
    p_entry_id:entry.id,p_room_id:target.id,p_day:day
   });
   if(e)throw e;
   if(!data)throw Error('작업내역 연결 결과를 확인할 수 없습니다.');
   setNotice('수량 작업내역을 '+target.room_name+' 숙소와 연결했습니다. 청구는 아직 진행하지 않았습니다.');
   setSelectedRoomId(target.id);
   setQuery('');
   setRefresh(v=>v+1);
  }catch(e){setError('숙소 연결 수정 실패: '+(e.message||'배송리스트를 확인해 주세요'));}
  finally{setBusy(false);}
 }
 async function act(name,values,success){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const {error:e}=await db.rpc(name,values);
   if(e)throw e;
   // A top-up, adjustment or refund changes the balance; never reuse a cached receipt.
   setConfirmedReceipt(null);
   setNotice(success);
   setRefresh(v=>v+1);
   return true;
  }catch(e){setError(e.message||'저장에 실패했습니다');return false;}
  finally{setBusy(false);}
 }
 function initialize(e){
  e.preventDefault();const n=amount(initialInput);
  if(n===null){setError('초기 잔액은 음수를 포함한 원 단위 정수로 입력해 주세요');return;}
  if(!window.confirm('초기 잔액 '+krw(n)+'을(를) 등록할까요? 이후에는 수정하지 않고 충전·조정 이력으로 관리합니다.'))return;
  act('settlement_initialize',{p_room_id:selected.id,p_balance:n},'초기 잔액을 등록했습니다');
 }
 async function addTopup(e){
  e.preventDefault();const n=amount(topUpInput);
  if(n===null||n<=0){setError('충전금은 0원보다 큰 금액으로 입력해 주세요');return;}
  if(!window.confirm(krw(n)+'을(를) 충전금으로 추가할까요? 충전금은 매출에 포함하지 않습니다.'))return;
  if(await act('settlement_add_funds',{p_room_id:selected.id,p_amount:n,p_note:topUpNote},'충전금이 반영되었습니다')){
   setTopUpInput('');setTopUpNote('');
  }
 }
 async function adjust(e){
  e.preventDefault();const n=amount(adjustInput);
  if(n===null||n===0||adjustNote.trim().length<4){setError('조정 금액과 4글자 이상의 사유를 입력하세요');return;}
  if(!window.confirm('잔액 조정 '+krw(n)+'을(를) 이력에 기록할까요?'))return;
  if(await act('settlement_adjust',{p_room_id:selected.id,p_signed_amount:n,p_note:adjustNote},'조정 이력을 등록했습니다')){
   setAdjustInput('');setAdjustNote('');setShowAdjust(false);
  }
 }
 function setScope(value){
  if(!selected)return;
  if(!window.confirm(value?'이 숙소의 잔액을 별도로 관리할까요? 기존 잔액은 자동으로 옮겨지지 않습니다.':'이 숙소를 호스트 공동잔액으로 전환할까요? 기존 잔액은 자동으로 합산되지 않습니다.'))return;
  act('settlement_set_room_scope',{p_room_id:selected.id,p_separate:value},'정산 단위를 변경했습니다. 초기 잔액을 다시 확인해 주세요.');
 }
 async function linkSharedRoom(e){
  e.preventDefault();
  if(!selected||!roomToLink||roomToLink===groupAnchor){
   setError('같은 잔액을 사용할 다른 숙소를 선택해 주세요.');return;
  }
  const target=rooms.find(row=>row.id===roomToLink);
  if(!window.confirm(selected.room_name+'의 잔액 그룹에 '+(target?.room_name||'선택한 숙소')+'을(를) 연결할까요? 이미 등록된 다른 계정의 잔액은 자동으로 합산되지 않습니다.'))return;
  if(await act('settlement_link_shared_room',{p_room_id:roomToLink,p_primary_room_id:groupAnchor},
    '숙소를 같은 잔액에 연결했습니다. 각 숙소의 청구내역은 별도로 유지됩니다.'))setRoomToLink('');
 }
 async function unlinkSharedRoom(){
  if(!selected||!linkForSelected)return;
  if(!window.confirm('이 숙소를 '+(rooms.find(row=>row.id===groupAnchor)?.room_name||'대표 숙소')+'의 공동잔액에서 분리할까요? 이전 잔액은 이전되지 않습니다.'))return;
  await act('settlement_unlink_shared_room',{p_room_id:selected.id},
    '공동 정산 연결을 해제했습니다. 이전 잔액은 이동하지 않았습니다.');
 }
 async function saveRecurringDiscount(e){
  e.preventDefault();
  const n=amount(discountInput);
  if(n===null||n<0||n>100000){setError('매회 할인액은 0~100,000원으로 입력해 주세요.');return;}
  if(!window.confirm(selected.room_name+'의 매회 청구 할인액을 '+krw(n)+'으로 설정할까요? 이후 새 청구부터 적용합니다.'))return;
  await act('settlement_set_recurring_discount',{p_room_id:selected.id,p_discount:n},
    '매회 할인액을 저장했습니다. 이전 청구에는 영향을 주지 않습니다.');
 }
 function refundCharge(){
  if(!billed||refunded)return;
  const note=window.prompt('확정 청구를 취소할 이유를 4글자 이상 입력해 주세요. 충전금과 달리 매출 집계에서도 차감됩니다.');
  if(note===null)return;
  if(note.trim().length<4){setError('취소 사유를 4글자 이상 작성해 주세요');return;}
  if(!window.confirm('이 숙소의 '+day+' 청구 '+krw(-Number(billed.signed_amount))+'을(를) 환불 처리할까요? 원래 청구는 이력에 남습니다.'))return;
  act('settlement_refund_charge',{p_charge_id:billed.id,p_note:note},'청구 취소·잔액 복구·완료된 작업내역의 미정산 복구까지 처리했습니다.');
 }
 async function getConfirmedReceipt(roomId,receiptDay){
  const {data,error:readError}=await db.rpc('settlement_get_receipt',{p_room_id:roomId,p_day:receiptDay});
  if(readError)throw readError;
  if(!data||data.balance===null||data.balance===undefined)
   throw new Error('확정된 청구 내역이 없습니다. 청구 저장 여부를 확인해 주세요.');
  return settlementCopyText(data,Number(data.balance));
 }
 async function reloadReceipt(){
  if(!selectedRoomId)return;
  setError('');setNotice('');
  try{
   const text=await getConfirmedReceipt(selectedRoomId,day);
   setConfirmedReceipt({roomId:selectedRoomId,day,text});
   setNotice('확정된 청구 내역과 잔액으로 안내문을 다시 생성했습니다.');
  }catch(err){setError('안내문을 불러오지 못했습니다: '+(err.message||'정산 데이터를 확인해 주세요'));}
 }
 async function charge(e){
  e.preventDefault();
  if(!canCharge){setError('초기 잔액과 청구 수량을 확인해 주세요');return;}
  if(!extraValid||extraAmount>0&&extraReason.trim().length<2){
   setError('단건 추가금액과 사유(2글자 이상)를 확인해 주세요.');return;
  }
  const roomId=selected.id, chargeDay=day;
  const note='정산일 '+day+', 숙소 '+selected.room_name+', 청구 '+krw(estimated)
   +(roomDiscount?' · 매회 할인 '+krw(roomDiscount):'')
   +(extraAmount?' · 단건 추가 '+krw(extraAmount):'');
  if(!window.confirm(note+'\n선택한 작업내역만 청구하고, 같은 숙소의 이전 미정산 내역은 금액을 추가하지 않고 완료 처리할까요?'))return;
  setBusy(true);setError('');setNotice('');
  try{
   const {data:chargeId,error:chargeError}=await db.rpc('settlement_confirm_charge_adjusted',{
    p_room_id:roomId,p_day:chargeDay,p_entry_ids:chosenEntryIds,
    p_duvet:currentCounts.duvet,p_small:currentCounts.small,p_large:currentCounts.large,p_note:chargeNote,
    p_extra_amount:extraAmount,p_extra_note:extraReason.trim()
   });
   if(chargeError)throw chargeError;
   if(!chargeId)throw Error('청구 처리 응답을 확인하지 못했습니다. 원장에서 상태를 확인해 주세요.');
   try{
    const text=await getConfirmedReceipt(roomId,chargeDay);
    setConfirmedReceipt({roomId,day:chargeDay,text});
    setNotice('청구 확정과 잔액 안내문 생성이 완료됐습니다. 아래에서 복사할 수 있습니다.');
   }catch(readError){
    setConfirmedReceipt(null);
    setNotice('청구는 저장됐으나 안내문 조회에 실패했습니다. 「확정 안내문 다시 생성」을 눌러 주세요.');
    setError('청구는 저장됐습니다. 안내문 오류: '+(readError.message||'조회 실패'));
   }
   setChosenEntryIds([]);setCounts(emptyCounts());setChargeNote('');
   setExtraInput('');setExtraReason('');
   setRefresh(v=>v+1);
  }catch(err){
   setError('청구가 저장되지 않았습니다: '+(err.message||'잔액·배송리스트·수량·권한을 확인해 주세요'));
  }finally{setBusy(false);}
 }
 async function copy(){
  if(!confirmedCopyText){setError('예상 안내문은 청구 확정 후 복사할 수 있습니다.');return;}
  try{await navigator.clipboard.writeText(copyText);setNotice('고객 안내문을 복사했습니다. 실제 발송 여부는 별도로 확인해 주세요.');}
  catch{setError('복사할 수 없습니다. 아래 문구를 직접 선택해 복사해 주세요.');}
 }
 return <section className="settlement-panel">
  <div className="settlement-intro">
   <h2>정산관리 <small>대표자 전용</small></h2>
   <p className="muted">이곳은 에어비앤비 숙소 정산 전용입니다. SK 호텔·개인고객 매출은 여기서 정산하지 않습니다. 대상은 날짜별 배송리스트를 기준으로 하며, 당일 오후 1시 이후 수량 확인 후 청구할 수 있습니다. 충전금은 매출이 아닙니다.</p>
   <p className={waitingForOne?'settlement-warning':'settlement-success'} role="status">{waitingForOne?'당일 정산은 오후 1시부터 확정 가능합니다. (현재 대기)':'선택일은 오후 1시 정산 기준을 지났습니다. 수량 확인 후 청구할 수 있습니다.'}</p>
   <div className="settlement-toolbar">
    <label>정산일 <input type="date" value={day} min={isoDaysBefore(todayKST(),30)} max={todayKST()} onChange={e=>{setSelectedRoomId('');setDay(e.target.value)}}/></label>
    <button type="button" disabled={loading||busy} onClick={()=>setRefresh(n=>n+1)}>배송리스트 · 작업내역 새로고침</button>
   </div>
   <label className="settlement-primary-search">이번 배송 정산대기 작업·숙소 찾기
    <input type="search" placeholder="예: 종로244 / 마른내로 / 호스트 이름" value={query} onChange={e=>{setQuery(e.target.value);setShowAllWorkSearch(false);setShowAllActualToday(false)}}/>
   </label>
   <small className="muted">이전 배송 이후 작업한 침구를 이번 배송에 정산합니다. 작업 등록일과 배송일은 다를 수 있습니다. 최근 60일 미정산 기록을 보여주므로 직전 배송 이후 작업인지 확인해 주세요.{workReadAt?' · 기록 확인 '+new Date(workReadAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):''}</small>
  </div>
  <section className="settlement-actual-today" aria-label="오늘 실제 수량등록 작업내역">
   <div className="settlement-unmatched-heading">
    <h3>오늘 수량등록 작업내역 · {matchingActualToday.length}건{query.trim()?' (주소 검색 결과)':''}</h3>
    {matchingActualToday.length>8&&<button type="button" onClick={()=>setShowAllActualToday(v=>!v)}>{showAllActualToday?'최근 8건 보기':'전체 '+matchingActualToday.length+'건 보기'}</button>}
   </div>
   <p className="muted">{actualToday}에 직원이 입력한 실제 작업기록입니다. 위의 정산일과 별개로 조회합니다. 등록일이 오늘이라고 오늘 배송에 자동 청구되지는 않습니다.{actualTodayReadAt?' · 마지막 조회 '+new Date(actualTodayReadAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):''}</p>
   {actualTodayLoading&&<p role="status">오늘 작업내역을 직접 조회하고 있습니다…</p>}
   {actualTodayError&&<p className="settlement-error" role="alert">{actualTodayError}</p>}
   {!actualTodayLoading&&!actualTodayError&&!matchingActualToday.length&&
    <p className="muted">{query.trim()?'검색한 주소의 오늘 등록 작업이 없습니다. 아래 전체 작업주소 검색도 확인해 주세요.':'오늘 등록된 작업이 없습니다.'}</p>}
   {matchingActualToday.length>0&&<div className="settlement-work-search-results">
    {(showAllActualToday?matchingActualToday:matchingActualToday.slice(0,8)).map(entry=>{
     const room=rooms.find(item=>item.id===entry.delivery_address_id);
     const completed=completedWorkIdSet.has(entry.id);
     const target=!!room&&targetRoomIds.has(room.id);
     const alreadyCharged=!!room&&charges.some(row=>row.source_room_id===room.id);
     const eligible=room&&target&&!completed&&!alreadyCharged&&isWorkWithinSettlementWindow(entry,day);
     return <div key={entry.id} className="settlement-work-search-item">
      <strong>{new Date(entry.created_at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'})} · {room?.room_name||entry.address}</strong>
      <small>등록 수량: 이불커버 {entry.duvet}개 · 수건 소 {entry.small}개 · 수건 대 {entry.large}개</small>
      <small>{entry.address}</small>
      {eligible?<button type="button" disabled={loading||busy} onClick={()=>selectFromAddressSearch(entry,room)}>이 작업을 {day} 배송 정산에 선택</button>:
       <small>{completed?'이미 정산완료 · 기록은 보존됨':!room?'숙소 ID가 확인되지 않아 선택 보류':!target?'조회만 가능 · 선택 배송일 배송리스트 미포함':alreadyCharged?'이 숙소는 해당 배송일 청구 확정됨':'선택 배송일과 작업일의 허용 범위가 다름'}</small>}
     </div>;
    })}
   </div>}
   {actualTodayEntries.length>=1000&&<small className="muted">오늘 작업이 1,000건을 초과했습니다. 정확한 주소로 다시 검색해 주세요.</small>}
  </section>
  {compact(query).length>=2&&<section className="settlement-work-search settlement-work-search-prominent" aria-label="옛 작업주소 직접검색 결과">
   <div className="settlement-unmatched-heading">
    <h3>옛 작업주소 직접검색 · {workSearchLoading?'조회 중…':workSearchRows.length+'건'}</h3>
    {workSearchRows.length>8&&<button type="button" onClick={()=>setShowAllWorkSearch(v=>!v)}>{showAllWorkSearch?'최근 8건만 보기':'전체 '+workSearchRows.length+'건 보기'}</button>}
   </div>
   <p className="muted">작업 날짜와 배송일은 다를 수 있습니다. 숙소·호실이 확인된 미정산 기록만 선택할 수 있습니다. 선택만으로 청구되지 않습니다.</p>
   {workSearchError&&<p className="settlement-error" role="alert">작업내역 검색 오류: {workSearchError}</p>}
   {!workSearchLoading&&!workSearchError&&!workSearchRows.length&&<p className="muted">주소에 일치하는 작업이 없습니다. 검색어를 바꿔 주세요.</p>}
   {!!workSearchRows.length&&<div className="settlement-work-search-results">
    {(showAllWorkSearch?workSearchRows:workSearchRows.slice(0,8)).map(entry=>{
     const room=entry.delivery_address_id?rooms.find(item=>item.id===entry.delivery_address_id):uniqueLegacyRoomForEntry(entry,rooms);
     const completed=completedWorkIdSet.has(entry.id);
     const eligible=room&&targetRoomIds.has(room.id)&&isWorkWithinSettlementWindow(entry,day)
      &&!completed&&!charges.some(row=>row.source_room_id===room.id);
     return <div key={entry.id} className="settlement-work-search-item">
      <strong>{new Date(entry.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})} · {entry.address}</strong>
      <small>이불 {entry.duvet} · 수건 소 {entry.small} · 대 {entry.large} · {room?'확인 숙소: '+room.room_name:'호실·숙소 ID 확인 필요'}</small>
      {eligible?<button type="button" disabled={busy||loading} onClick={()=>selectFromAddressSearch(entry,room)}>{room.room_name}에 작업 선택</button>:
       <small>{completed?'이미 정산완료':!room?'숙소·호실을 특정할 수 없습니다':!targetRoomIds.has(room.id)?'오늘 배송리스트 미포함':!isWorkWithinSettlementWindow(entry,day)?'해당 배송일의 최근 60일 밖':'이미 청구된 숙소'}</small>}
     </div>;
    })}
   </div>}
   {workSearchRows.length>=200&&<small className="muted">최신 200건만 표시합니다. 층·호실까지 입력해 좁혀 주세요.</small>}
  </section>}
  <div className="settlement-summary">
   <div><small>배송리스트 정산대상</small><strong>{deliveryTargetIds.length.toLocaleString('ko-KR')}곳</strong><small>대상 중 미정산 작업 연결 {recordedTargetCount}곳 / 과거 주소 기록 별도 확인</small></div>
   <div><small>청구 확정</small><strong>{charges.length.toLocaleString('ko-KR')}건</strong></div>
   <div><small>에어비앤비 실매출 · 확정 청구</small><strong>{krw(eligibleRevenue)}</strong></div>
  </div>
  {loading&&<p role="status">배송리스트와 정산 수량·고객 잔액을 불러오고 있습니다…</p>}
  {targetError&&<p className="settlement-error" role="alert">{targetError} 다른 숙소를 임의로 정산대상에 추가하지 않습니다.</p>}
  {targetMissing>0&&<p className="settlement-warning">배송리스트 숙소 {targetMissing}곳의 ID가 주소록에 없어 정산대상 매핑이 누락됐습니다. 배송관리 숙소 동기화를 확인해 주세요.</p>}
  {syncWarning&&<p className="settlement-warning" role="status">{syncWarning}</p>}
  {error&&<p className="settlement-error" role="alert">{error}</p>}
  {notice&&<p className="settlement-success" role="status">{notice}</p>}
  <section className="settlement-today-matched" aria-label="선택 배송일에 정산할 미정산 작업 후보">
   <h3>{day} 배송대상 · 미정산 작업 후보 {pendingDeliveryRooms.length}곳{query.trim()?' (검색 결과)':''}</h3>
   <p className="muted">최근 60일 중 완료되지 않은 작업입니다. 숙소 ID가 연결된 수량만 합계를 표시하며, 직전 배송 이후 작업인지 확인 후 청구해 주세요.</p>
   {pendingDeliveryRooms.length?<div className="settlement-today-chips">
    {pendingDeliveryRooms.map(room=><button key={room.id} type="button"
     disabled={loading||busy} onClick={()=>choose(room.id)}>
     <strong>{room.room_name}</strong>
     {room.workCount>0?<small>숙소 ID 연결 · 미정산 {room.workCount}건 · 이불 {room.duvet}개 · 수건 소 {room.small}개 / 대 {room.large}개</small>:
      <small>숙소 ID 연결된 미정산 수량 없음</small>}
     {room.legacyCandidateCount>0&&<small>과거 주소기록 {room.legacyCandidateCount}건 · 확인 후 선택 (수량 자동 합산 안 함)</small>}
    </button>)}
   </div>:<p className="muted">{loading?'미정산 작업내역 확인 중…':query.trim()?'검색어와 일치하는 미정산 작업 후보가 없습니다. 아래 배송대상 목록과 작업내역 검색을 확인해 주세요.':'최근 60일간 확인된 미정산 작업이 없습니다. 아래 배송대상 목록에서 숙소를 선택할 수 있습니다.'}</p>}
  </section>
  {mismatchedTodayWork.length>0&&<section className="settlement-unmatched-work" aria-label="정산 배송리스트와 연결되지 않은 작업">
   <div className="settlement-unmatched-heading">
    <h3>{day} 등록 작업 중 배송리스트 ID 불일치 · {mismatchedTodayWork.length}건</h3>
    <button type="button" onClick={()=>setShowUnmatchedWork(v=>!v)}>
     {showUnmatchedWork?'간단히 보기':'전체 보기'}
    </button>
   </div>
   <p className="muted">다른 날짜에 배송하는 작업일 수도 있으므로 자동 청구하거나 이동하지 않습니다. 같은 호실을 다시 등록한 경우에만 대표자가 연결할 수 있습니다.</p>
   <div className="settlement-unmatched-list">
    {(showUnmatchedWork?mismatchedTodayWork:mismatchedTodayWork.slice(0,5)).map(e=><div key={e.id} className="settlement-unmatched-row">
     <span><strong>{e.address}</strong> · 이불 {e.duvet} / 수건 소 {e.small} / 대 {e.large}
      <small>현재 숙소: {rooms.find(r=>r.id===e.delivery_address_id)?.room_name||'숙소 연결 없음'}</small>
     </span>
     {e.possibleRoom?<button type="button" disabled={busy} onClick={()=>relinkDailyWork(e,e.possibleRoom)}>
      {e.possibleRoom.room_name}에 연결
     </button>:<small>자동으로 안전한 동일 숙소를 확인할 수 없어 연결하지 않았습니다.</small>}
    </div>)}
   </div>
  </section>}
  <div className="settlement-layout">
   <section className="settlement-rooms">
    <h3>{day} 배송리스트 · 정산대상 숙소</h3>
    <p className="muted">상단 검색창에서 배송일 기준 미정산 작업 후보를 찾을 수 있습니다. 작업일이 배송일과 다를 수 있습니다.</p>
     {query.trim()&&<p className="muted">숙소 검색 {searchResults.length}곳 · 배송리스트에 없는 숙소는 조회만 가능합니다.</p>}
    <div className="settlement-room-list">
     {searchResults.map(room=>{
      const selectedNow=selectedRoomId===room.id;
      const charged=charges.some(t=>t.source_room_id===room.id);
       const linked=hostMap.find(h=>h.room_id===room.id);
      const inDeliveryList=targetRoomIds.has(room.id);
      return <button type="button" key={room.id} className={selectedNow?'selected':''} onClick={()=>choose(room.id)}>
       <strong>{room.room_name}</strong>
       <small>{linked?.host_name||'호스트 연결 확인 필요'} · {room.building_address||'주소 미등록'}</small>
       <span className={!inDeliveryList?'settlement-tag-await':charged?'settlement-tag-charged':pendingDeliveryRooms.some(item=>item.id===room.id)?'settlement-tag-done':'settlement-tag-await'}>
        {!inDeliveryList?'배송리스트 미포함 · 조회만':charged?'청구 확정':pendingDeliveryRooms.some(item=>item.id===room.id)?'미정산 작업 후보 있음':'미정산 기록 확인 필요'}
       </span>
      </button>;
     })}
     {!searchResults.length&&!loading&&!targetError&&<p className="muted">{query.trim()?'일치하는 숙소별칭·주소가 없습니다.':'해당 날짜 배송리스트에 정산할 숙소가 없습니다.'}</p>}
    </div>
   </section>
   <section className="settlement-detail">
    {!selected?<p className="muted">왼쪽에서 정산할 호스트·숙소를 선택해 주세요.</p>:!hasHostMapping?<p className="settlement-warning">이 숙소의 호스트 연결 정보가 아직 없습니다. 호스트별 잔액이 숙소별 잔액으로 잘못 생성되지 않도록 정산을 보류합니다. 주소록을 새로고침해 주세요.</p>:<>
     <h3>{selected.room_name}</h3>
     <p className="muted">{host?.host_name||'호스트 연결 확인 필요'} · {selected.building_address||'배송 주소 미등록'} · 숙소 ID {selected.id.slice(-8)}</p>
     {!targetRoomIds.has(selected.id)&&<p className="settlement-warning" role="status">선택한 {day} 배송리스트에 포함되지 않은 숙소입니다. 등록된 작업내역은 조회할 수 있지만 청구는 확정할 수 없습니다. 날짜 또는 배송관리 숙소별칭을 확인해 주세요.</p>}
     {similarLinkedCount>0&&<p className="settlement-warning" role="status">이 주소·호실과 유사한 다른 숙소 ID({similarRoomIds.map(other=>other.room_name).join(', ')})에 최근 60일 미정산 작업내역 {similarLinkedCount}건이 등록돼 있습니다. 두 숙소 ID가 다르므로 자동 합산·청구하지 않습니다. 수량관리와 배송리스트의 숙소 연결을 확인해 주세요.</p>}
     <div className="settlement-field">
      <label className="settlement-scope-checkbox">
       <input type="checkbox" checked={separate||!host?.host_id}
        disabled={busy||!host?.host_id||!!linkForSelected||groupMembers.length>0}
        onChange={e=>setScope(e.target.checked)}/>
       <span>숙소별 잔액 관리</span>
      </label>
      <p className="muted">선택 시 기본적으로 이 숙소만의 잔액을 사용합니다. 아래에서 다른 숙소를 연결하면 둘 이상의 숙소가 잔액 하나를 공유합니다. 이전 잔액은 자동 이관되지 않습니다.</p>
      {linkForSelected&&<div className="settlement-linked-room">
       <p>현재 공동 정산 그룹: <strong>{rooms.find(row=>row.id===groupAnchor)?.room_name||groupAnchor}</strong></p>
       <p className="muted">대표 숙소의 잔액을 사용합니다. 각 숙소의 작업내역과 청구 기록은 별도 보관됩니다.</p>
       <button type="button" disabled={busy} onClick={unlinkSharedRoom}>이 숙소 공동 정산 연결 해제</button>
      </div>}
      {separate&&!linkForSelected&&<div className="settlement-shared-room-manager">
       <strong>함께 잔액을 사용할 숙소 선택</strong>
       <p className="muted">노란대문·파란대문처럼 여러 숙소를 한 잔액으로 관리할 때 사용합니다. 연결하기 전에 기존 충전 잔액과 청구 이력을 확인해 주세요.</p>
       {groupMembers.length>0&&<div className="settlement-linked-names">
        {groupMembers.map(item=><span key={item.room_id}>{rooms.find(row=>row.id===item.room_id)?.room_name||item.room_id}</span>)}
       </div>}
       <form className="settlement-link-form" onSubmit={linkSharedRoom}>
        <select aria-label="같이 정산할 숙소 선택" required disabled={busy} value={roomToLink} onChange={e=>setRoomToLink(e.target.value)}>
         <option value="">다른 숙소 선택</option>
         {rooms.filter(row=>row.source==='dispatch'&&row.active!==false&&row.id!==groupAnchor&&
          !groupedRoomIds.includes(row.id)&&!sharedLinks.some(item=>item.room_id===row.id))
          .map(row=><option key={row.id} value={row.id}>{row.room_name} · {hostMap.find(item=>item.room_id===row.id)?.host_name||'호스트 미연결'}</option>)}
        </select>
        <button disabled={!roomToLink||busy} type="submit">선택 숙소 연결</button>
       </form>
       <small className="muted">다른 계정에 이미 초기 잔액·청구 이력이 있으면 안전을 위해 연결을 차단하며, 별도의 잔액 이관이 필요합니다.</small>
      </div>}
     </div>
     <div className="settlement-balance">
      <span>현재 이용 가능 잔액</span>
      <strong>{selectedPaidBalance===null?'초기 잔액 미입력':krw(selectedPaidBalance)}</strong>
      <small>계정 {accountKey}</small>
     </div>
     {!isInitialized&&linkForSelected?<div className="settlement-warning">
      이 그룹의 대표 숙소에 초기 잔액이 등록되지 않았습니다.
      <button type="button" disabled={busy} onClick={()=>choose(groupAnchor)}>대표 숙소에서 기존 잔액 등록하기</button>
     </div>:!isInitialized?<form className="settlement-form" onSubmit={initialize}>
      <h4>첫 잔액 등록</h4>
      <label>기존 잔액 (원, 0 또는 음수도 가능)
       <input type="number" required value={initialInput} onChange={e=>setInitialInput(e.target.value)} placeholder="예: 100000"/>
      </label>
      <button type="submit" disabled={busy}>초기 잔액 등록</button>
      <p className="muted">이미 고객이 보유한 잔액을 한 번만 입력합니다. 이후에는 충전·조정 이력으로 관리합니다.</p>
     </form>:<>
      <form className="settlement-form" onSubmit={addTopup}>
       <h4>고객 충전금 추가</h4>
       <label>충전 금액<input type="number" min="1" required value={topUpInput} onChange={e=>setTopUpInput(e.target.value)}/></label>
       <label>입금 메모<input type="text" value={topUpNote} onChange={e=>setTopUpNote(e.target.value)} placeholder="예: 12/12 계좌 입금"/></label>
       <button type="submit" disabled={busy}>충전금 기록</button>
      </form>
      <button className="settlement-plain" type="button" onClick={()=>setShowAdjust(!showAdjust)}>{showAdjust?'조정 접기':'잔액 오류 조정 (이력 보존)'}</button>
      {showAdjust&&<form className="settlement-form" onSubmit={adjust}>
       <label>조정 금액 (±원)<input type="number" required value={adjustInput} onChange={e=>setAdjustInput(e.target.value)}/></label>
       <label>조정 이유<input required minLength={4} value={adjustNote} onChange={e=>setAdjustNote(e.target.value)} placeholder="오류 수정 사유 4글자 이상"/></label>
       <button disabled={busy}>잔액 조정 이력 남기기</button>
      </form>}
     </>}
     <hr/>
     <form className="settlement-form settlement-pricing-settings" onSubmit={saveRecurringDiscount}>
      <h4>숙소별 매회 할인 설정</h4>
      <p className="muted">이 숙소는 앞으로 청구할 때마다 설정한 금액만큼 덜 차감됩니다. 예: 3,000원 설정 시 매회 3,000원 할인.</p>
      <label>매회 할인액 (원)
       <input type="number" min="0" max="100000" step="1" value={discountInput}
        onChange={e=>setDiscountInput(e.target.value)} disabled={busy}/>
      </label>
      <button type="submit" disabled={busy}>매회 할인액 저장</button>
      <small className="muted">현재 저장: {krw(roomDiscount)} · 기존에 확정된 청구와 잔액은 변경하지 않습니다.</small>
     </form>
     <hr/>
     <h4>{day} 수량 기준 정산</h4>
     <p className="muted">{targetRoomIds.has(selected.id)?'이 숙소는 선택일 배송리스트 정산대상입니다.':'이 숙소는 검색으로 조회한 숙소이며 선택일 배송리스트에는 없습니다.'} 최근 기록을 검색할 수 있으며, 청구 확정은 선택일 배송리스트 대상에 한해 오후 1시 이후 가능합니다.</p>
     {billed?<div>
       <p className={refunded?'settlement-warning':'settlement-success'}>{refunded?'청구 취소 완료 · 잔액과 작업 완료 표시가 복구됐습니다.':'이미 청구된 숙소입니다. 동일 날짜에는 중복 청구하지 않습니다.'} 청구액 {krw(-Number(billed.signed_amount))}{Number(billed.extra_amount)>0?' · 추가금 '+krw(billed.extra_amount):''}{Number(billed.discount_amount)>0?' · 할인 '+krw(billed.discount_amount):''}</p>
       {!refunded&&<button type="button" disabled={busy} className="settlement-plain" onClick={refundCharge}>청구 취소 · 잔액 및 작업 복구 (사유 필수)</button>}
       {refunded&&<div className="settlement-refunded-work" aria-label="청구 취소로 복구된 작업내역">
        <h4>미정산으로 복구된 작업내역 · {refundedWorkEntries.length}건</h4>
        {refundedWorkEntries.length?refundedWorkEntries.map(entry=><p key={entry.id} className="muted">
         <strong>{entry.restoredKind==='auto_prior'?'이전 자동완료 취소 · 미정산 복구':'청구 포함 작업 취소 · 미정산 복구'}</strong>
         {' · '+new Date(entry.created_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})+' · '+entry.address+' · 이불 '+entry.duvet+' / 소 '+entry.small+' / 대 '+entry.large}
        </p>):<p className="muted">복구된 작업이 없거나 수량을 직접 입력한 청구입니다.</p>}
        <small className="muted">기존 청구 및 환불 기록은 보존되고 작업 수량은 변경하지 않습니다. 동일 날짜 재청구는 현재 제한되며, 재정산 전에 날짜를 확인해 주세요.</small>
       </div>}
       {!refunded&&<h4>정산완료 작업내역 · {settledEntries.length}건</h4>}
       {!refunded&&(settledEntries.length?settledEntries.map(entry=><p key={entry.id} className="muted">
        <strong>{refunded?'정산취소 이력':entry.autoPrior?'이전 내역 완료 · 청구 제외':'이번 청구 포함'}</strong> · {entry.created_at.slice(0,10)} · {entry.address} · 이불 {entry.duvet} / 소 {entry.small} / 대 {entry.large}
       </p>):<p className="muted">작업내역을 선택하지 않고 수량을 직접 입력해 정산한 건입니다.</p>)}
       {!refunded&&<small>선택한 수량만 이번 청구액에 포함됩니다. 같은 숙소로 확실히 식별되는 이전 미정산 내역은 추가 청구 없이 완료 처리합니다. 모호한 주소는 자동으로 처리하지 않습니다.</small>}
      </div>:
     <form className="settlement-form" onSubmit={charge}>
      <h4>청구 수량 확인</h4>
      <p className="muted">최근 60일의 작업내역 중 숙소 ID 연결 기록과 주소가 일치하는 미연결 후보를 표시합니다. 동일 건물의 다른 호실은 자동 추천하지 않습니다.</p>
      <label>선택 숙소의 옛 작업주소 직접 검색 · 다른 층 기록 제외
       <input type="search" placeholder="예: 종로244-1 2층" value={legacyQuery} onChange={e=>setLegacyQuery(e.target.value)}/>
      </label>
      {legacyQuery.trim()&&<p className="muted">이 숙소·호실로 확실하게 확인되는 작업만 표시합니다. 다른 층 작업은 별도 숙소로 선택해 주세요.</p>}
      {availableEntries.length>0?<fieldset id="settlement-entry-selection" className="settlement-entry-picks">
       <legend>정산할 작업내역 선택 · 과거 내역 함께 선택 가능</legend>
       {availableEntries.map(entry=><label key={entry.id}>
        <input type="checkbox" checked={chosenEntryIds.includes(entry.id)}
         onChange={e=>setChosenEntryIds(old=>e.target.checked?[...old,entry.id]:old.filter(x=>x!==entry.id))}/>
        <span><strong>{entry.delivery_address_id?'숙소 연결':'미연결 · '+(suggestionIds.has(entry.id)?'주소 추천':'직접 검색')}</strong>
         {' · '+entry.created_at.slice(0,10)+' · '+entry.address+' · 이불 '+entry.duvet+' / 소 '+entry.small+' / 대 '+entry.large}</span>
       </label>)}
      </fieldset>:<p className="muted">최근 60일간 일치하는 기록이 없습니다. 과거 작업주소를 검색하거나 수량을 직접 입력할 수 있습니다.</p>}
      <p className="muted">선택한 작업내역은 과거 날짜·미연결 기록도 함께 합산되며, 청구를 확정하면 모두 정산완료로 저장되어 다음 정산 목록에서 제외됩니다.</p>
      <div className="settlement-qty-row">
       {[['duvet','이불커버'],['small','수건 소'],['large','수건 대']].map(([key,label])=><label key={key}>
        {label}<input type="number" min="0" max="100000" disabled={chosenEntryIds.length>0}
         value={chosenEntryIds.length?currentCounts[key]:counts[key]}
         onChange={e=>setCounts(old=>({...old,[key]:e.target.value}))} placeholder="0"/>
       </label>)}
      </div>
      <div className="settlement-form-extra">
       <h4>이번 청구에만 적용할 추가금</h4>
       <p className="muted">예: 단건 추가 배송비 8,000원. 저장된 매회 할인과 다르게 이 청구 건에만 합산됩니다.</p>
       <label>단건 추가금 (원)
        <input type="number" min="0" max="100000000" step="1"
         value={extraInput} onChange={e=>setExtraInput(e.target.value)} placeholder="예: 8000"/>
       </label>
       {extraAmount>0&&<label>추가금 사유 (필수)
        <input type="text" maxLength="300" value={extraReason}
         onChange={e=>setExtraReason(e.target.value)} placeholder="예: 단건 추가 배송비"/>
       </label>}
      </div>
      <div className="settlement-charge-breakdown">
       <span>기본 수량 청구: {krw(settlementCharge(currentCounts))}</span>
       <span>단건 추가금: +{krw(extraAmount||0)}</span>
       <span>숙소 매회 할인: -{krw(roomDiscount)}</span>
      </div>
      <div className="settlement-charge-estimate"><span>최종 청구 예정</span><strong>{krw(estimated)}</strong></div>
      {estimated<=0&&(roomDiscount>0||extraAmount>0)&&<p className="settlement-warning">청구액이 0원 이하입니다. 수량과 매회 할인 설정을 확인해 주세요.</p>}
      <p>청구 후 예상 잔액: <strong>{balanceAfter===null?'초기 잔액 등록 필요':krw(balanceAfter)}</strong></p>
      <label>정산 메모 (선택)<input value={chargeNote} onChange={e=>setChargeNote(e.target.value)}
        placeholder="필요한 경우에만 메모를 남기세요" /></label>
      <button className="settlement-confirm" type="submit" disabled={!canCharge||busy||loading}>청구 확정 · 잔액 차감</button>
      <small>등록일이 아닌 배송할 작업을 선택해 청구합니다. 시스템은 오늘 날짜에 등록한 작업을 선택한 경우 같은 숙소의 이전 미정산 내역을 별도 청구 없이 완료 처리하므로, 확정 전에 해당 이전 기록도 확인해 주세요.</small>
     </form>}
     <hr/>
     <h4>고객 잔액 안내문 {confirmedCopyText?'· 청구 확정':previewText?'· 청구 전 예상':''}</h4>
     {previewText&&!confirmedCopyText&&<p className="settlement-warning">현재는 예상 잔액 안내문입니다. 청구를 확정한 후 고객에게 전달해 주세요.</p>}
     {!copyText&&<p className="muted">{isInitialized?'청구 수량을 선택하거나 입력하면 예상 안내문이 표시됩니다.':'먼저 해당 호스트의 기존 잔액을 등록해야 안내문을 생성할 수 있습니다.'}</p>}
     <textarea readOnly rows={3} value={copyText} placeholder="수량과 기존 잔액을 확인하면 예상 안내문이 표시됩니다. 청구 확정 후 발송 가능합니다."/>
     <button type="button" disabled={!confirmedCopyText} onClick={copy}>확정 잔액 안내문 복사</button>
     {billed&&!refunded&&<button type="button" className="settlement-plain" disabled={busy} onClick={reloadReceipt}>확정 안내문 다시 생성</button>}
     <small>확정 안내문은 실제 청구내역과 최신 잔액을 기준으로 생성됩니다. 복사는 고객에게 발송하는 기능이 아닙니다.</small>
     <hr/>
     <h4>이 계정의 잔액 변동 이력</h4>
     <div className="settlement-transaction-list">{accountLedger.map(row=><div key={row.id}>
      <span>{row.created_at.slice(0,16).replace('T',' ')} · {({charge:'서비스 청구',topup:'충전금',correction:'잔액 조정',refund:'청구 환불'})[row.entry_type]}</span>
      <strong>{Number(row.signed_amount)>0?'+':''}{krw(row.signed_amount)}</strong>
      {row.note&&<small>{row.note}</small>}
     </div>)}{!accountLedger.length&&<p className="muted">변동 기록이 없습니다.</p>}</div>
    </>}
   </section>
  </div>
 </section>;
}
