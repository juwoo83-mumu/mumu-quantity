import React,{useEffect,useMemo,useState} from 'react';

import {SPECIAL,compact,buildingKey,sameBuildingCount,specialFromInput,matchingRooms} from './deliveryAddresses.js';

export default function DeliveryAddressPicker({accessToken,selected,onSelect,currentAddress}){
 const[rooms,setRooms]=useState(SPECIAL);
 const[query,setQuery]=useState('');
 const[state,setState]=useState('loading');
 const[message,setMessage]=useState('');
 const[refreshKey,setRefreshKey]=useState(0);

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
 const siblings=useMemo(()=>!selected?[]:rooms.filter(room=>
   buildingKey(room.building_address,room.room_name)===buildingKey(selected.building_address,selected.room_name)
   &&room.id!==selected.id),[rooms,selected]);


 function choose(room){
  const siblingCount=sameBuildingCount(rooms,room);
  onSelect({...room,sameBuildingCount:siblingCount});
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
  <p className="muted">배송관리에 등록된 숙소를 검색해 선택하세요. 직접 입력한 주소는 등록할 수 없습니다. 예외: 1f, 2f, 3f, 5f, 6f, sk.</p>
  <label>숙소 주소·층·호수·숙소명 검색
   <input type="search" autoComplete="off" value={query}
    onChange={event=>type(event.target.value)} placeholder="예: 성미산로, 3층, 501호, 바람채, 5f, sk"/>
  </label>
  {state==='loading'&&<p className="muted" role="status">배송 주소록을 확인하고 있습니다…</p>}
  {state==='error'&&<p className="address-error" role="alert">{message}</p>}
  {selected?<div className="directory-selected" role="status">
    <div><strong>선택한 숙소</strong><span>{selected.room_name||selected.display_address}</span></div>
    <p>{selected.building_address}</p>
    {selected.sameBuildingCount>1&&<>
    <p className="directory-unit-warning">같은 건물에 {selected.sameBuildingCount}개 숙소가 있습니다. 층·호수·숙소명(예: 바람채·햇살채)을 비교한 뒤 선택해 주세요.</p>
    <div className="directory-sibling-options"><strong>같은 건물의 다른 숙소</strong>
      {siblings.slice(0,20).map(other=><button type="button" key={other.id} onClick={()=>choose(other)}>
        {other.room_name||other.display_address}
      </button>)}
    </div>
   </>}
    <button type="button" onClick={()=>{onSelect(null);setQuery('')}}>다른 숙소 선택</button>
   </div>:query&&compact(query).length>=2?<div className="address-candidates directory-candidates">
     <strong>주소록 검색 결과 · {matching.length}개 표시</strong>
     {matching.length?matching.map(room=><button className="address-candidate" key={room.id}
        type="button" onClick={()=>choose(room)}>
       <strong>{room.room_name||'숙소 이름 없음'}</strong><small>{room.display_address}</small>
      </button>):<p className="address-empty">등록된 주소가 없습니다. 배송관리에서 먼저 숙소를 등록해 주세요.</p>}
    </div>:null}
  {!selected&&currentAddress&&<p className="muted">현재 기록 주소: {currentAddress}</p>}
 </div>;
}
