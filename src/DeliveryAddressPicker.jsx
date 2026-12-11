import React,{useEffect,useMemo,useState} from 'react';

// Visible even if the dispatch integration is temporarily unavailable.
// Database validation still decides whether the entry can be saved.
const SPECIAL=[
 ['1f','서울 용산구 이태원로16길 45','1F'],
 ['2f','서울 용산구 이태원로16길 45','2F'],
 ['3f','서울 용산구 이태원로16길 45','3F'],
 ['5f','서울 용산구 보광로59길 36','5F'],
 ['6f','서울 용산구 보광로59길 36','6F'],
 ['sk','SK','SK']
].map(([alias,building_address,room_name])=>({
 id:'special:'+alias,source:'special',alias,building_address,room_name,
 display_address:alias==='sk'?'SK':building_address+' · '+room_name
}));
const compact=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[^가-힣a-z0-9]/g,'');
const words=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('ko-KR').split(/\s+/).map(compact).filter(Boolean);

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

 const matching=useMemo(()=>{
  const q=compact(query);
  if(q.length<2)return [];
  const tokens=words(query);
  return rooms.map(room=>{
   const label=compact(room.display_address);
   const building=compact(room.building_address);
   const title=compact(room.room_name);
   let rank=0;
   if(room.alias&&q===compact(room.alias))rank=2000;
   else if(label===q||building===q)rank=1400;
   else if(title===q)rank=1300;
   else if(label.includes(q))rank=1100;
   else if(building.includes(q))rank=950;
   else if(tokens.length>1&&tokens.every(token=>label.includes(token)))rank=850;
   else if(title.includes(q))rank=700;
   return {room,rank};
  }).filter(item=>item.rank>0).sort((a,b)=>b.rank-a.rank||
    a.room.display_address.localeCompare(b.room.display_address,'ko')).slice(0,20).map(x=>x.room);
 },[query,rooms]);

 function choose(room){
  const sameBuildingCount=rooms.filter(item=>compact(item.building_address)===compact(room.building_address)).length;
  onSelect({...room,sameBuildingCount});
  setQuery(room.alias||room.display_address);
 }
 function type(value){
  setQuery(value);
  onSelect(null);
  const alias=String(value).trim().toLocaleLowerCase('ko-KR');
  const special=SPECIAL.find(item=>item.alias===alias);
  if(special){
   const resolved=rooms.find(item=>item.id===special.id)||special;
   choose(resolved);
  }
 }
 return <div className="delivery-address-picker">
  <div className="directory-topline">
   <strong>배송관리 숙소 주소록</strong>
   <button type="button" onClick={()=>setRefreshKey(value=>value+1)}>주소록 새로고침</button>
  </div>
  <p className="muted">배송관리에 등록된 숙소를 검색해 선택하세요. 직접 입력한 주소는 등록할 수 없습니다. 예외: 1f, 2f, 3f, 5f, 6f, sk.</p>
  <label>숙소 주소·이름·호수 검색
   <input type="search" autoComplete="off" value={query}
    onChange={event=>type(event.target.value)} placeholder="예: 성미산로, 102호, 5f, sk"/>
  </label>
  {state==='loading'&&<p className="muted" role="status">배송 주소록을 확인하고 있습니다…</p>}
  {state==='error'&&<p className="address-error" role="alert">{message}</p>}
  {selected?<div className="directory-selected" role="status">
    <div><strong>선택한 숙소</strong><span>{selected.room_name}</span></div>
    <p>{selected.building_address}</p>
    {selected.sameBuildingCount>1&&<p className="directory-unit-warning">같은 건물에 {selected.sameBuildingCount}개 숙소가 있습니다. 등록 확정 시 호실을 다시 확인해야 합니다.</p>}
    <button type="button" onClick={()=>{onSelect(null);setQuery('')}}>다른 숙소 선택</button>
   </div>:query&&compact(query).length>=2?<div className="address-candidates directory-candidates">
     <strong>주소록 검색 결과 · {matching.length}개 표시</strong>
     {matching.length?matching.map(room=><button className="address-candidate" key={room.id}
        type="button" onClick={()=>choose(room)}>
       <strong>{room.room_name||'숙소 이름 없음'}</strong><small>{room.building_address}</small>
      </button>):<p className="address-empty">등록된 주소가 없습니다. 배송관리에서 먼저 숙소를 등록해 주세요.</p>}
    </div>:null}
  {!selected&&currentAddress&&<p className="muted">현재 기록 주소: {currentAddress}</p>}
 </div>;
}
