import test from 'node:test';
import assert from 'node:assert/strict';
import {addressMatchStrength,suggestedUnlinkedEntries,searchUnlinkedEntries} from '../src/settlementCandidates.js';

const rooms=[
 {id:'r1',alias:'',room_name:'종로244-1 2층',display_address:'종로244-1 2층',building_address:'서울 종로 244-1'},
 {id:'r2',alias:'',room_name:'종로244-1 3층',display_address:'종로244-1 3층',building_address:'서울 종로 244-1'},
 {id:'r3',alias:'',room_name:'테라스하우스',display_address:'테라스하우스',building_address:'서울 마포구 독막로 10'}
];
const records=[
 {id:'e1',address:'종로244-1 2층',delivery_address_id:null},
 {id:'e2',address:'서울 종로 244-1',delivery_address_id:null},
 {id:'e3',address:'테라스하우스',delivery_address_id:null},
 {id:'e4',address:'종로244-1 3층',delivery_address_id:null},
 {id:'e5',address:'종로244-1 2층',delivery_address_id:'r2'}
];
test('unique historical aliases can be proposed without changing the source entry',()=>{
 assert.deepEqual(suggestedUnlinkedEntries(records,rooms[0],rooms).map(r=>r.id),['e1']);
 assert.deepEqual(suggestedUnlinkedEntries(records,rooms[2],rooms).map(r=>r.id),['e3']);
 assert.ok(addressMatchStrength('종로244-1 2층',rooms[0])>0);
});
test('same-building-only records stay unassigned; no cross-room or already-linked proposals',()=>{
 assert.equal(suggestedUnlinkedEntries(records,rooms[0],rooms).some(x=>x.id==='e2'),false);
 assert.equal(suggestedUnlinkedEntries(records,rooms[0],rooms).some(x=>x.id==='e4'||x.id==='e5'),false);
});
test('manual historical lookup is explicit and has a minimum search length',()=>{
 assert.equal(searchUnlinkedEntries(records,'종').length,0);
 assert.deepEqual(searchUnlinkedEntries(records,'244-1 3층').map(x=>x.id),['e4']);
});
