import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECIAL,specialFromInput,matchingRooms,sameBuildingCount,buildingKey,roomConfirmation} from '../src/deliveryAddresses.js';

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
  assert.equal(room.display_address,alias,'quantity stores alias only');
  assert.ok((room.building_address+' · '+room.room_name).endsWith(ending),alias);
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


test('3층 and 4층 at one building are independent lodging choices requiring recheck',()=>{
 const rooms=[
  {id:'dispatch:floor3',building_address:'서울 마포구 성미산로 25, 3층',room_name:'3층',display_address:'서울 마포구 성미산로 25, 3층'},
  {id:'dispatch:floor4',building_address:'서울 마포구 성미산로 25 4층',room_name:'4층',display_address:'서울 마포구 성미산로 25 4층'}
 ];
 assert.equal(sameBuildingCount(rooms,rooms[0]),2);
 assert.notEqual(rooms[0].id,rooms[1].id);
 assert.equal(matchingRooms(rooms,'3층')[0].id,'dispatch:floor3');
});

test('401호 and 501호 at one address both require building-wide recheck',()=>{
 const rooms=[
  {id:'dispatch:401',building_address:'서울 용산구 보광로59길 36',room_name:'401호',display_address:'서울 용산구 보광로59길 36 · 401호'},
  {id:'dispatch:501',building_address:'서울 용산구 보광로59길 36',room_name:'501호',display_address:'서울 용산구 보광로59길 36 · 501호'}
 ];
 assert.equal(sameBuildingCount(rooms,rooms[0]),2);
 assert.equal(matchingRooms(rooms,'501호')[0].id,'dispatch:501');
});

test('named 숙소 바람채 햇살채 are distinct and still grouped by building',()=>{
 const rooms=[
  {id:'dispatch:wind',building_address:'서울 마포구 성미산로 25 바람채',room_name:'바람채',display_address:'서울 마포구 성미산로 25 · 바람채'},
  {id:'dispatch:sun',building_address:'서울 마포구 성미산로 25 햇살채',room_name:'햇살채',display_address:'서울 마포구 성미산로 25 · 햇살채'},
  {id:'dispatch:otherRoad',building_address:'서울 마포구 성산로 25',room_name:'바람채',display_address:'서울 마포구 성산로 25 · 바람채'}
 ];
 assert.equal(sameBuildingCount(rooms,rooms[0]),2);
 assert.equal(matchingRooms(rooms,'햇살채')[0].id,'dispatch:sun');
 assert.notEqual(buildingKey(rooms[0].building_address,rooms[0].room_name),buildingKey(rooms[2].building_address,rooms[2].room_name));
});

test('duplicate aliases on different streets keep distinct IDs and demand recheck',()=>{
 const rooms=[
  {id:'dispatch:a',room_name:'바람채',display_address:'바람채',building_address:'서울 마포구 성미산로 25'},
  {id:'dispatch:b',room_name:'바람채',display_address:'바람채',building_address:'서울 용산구 보광로59길 36'}
 ];
 const matches=matchingRooms(rooms,'바람채');
 assert.equal(matches.length,2);
 assert.notEqual(matches[0].id,matches[1].id);
 assert.equal(roomConfirmation(rooms,rooms[0]).needsDoubleCheck,true);
 assert.equal(roomConfirmation(rooms,rooms[0]).sameBuildingCount,1);
 assert.equal(roomConfirmation(rooms,rooms[0]).duplicateAliases.length,1);
});
test('alias without physical delivery address remains selectable with explicit recheck',()=>{
 const room={id:'dispatch:alias-only',room_name:'햇살채',display_address:'햇살채',building_address:''};
 assert.equal(matchingRooms([room],'햇살채')[0].id,room.id);
 assert.equal(roomConfirmation([room],room).hasNoAddress,true);
 assert.equal(roomConfirmation([room],room).needsDoubleCheck,true);
});
