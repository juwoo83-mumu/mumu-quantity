import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchingSettlementRooms,possiblyDuplicateRoomIds} from '../src/settlementRoomSearch.js';
import {searchUnlinkedEntries} from '../src/settlementCandidates.js';

const rooms=[
 {id:'linked-401',source:'dispatch',active:true,alias:'마른내로2길 3, 401',room_name:'마른내로2길 3, 401',display_address:'마른내로2길 3, 401',building_address:'서울 중구 마른내로2길 3'},
 {id:'target-401',source:'dispatch',active:true,alias:'마른내로2길 3, 401호',room_name:'마른내로2길 3, 401호',display_address:'마른내로2길 3, 401호',building_address:'서울시 중구 마른내로2길 3'},
 {id:'other-501',source:'dispatch',active:true,alias:'마른내로2길 3, 501호',room_name:'마른내로2길 3, 501호',display_address:'마른내로2길 3, 501호',building_address:'서울 중구 마른내로2길 3, 5층'},
 {id:'other-building',source:'dispatch',active:true,alias:'마른내로2길 3, 401호',room_name:'마른내로2길 3, 401호',building_address:'서울 강남구 다른로 11'},
 {id:'excluded',source:'special',active:true,room_name:'마른내로2길3',alias:'SK',building_address:''},
 {id:'inactive',source:'dispatch',active:false,room_name:'마른내로2길3',alias:'',building_address:''}
];
const targets=['target-401'];

test('space-free main room search finds the stored spaced building address',()=>{
 const r=matchingSettlementRooms(rooms,[],targets,'마른내로2길3',[]);
 assert.deepEqual(new Set(r.map(x=>x.id)),new Set(['target-401','linked-401','other-501','other-building']));
 assert.equal(r[0].id,'target-401','actual delivery target should be shown first');
 const r2=matchingSettlementRooms(rooms,[],targets,'마른내로 2길 3',[]);
 assert.deepEqual(r2.map(x=>x.id),r.map(x=>x.id));
});

test('without a search term, the settlement queue contains ONLY day-specific delivery targets',()=>{
 assert.deepEqual(matchingSettlementRooms(rooms,[],targets,'',[]).map(x=>x.id),['target-401']);
 assert.deepEqual(matchingSettlementRooms(rooms,[],targets,'  ',[]).map(x=>x.id),['target-401']);
});

test('explicit lookup can find a non-target record without adding it to billable list',()=>{
 const found=matchingSettlementRooms(rooms,[],targets,'401',[]);
 assert.ok(found.some(x=>x.id==='linked-401'));
 assert.ok(found.some(x=>x.id==='target-401'));
 assert.ok(!targets.includes('linked-401'));
 const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 assert.match(panel,/targetRoomIds\.has\(selected\.id\)/);
 assert.match(panel,/배송리스트 미포함 · 조회만/);
 assert.match(panel,/두 숙소 ID가 다르므로 자동 합산·청구하지 않습니다/);
});

test('similar 401/401호 IDs in the same building warn but 501 and other buildings do not',()=>{
 const related=possiblyDuplicateRoomIds(rooms[1],rooms);
 assert.deepEqual(related.map(x=>x.id),['linked-401']);
 assert.deepEqual(possiblyDuplicateRoomIds(rooms[2],rooms),[]);
});

test('historical unlinked matching addresses are not truncated at 40',()=>{
 const oldEntries=Array.from({length:65},(_,i)=>({
  id:'old'+i,delivery_address_id:null,address:i%2?'마른내로2길 3 에린4층':'마른내로 2길 3 5층'
 }));
 const found=searchUnlinkedEntries(oldEntries,'마른내로2길3');
 assert.equal(found.length,65);
 assert.equal(searchUnlinkedEntries([...oldEntries,{id:'linked',address:'마른내로 2길 3,401',delivery_address_id:'linked-401'}],'마른내로2길3').length,65);
});
