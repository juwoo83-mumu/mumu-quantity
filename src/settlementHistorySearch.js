import {compact} from './deliveryAddresses.js';
import {uniqueLegacyRoomForEntry} from './settlementCandidates.js';

// Shared client/server address identity: spaces, punctuation, case ignored.
// Never match entries by host alone; two rooms on one host remain separate.
export const historyNeedle=query=>compact(query).slice(0,100);
export function historyRowMatches(entry,needle){
 return needle.length>=2&&compact(entry?.address).includes(needle);
}
export function roomForHistoricalEntry(entry,rooms){
 return entry.delivery_address_id
  ?rooms.find(room=>room.id===entry.delivery_address_id)||null
  :uniqueLegacyRoomForEntry(entry,rooms);
}
export function groupedHistoricalWork(entries,rooms,hostMap=[],completedIds=[]){
 const done=new Set(completedIds), groups=new Map();
 for(const entry of entries){
  const room=roomForHistoricalEntry(entry,rooms);
  const id=room?.id||'unmatched';
  if(!groups.has(id))groups.set(id,{
   roomId:id,roomName:room?.room_name||'호실 확인 필요',
   hostId:hostMap.find(x=>x.room_id===id)?.host_id||null,
   hostName:hostMap.find(x=>x.room_id===id)?.host_name||'',
   count:0,completed:0,pending:0
  });
  const group=groups.get(id);
  group.count+=1;
  if(done.has(entry.id))group.completed+=1;
  else group.pending+=1;
 }
 return [...groups.values()].sort((a,b)=>b.count-a.count
  ||a.roomName.localeCompare(b.roomName,'ko'));
}
