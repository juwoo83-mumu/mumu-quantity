import {uniqueLegacyRoomForEntry,isWorkWithinSettlementWindow} from './settlementCandidates.js';

// One source of truth for both result lists and the final selection action.
// This ONLY validates a possible work selection; it never creates a charge.
export function workSelectionStatus(entry,room,{
 day,rooms,targetRoomIds,completedWorkIdSet,charges
}){
 if(!room||room.source!=='dispatch'||room.active===false){
  return {allowed:false,reason:'숙소·호실을 확실하게 확인할 수 없습니다.'};
 }
 if(!targetRoomIds.has(room.id)){
  return {allowed:false,reason:'선택한 배송일의 배송리스트에 없는 숙소입니다.'};
 }
 if(!isWorkWithinSettlementWindow(entry,day)){
  return {allowed:false,reason:'선택 배송일 기준 최근 60일 이내의 작업만 선택할 수 있습니다.'};
 }
 if(completedWorkIdSet.has(entry.id)){
  return {allowed:false,reason:'이미 청구 또는 정산완료 처리된 작업입니다.'};
 }
 if(charges.some(item=>item.source_room_id===room.id)){
  return {allowed:false,reason:'선택 날짜에 이미 청구된 숙소로 중복 청구할 수 없습니다.'};
 }
 if(entry.delivery_address_id==null){
  if(uniqueLegacyRoomForEntry(entry,rooms)?.id!==room.id){
   return {allowed:false,reason:'옛 주소 기록을 해당 숙소·호실 하나로 특정할 수 없습니다.'};
  }
 }else if(entry.delivery_address_id!==room.id){
  return {allowed:false,reason:'작업에 연결된 숙소 ID가 다릅니다. 다른 호실의 작업은 선택할 수 없습니다.'};
 }
 return {allowed:true,reason:''};
}
