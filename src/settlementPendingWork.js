import {matchingSettlementRooms} from './settlementRoomSearch.js';
import {addressMatchStrength} from './settlementCandidates.js';

// A work record belongs to the date it was recorded, NOT necessarily the day
// it will be delivered. The owner must select work for the chosen delivery.
export function uniqueHistoricalRoomCandidates(rooms,unlinkedEntries,completedIds=[]){
 const active=rooms.filter(r=>r.source==='dispatch'&&r.active!==false);
 const completed=new Set(completedIds);
 const counts=new Map();
 for(const entry of unlinkedEntries){
  if(entry.delivery_address_id!=null||completed.has(entry.id))continue;
  let best=null,score=0,tied=false;
  for(const room of active){
   const strength=addressMatchStrength(entry.address,room);
   if(strength<65)continue; // a building-only address is NEVER enough
   if(strength>score){score=strength;best=room;tied=false;}
   else if(strength===score){tied=true;}
  }
  if(best&&!tied)counts.set(best.id,(counts.get(best.id)||0)+1);
 }
 return counts;
}

export function pendingSettlementWorkRooms(
 rooms,hostMap,targetIds,linkedEntries,completedIds,legacyCounts,query,dayLedger
){
 const allowed=new Set(targetIds);
 const completed=new Set(completedIds);
 const totals=new Map();
 for(const entry of linkedEntries){
  if(!allowed.has(entry.delivery_address_id)||completed.has(entry.id))continue;
  const old=totals.get(entry.delivery_address_id)||{workCount:0,duvet:0,small:0,large:0};
  totals.set(entry.delivery_address_id,{
   workCount:old.workCount+1,
   duvet:old.duvet+(Number(entry.duvet)||0),
   small:old.small+(Number(entry.small)||0),
   large:old.large+(Number(entry.large)||0)
  });
 }
 return matchingSettlementRooms(rooms,hostMap,targetIds,query,dayLedger)
  .filter(room=>allowed.has(room.id)&&(totals.has(room.id)||(legacyCounts?.get(room.id)||0)>0))
  .map(room=>({
   ...room,
   ...(totals.get(room.id)||{workCount:0,duvet:0,small:0,large:0}),
   legacyCandidateCount:legacyCounts?.get(room.id)||0
  }))
  .sort((a,b)=>Number(b.workCount>0)-Number(a.workCount>0)
   ||b.workCount-a.workCount
   ||b.legacyCandidateCount-a.legacyCandidateCount
   ||String(a.room_name||'').localeCompare(String(b.room_name||''),'ko'));
}
