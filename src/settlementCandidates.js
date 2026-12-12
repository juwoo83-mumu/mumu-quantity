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
