import {compact} from './deliveryAddresses.js';

// Historical work entries often predate the stable dispatch room ID.
// Suggest only uniquely attributable addresses; do not silently merge rooms in one building.
export function addressMatchStrength(address,room){
 const value=compact(address);
 if(!value||value.length<4||!room)return 0;
 const alias=compact(room.alias);
 const name=compact(room.room_name);
 const display=compact(room.display_address);
 const building=compact(room.building_address);
 if([alias,name,display].some(s=>s.length>=4&&s===value))return 100;
 if(building.length>=6&&name.length>=2&&value.includes(building)&&value.includes(name))return 85;
 if(name.length>=6&&value.includes(name))return 65;
 if(building.length>=8&&value===building)return 40;
 return 0;
}

export function suggestedUnlinkedEntries(entries,room,rooms){
 if(!room)return [];
 return entries.filter(entry=>{
  if(entry.delivery_address_id!==null&&entry.delivery_address_id!==undefined)return false;
  const score=addressMatchStrength(entry.address,room);
  if(!score)return false;
  return !rooms.some(other=>other.id!==room.id&&addressMatchStrength(entry.address,other)>=score);
 });
}

export function searchUnlinkedEntries(entries,query){
 const term=compact(query);
 if(term.length<2)return [];
 return entries.filter(entry=>!entry.delivery_address_id&&compact(entry.address).includes(term)).slice(0,120);
}


// A historical entry without a stable room ID can only be selected from a
// global address search when its best alias match resolves to ONE active room.
// Compare against ALL active rooms (not only today's delivery list) to catch
// duplicate aliases at other properties before suggesting a link.
export function uniqueLegacyRoomForEntry(entry,rooms){
 if(!entry||entry.delivery_address_id!=null)return null;
 let found=null,maxScore=0,ambiguous=false;
 for(const room of rooms){
  if(room.source!=='dispatch'||room.active===false)continue;
  const score=addressMatchStrength(entry.address,room);
  if(score<65)continue; // Building-only matches cannot identify a specific floor.
  if(score>maxScore){found=room;maxScore=score;ambiguous=false;}
  else if(score===maxScore)ambiguous=true;
 }
 return ambiguous?null:found;
}

export function legacyWorkForRoom(entries,room,rooms){
 if(!room)return [];
 return entries.filter(entry=>entry.delivery_address_id==null&&
   uniqueLegacyRoomForEntry(entry,rooms)?.id===room.id);
}

// The selected day is a DELIVERY day; accept work from the preceding 60 days
// and up through the chosen delivery date, never future-dated or completed work.
export function isWorkWithinSettlementWindow(entry,day){
 if(!entry?.created_at||!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return false;
 const delivery=Date.parse(day+'T00:00:00+09:00');
 const made=Date.parse(entry.created_at);
 return Number.isFinite(delivery)&&Number.isFinite(made)&&
  made>=delivery-60*86400000&&made<delivery+86400000;
}
