// Pure directory helpers, shared by the UI and regression tests.
export const SPECIAL=[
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
export const compact=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[^가-힣a-z0-9]/g,'');
const words=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('ko-KR').split(/\s+/).map(compact).filter(Boolean);
// A building may be represented as "3층", "401호", "5F" or as named rooms
// such as 바람채 / 햇살채. Keep those rooms DISTINCT; only group by building.
export function buildingKey(address,roomName=''){
 let value=String(address||'').normalize('NFKC').toLowerCase()
  .replace(/서울특별시|서울시/g,'서울').trim();
 const name=String(roomName||'').normalize('NFKC').toLowerCase().trim();
 if(/^[가-힣a-z]{2,12}$/.test(name)&&value.endsWith(name)){
  const start=value.length-name.length;
  if(start>0&&/[\s,·#]/.test(value[start-1])){
   value=value.slice(0,start).replace(/[\s,·#]+$/,'').trim();
  }
 }
 const unit=/(?:\s|[,·#])+(?:(?:지하|b)\s*\d{1,4}\s*(?:층|호)|\d{1,4}\s*(?:층|호)|\d{1,2}\s*f)\s*$/i;
 while(unit.test(value))value=value.replace(unit,'').trim();
 return compact(value);
}
export const sameBuildingCount=(rooms,room)=>rooms.filter(item=>
 buildingKey(item.building_address,item.room_name)===buildingKey(room.building_address,room.room_name)).length;
export function specialFromInput(input,rooms){
 const alias=String(input||'').trim().toLocaleLowerCase('ko-KR');
 const special=SPECIAL.find(item=>item.alias===alias);
 return special?(rooms.find(item=>item.id===special.id)||special):null;
}
export function matchingRooms(rooms,query){
 const q=compact(query);if(q.length<2)return [];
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
 }).filter(x=>x.rank>0).sort((a,b)=>b.rank-a.rank||
   a.room.display_address.localeCompare(b.room.display_address,'ko')).slice(0,20).map(x=>x.room);
}
,'i');
  value=value.replace(suffix,'').trim();
 }
 const unit=/(?:\s|[,·#])+(?:(?:지하|b)\s*\d{1,4}\s*(?:층|호)|\d{1,4}\s*(?:층|호)|\d{1,2}\s*f)\s*$/i;
 while(unit.test(value))value=value.replace(unit,'').trim();
 return compact(value);
}
export const sameBuildingCount=(rooms,room)=>rooms.filter(item=>buildingKey(item.building_address,item.room_name)===buildingKey(room.building_address,room.room_name)).length;
export function specialFromInput(input,rooms){
 const alias=String(input||'').trim().toLocaleLowerCase('ko-KR');
 const special=SPECIAL.find(item=>item.alias===alias);
 return special?(rooms.find(item=>item.id===special.id)||special):null;
}
export function matchingRooms(rooms,query){
 const q=compact(query);if(q.length<2)return [];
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
 }).filter(x=>x.rank>0).sort((a,b)=>b.rank-a.rank||
   a.room.display_address.localeCompare(b.room.display_address,'ko')).slice(0,20).map(x=>x.room);
}
