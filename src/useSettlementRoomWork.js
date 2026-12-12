import {useEffect,useState} from 'react';

// The selected room's checkbox list must NEVER depend on receipt/ledger fetches.
// This read-only feed is authorized on the server and revalidates the room ID.
export function useSettlementRoomWork(accessToken,roomId,day,refresh){
 const[rows,setRows]=useState([]);
 const[completedEntryIds,setCompletedEntryIds]=useState([]);
 const[loading,setLoading]=useState(false);
 const[error,setError]=useState('');
 const[readAt,setReadAt]=useState(null);
 useEffect(()=>{
  if(!roomId||!accessToken||!day){
   setRows([]);setCompletedEntryIds([]);setLoading(false);setError('');setReadAt(null);
   return;
  }
  let active=true;
  setRows([]);setCompletedEntryIds([]);setLoading(true);setError('');setReadAt(null);
  const load=async()=>{
   try{
    const params=new URLSearchParams({room_id:roomId,date:day});
    const response=await fetch('/api/settlement-room-work?'+params,{
     headers:{Authorization:'Bearer '+accessToken},cache:'no-store'
    });
    const payload=await response.json();
    if(!response.ok)throw new Error(payload?.error||'정산할 숙소 작업 조회 실패');
    if(payload?.room_id!==roomId||payload?.date!==day||
       !Array.isArray(payload.entries)||!Array.isArray(payload.completedEntryIds))
     throw new Error('선택 숙소의 작업내역 응답이 올바르지 않습니다.');
    if(active){
     setRows(payload.entries);
     setCompletedEntryIds(payload.completedEntryIds);
     setReadAt(Date.now());
    }
   }catch(e){
    if(active)setError('정산할 작업내역 별도 조회 실패: '+(e?.message||'서버 연결 실패'));
   }finally{if(active)setLoading(false);}
  };
  load();
  return()=>{active=false;};
 },[accessToken,roomId,day,refresh]);
 return {rows,completedEntryIds,loading,error,readAt};
}
