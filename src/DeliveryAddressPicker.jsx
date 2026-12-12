import React,{useEffect,useMemo,useState} from 'react';

import {SPECIAL,compact,roomConfirmation,specialFromInput,matchingRooms} from './deliveryAddresses.js';

export default function DeliveryAddressPicker({accessToken,selected,onSelect,currentAddress,resetSignal=0}){
 const[rooms,setRooms]=useState(SPECIAL);
 const[query,setQuery]=useState('');
 const[state,setState]=useState('loading');
 const[message,setMessage]=useState('');
 const[refreshKey,setRefreshKey]=useState(0);

 // A confirmed save or edit clears the *internal* search text as well as the parent form.
 // Avoid resetting on each unselect: typing a new query also calls onSelect(null).
 useEffect(()=>{setQuery('');},[resetSignal]);

 useEffect(()=>{
  if(!accessToken)return;
  let cancelled=false;
  setState('loading');
  const refresh=refreshKey>0?'?refresh=1':'';
  fetch('/api/shipping-addresses'+refresh,{
   headers:{Authorization:'Bearer '+accessToken},cache:'no-store'
  }).then(async response=>{
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'주소록 연결에 실패했습니다.');
   return result.rooms;
  }).then(list=>{
   if(cancelled)return;
   if(!Array.isArray(list))throw Error('잘못된 주소록 응답입니다.');
   setRooms(list);
   setState('ready');
   setMessage('');
  }).catch(error=>{
   if(cancelled)return;
   setRooms(SPECIAL);
   setState('error');
   setMessage(error.message+' 배송관리 주소는 선택할 수 없으며, 사전 등록된 예외 주소만 사용 가능합니다.');
  });
  return()=>{cancelled=true;};
 },[accessToken,refreshKey]);

 const matching=useMemo(()=>matchingRooms(rooms,query),[query,rooms]);
 const confirmation=useMemo(()=>selected?roomConfirmation(rooms,selected):null,[selected,rooms]);


 function choose(room){
  onSelect({...room,...roomConfirmation(rooms,room)});
  setQuery(room.alias||room.display_address);
 }
 function type(value){
  setQuery(value);
  onSelect(null);
  const special=specialFromInput(value,rooms);
  if(special)choose(special);
 }
 return <div className="delivery-address-picker">
  <div className="directory-topline">
   <strong>배송관리 숙소 주소록</strong>
   <button type="button" onClick={()=>setRefreshKey(value=>value+1)}>주소록 새로고침</button>
  </div>
  <p className="muted">배송관리 숙소별칭을 검색해 선택하세요. 기록에는 별칭만 저장합니다. 동일 별칭은 배송 주소로 구분합니다. 예외: 1f, 2f, 3f, 5f, 6f, sk.</p>
  <label>숙소 주소·층·호수·숙소명 검색
   <input type="search" autoComplete="off" value={query}
    onChange={event=>type(event.target.value)} placeholder="예: 성미산로, 3층, 501호, 바람채, 5f, sk"/>
  </label>
  {state==='loading'&&<p className="muted" role="status">배송 주소록을 확인하고 있습니다…</p>}
  {state==='error'&&<p className="address-error" role="alert">{message}</p>}
  {selected?<div className="directory-selected" role="status">
    <div><strong>숙소별칭</strong><span>{selected.room_name||selected.display_address}</span></div>
    <p>{selected.building_address||'배송 주소 미등록 (별칭으로만 관리)'}</p>
    {confirmation?.needsDoubleCheck&&<>
    <p className="directory-unit-warning">{confirmation?.siblings?.length>0
      ?'같은 건물에 여러 숙소가 있습니다. 층·호수·숙소명을 확인하세요.'
      :confirmation?.duplicateAliases?.length>0
       ?'동일한 숙소별칭을 사용하는 다른 숙소가 있습니다. 배송 주소를 비교하세요.'
       :'배송 주소가 없는 숙소입니다. 숙소별칭이 맞는지 재확인하세요.'}</p>
    {confirmation?.siblings?.length>0&&<div className="directory-sibling-options"><strong>같은 건물의 다른 숙소</strong>
      {confirmation.siblings.slice(0,20).map(other=><button type="button" key={other.id} onClick={()=>choose(other)}>
        {other.room_name||other.display_address}
      </button>)}
    </div>}
    {confirmation?.duplicateAliases?.length>0&&<div className="directory-sibling-options"><strong>같은 별칭의 다른 숙소</strong>
      {confirmation.duplicateAliases.slice(0,20).map(other=><button type="button" key={other.id} onClick={()=>choose(other)}>
        {(other.room_name||other.display_address)+' · '+(other.building_address||'주소 미등록')+' · ID '+other.id.slice(-6)}
      </button>)}
    </div>}
   </>}
    <button type="button" onClick={()=>{onSelect(null);setQuery('')}}>다른 숙소 선택</button>
   </div>:query&&compact(query).length>=2?<div className="address-candidates directory-candidates">
     <strong>주소록 검색 결과 · {matching.length}개 표시</strong>
     {matching.length?matching.map(room=><button className="address-candidate" key={room.id}
        type="button" onClick={()=>choose(room)}>
       <strong>{room.room_name||'숙소별칭 없음'}</strong>
        <small>{room.building_address||'배송 주소 미등록'} · 숙소ID {room.id.slice(-6)}</small>
      </button>):<p className="address-empty">등록된 주소가 없습니다. 배송관리에서 먼저 숙소를 등록해 주세요.</p>}
    </div>:null}
  {!selected&&currentAddress&&<p className="muted">현재 기록 주소: {currentAddress}</p>}
 </div>;
}
