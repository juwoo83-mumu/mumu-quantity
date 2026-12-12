import {useEffect,useState} from 'react';
import {compact} from './deliveryAddresses.js';

// Independent, owner-authorized read by the actual WORK DATE (KST).
// A service-side read is not blocked by a stale dispatch-target snapshot,
// large history results, or the browser's direct entries/RLS query.
export function useActualTodayEntries(db,accessToken,refresh,workDate){
 const[actualTodayEntries,setActualTodayEntries]=useState([]);
 const[actualTodayLoading,setActualTodayLoading]=useState(true);
 const[actualTodayError,setActualTodayError]=useState('');
 const[actualTodayReadAt,setActualTodayReadAt]=useState(null);
 useEffect(()=>{
  if(!db||!accessToken||!workDate)return;
  let active=true,requestId=0;
  // Never label another day's stale response as the newly selected work date.
  setActualTodayEntries([]);
  setActualTodayReadAt(null);
  const readWorkDate=async()=>{
   if(!active)return;
   const request=++requestId;
   setActualTodayLoading(true);
   setActualTodayError('');
   try{
    const response=await fetch('/api/settlement-work-by-day?date='+encodeURIComponent(workDate),{
     method:'GET',headers:{Authorization:'Bearer '+accessToken},cache:'no-store'
    });
    const payload=await response.json();
    if(!response.ok)throw new Error(payload?.error||'작업 등록일 조회 오류');
    if(payload?.date!==workDate||!Array.isArray(payload.entries))
     throw new Error('서버 작업내역의 조회 날짜가 일치하지 않습니다.');
    if(active&&request===requestId){
     setActualTodayEntries(payload.entries);
     setActualTodayReadAt(Date.now());
    }
   }catch(e){
    if(active&&request===requestId)
     setActualTodayError('작업 등록일 '+workDate+' 조회 오류: '+(e.message||'작업 데이터 조회 실패'));
   }finally{
    if(active&&request===requestId)setActualTodayLoading(false);
   }
  };
  readWorkDate();
  const timer=window.setInterval(()=>{
   if(document.visibilityState==='visible')readWorkDate();
  },60000);
  const onFocus=()=>readWorkDate();
  window.addEventListener('focus',onFocus);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',onFocus);};
 },[db,accessToken,refresh,workDate]);
 return {actualTodayEntries,actualTodayLoading,actualTodayError,actualTodayReadAt};
}

// Both the global history search and selected-room "옛 작업주소" search use
// this same independent server feed. No rolling-window or dispatch-list filter.
export function useSettlementWorkSearch(db,accessToken,refresh,query){
 const[workSearchRows,setWorkSearchRows]=useState([]);
 const[workSearchCompletedIds,setWorkSearchCompletedIds]=useState([]);
 const[workSearchTruncated,setWorkSearchTruncated]=useState(false);
 const[workSearchLoading,setWorkSearchLoading]=useState(false);
 const[workSearchError,setWorkSearchError]=useState('');
 useEffect(()=>{
  const text=compact(query);
  if(!db||!accessToken||text.length<2){
   setWorkSearchRows([]);setWorkSearchCompletedIds([]);
   setWorkSearchTruncated(false);setWorkSearchError('');setWorkSearchLoading(false);
   return;
  }
  let active=true;
  setWorkSearchRows([]);setWorkSearchCompletedIds([]);
  setWorkSearchTruncated(false);setWorkSearchLoading(true);setWorkSearchError('');
  const timer=window.setTimeout(async()=>{
   try{
    const response=await fetch('/api/settlement-work-history?q='+encodeURIComponent(query),{
     method:'GET',headers:{Authorization:'Bearer '+accessToken},cache:'no-store'
    });
    const payload=await response.json();
    if(!response.ok)throw Error(payload?.error||'전체 작업주소 검색 실패');
    if(payload?.query!==query||!Array.isArray(payload.entries)||
       !Array.isArray(payload.completedEntryIds))
     throw Error('과거 작업내역 서버 응답을 확인해 주세요.');
    if(active){
     setWorkSearchRows(payload.entries);
     setWorkSearchCompletedIds(payload.completedEntryIds);
     setWorkSearchTruncated(payload.truncated===true);
    }
   }catch(e){
    if(active){
     setWorkSearchRows([]);setWorkSearchCompletedIds([]);
     setWorkSearchError('전체 작업주소 검색 오류: '+(e?.message||'서버 조회 실패'));
    }
   }finally{if(active)setWorkSearchLoading(false);}
  },250);
  return()=>{active=false;window.clearTimeout(timer);};
 },[db,query,accessToken,refresh]);
 return {workSearchRows,workSearchCompletedIds,workSearchTruncated,
  workSearchLoading,workSearchError};
}
