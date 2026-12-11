import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECIAL,specialFromInput,matchingRooms,sameBuildingCount,buildingKey} from '../src/deliveryAddresses.js';

test('all six short aliases select the intended exact floor or virtual address',()=>{
 const expected={
  '1f':'이태원로16길 45 · 1F','2f':'이태원로16길 45 · 2F',
  '3f':'이태원로16길 45 · 3F','5f':'보광로59길 36 · 5F',
  '6f':'보광로59길 36 · 6F','sk':'SK'
 };
 assert.equal(SPECIAL.length,6);
 for(const [alias,ending] of Object.entries(expected)){
  const room=specialFromInput(alias.toUpperCase(),SPECIAL);
  assert.equal(room.id,'special:'+alias);
  assert.ok(room.display_address.endsWith(ending),alias);
 }
 assert.equal(specialFromInput('4f',SPECIAL),null);
});
test('same-building 101 and 102 are different room IDs and both remain searchable',()=>{
 const rooms=[
  {id:'dispatch:r101',building_address:'서울 마포구 성미산로 25',room_name:'101호',display_address:'서울 마포구 성미산로 25 · 101호'},
  {id:'dispatch:r102',building_address:'서울시 마포구 성미산로 25',room_name:'102호',display_address:'서울시 마포구 성미산로 25 · 102호'},
  {id:'dispatch:r103',building_address:'서울 마포구 성미산로 27',room_name:'102호',display_address:'서울 마포구 성미산로 27 · 102호'}
 ];
 assert.equal(sameBuildingCount(rooms,rooms[0]),2);
 const matches=matchingRooms(rooms,'성미산로 25');
 assert.deepEqual(new Set(matches.map(r=>r.id)),new Set(['dispatch:r101','dispatch:r102']));
 assert.notEqual(rooms[0].id,rooms[1].id);
 assert.notEqual(buildingKey(rooms[0].building_address),buildingKey(rooms[2].building_address));
});
test('exception floors at each building demand independent selection',()=>{
 const room=specialFromInput('2f',SPECIAL);
 assert.equal(sameBuildingCount(SPECIAL,room),3);
 assert.equal(sameBuildingCount(SPECIAL,specialFromInput('5f',SPECIAL)),2);
 assert.equal(sameBuildingCount(SPECIAL,specialFromInput('sk',SPECIAL)),1);
});
