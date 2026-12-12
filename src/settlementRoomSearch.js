import {compact} from './deliveryAddresses.js';

// Blank search = the selected day's delivery list only.
// An explicit search can locate any active Airbnb room for investigation.
// Eligibility for billing still comes EXCLUSIVELY from the selected day's delivery targets.
export function matchingSettlementRooms(rooms,hostMap,targetIds,query,dayLedger){
 const q=compact(query);
 const target=new Set(targetIds);
 const hostByRoom=new Map(hostMap.map(h=>[h.room_id,h.host_name||'']));
 const billed=new Set(dayLedger.filter(r=>r.entry_type==='charge').map(r=>r.source_room_id));
 return rooms.filter(r=>
  r.source==='dispatch'&&r.active!==false&&
  (!q?target.has(r.id):
   [r.alias,r.room_name,r.display_address,r.building_address,hostByRoom.get(r.id)]
    .some(value=>compact(value).includes(q)))
 ).sort((a,b)=>
  Number(target.has(b.id))-Number(target.has(a.id))||
  Number(billed.has(a.id))-Number(billed.has(b.id))||
  String(a.room_name||'').localeCompare(String(b.room_name||''),'ko')
 );
}

const buildingKey=address=>compact(address).replace(/^서울특별시/,'서울').replace(/^서울시/,'서울');
const unitKey=room=>compact(room?.alias||room?.room_name).replace(/호$/,'');

// Visible warning only. Never merge or bill work belonging to a DIFFERENT room ID.
export function possiblyDuplicateRoomIds(room,rooms){
 if(!room)return [];
 const building=buildingKey(room.building_address);
 const unit=unitKey(room);
 if(building.length<8||unit.length<5)return [];
 return rooms.filter(other=>other.id!==room.id&&other.source==='dispatch'&&other.active!==false
  &&buildingKey(other.building_address)===building&&unitKey(other)===unit);
}

// Today's work must appear in the settlement queue even if not yet charged.
// Match by the *exact* room ID (not shared prepaid account or building alone).
// Query is normalized in matchingSettlementRooms, so "종로244" finds "종로 244-1".
export function todaySettlementWorkRooms(rooms,hostMap,targetIds,entries,query,dayLedger){
 const target=new Set(targetIds);
 const totals=new Map();
 for(const row of entries){
  if(!target.has(row.delivery_address_id))continue;
  const old=totals.get(row.delivery_address_id)||{workCount:0,duvet:0,small:0,large:0};
  totals.set(row.delivery_address_id,{
   workCount:old.workCount+1,
   duvet:old.duvet+(Number(row.duvet)||0),
   small:old.small+(Number(row.small)||0),
   large:old.large+(Number(row.large)||0)
  });
 }
 return matchingSettlementRooms(rooms,hostMap,targetIds,query,dayLedger)
  .filter(room=>target.has(room.id)&&totals.has(room.id))
  .map(room=>({...room,...totals.get(room.id)}))
  .sort((a,b)=>b.workCount-a.workCount||
   String(a.room_name||'').localeCompare(String(b.room_name||''),'ko'));
}
