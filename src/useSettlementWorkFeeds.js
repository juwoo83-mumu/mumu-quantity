import {useEffect,useState} from 'react';
import {compact} from './deliveryAddresses.js';
import {todayKST,isoDaysAfter} from './settlementDates.js';

// Fetches the actual KST registration day independent of chosen delivery day.
export function useActualTodayEntries(db,accessToken,refresh){
 const[actualTodayEntries,setActualTodayEntries]=useState([]);
 const[actualTodayLoading,setActualTodayLoading]=useState(true);
 const[actualTodayError,setActualTodayError]=useState('');
 const[actualTodayReadAt,setActualTodayReadAt]=useState(null);
 // These records are today's REAL quantity registrations, regardless of the
 // delivery day chosen in the settlement date picker. A failure in the long
 // history/ledger load must not hide the worker's latest quantity records.
 useEffect(()=>{
  if(!db||!accessToken)return;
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
 },[db,accessToken,refresh]);


 return {actualTodayEntries,actualTodayLoading,actualTodayError,actualTodayReadAt};
}

// Debounced read-only owner search, independent of today's quantity feed.
export function useSettlementWorkSearch(db,accessToken,refresh,query){
 const[workSearchRows,setWorkSearchRows]=useState([]);
 const[workSearchLoading,setWorkSearchLoading]=useState(false);
 const[workSearchError,setWorkSearchError]=useState('');
 // Search actual work-entry history, not just the chosen day's delivery directory.
 // Server enforces owner-only access; addresses are normalized across all dates.
 useEffect(()=>{
  const text=compact(query);
  if(!db||!accessToken||text.length<2){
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
 },[db,query,accessToken,refresh]);

 return {workSearchRows,workSearchLoading,workSearchError};
}
