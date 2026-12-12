import {compact} from './deliveryAddresses.js';

// Same physical room and host display label are required. This proposes a
// correction only; the owner chooses whether to relink an existing work entry.
export const normalizedUnit=room=>compact(room?.alias||room?.room_name).replace(/호$/,'');
export const normalizedBuilding=address=>compact(address).replace(/^서울(특별시|시)/,'서울');

export function candidateForUnmatchedWork(entry,rooms,hostMap,targetIds){
 if(!entry?.delivery_address_id||targetIds.includes(entry.delivery_address_id))return null;
 const old=rooms.find(r=>r.id===entry.delivery_address_id);
 if(!old||old.source!=='dispatch'||old.active===false)return null;
 const key=normalizedUnit(old),building=normalizedBuilding(old.building_address);
 const host=compact(hostMap.find(m=>m.room_id===old.id)?.host_name);
 if(key.length<6||building.length<8||!host)return null;
 const matches=rooms.filter(r=>r.source==='dispatch'&&r.active!==false
  &&targetIds.includes(r.id)&&r.id!==old.id
  &&normalizedUnit(r)===key
  &&normalizedBuilding(r.building_address)===building
  &&compact(hostMap.find(m=>m.room_id===r.id)?.host_name)===host);
 return matches.length===1?matches[0]:null;
}
export function unmatchedDailyWork(entries,rooms,hostMap,targetIds){
 const eligible=new Set(targetIds);
 return entries.filter(e=>!e.delivery_address_id||!eligible.has(e.delivery_address_id))
  .map(e=>({...e,possibleRoom:candidateForUnmatchedWork(e,rooms,hostMap,targetIds)}))
  .sort((a,b)=>Number(!!b.possibleRoom)-Number(!!a.possibleRoom)
    ||String(a.address||'').localeCompare(String(b.address||''),'ko')
    ||String(b.created_at||'').localeCompare(String(a.created_at||'')));
}
