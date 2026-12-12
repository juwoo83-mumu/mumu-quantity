import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {todaySettlementWorkRooms} from '../src/settlementRoomSearch.js';

const rooms=[
 {id:'dispatch:2f',source:'dispatch',active:true,alias:'종로 244-1, 2층',room_name:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:3f',source:'dispatch',active:true,alias:'종로 244-1, 3층',room_name:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:other',source:'dispatch',active:true,alias:'마른내로2길 3, 401호',room_name:'마른내로2길 3, 401호',building_address:'서울 중구 마른내로2길 3'},
 {id:'dispatch:not-dispatch-today',source:'dispatch',active:true,alias:'종로244길 다른곳',room_name:'종로244길 다른곳',building_address:'서울 종로구 종로 244-1'}
];
const entries=[
 {id:'first',delivery_address_id:'dispatch:2f',duvet:6,small:1,large:0},
 {id:'second',delivery_address_id:'dispatch:2f',duvet:6,small:0,large:0},
 {id:'otherday-room',delivery_address_id:'dispatch:not-dispatch-today',duvet:8,small:0,large:0},
 {id:'old-unlinked',delivery_address_id:null,duvet:2,small:0,large:0}
];
const targets=['dispatch:2f','dispatch:3f','dispatch:other'];

test('2026-12-12 종로 244-1 2층 is visible with two original unbilled work entries',()=>{
 const rows=todaySettlementWorkRooms(rooms,[],targets,entries,'종로244',[]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].room_name,'종로 244-1, 2층');
 assert.equal(rows[0].workCount,2);
 assert.deepEqual({duvet:rows[0].duvet,small:rows[0].small,large:rows[0].large},{duvet:12,small:1,large:0});
});
test('empty search still shows actual daily delivery target work and not empty rooms',()=>{
 const rows=todaySettlementWorkRooms(rooms,[],targets,entries,'',[]);
 assert.deepEqual(rows.map(r=>r.id),['dispatch:2f']);
 assert.equal(todaySettlementWorkRooms(rooms,[],targets,entries,'종로 244-1, 3층',[]).length,0);
});
test('never show other-day target or merge work between different floors, rooms or account groups',()=>{
 const rows=todaySettlementWorkRooms(rooms,[],targets,entries,'종로',[]);
 assert.deepEqual(rows.map(r=>r.id),['dispatch:2f']);
 assert.equal(rows[0].duvet,12);
 assert.ok(!rows.some(r=>r.id==='dispatch:not-dispatch-today'));
});
const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
test('prominent search filters daily registered work and is not buried in bottom scroll list',()=>{
 assert.match(src,/className="settlement-primary-search"/);
 assert.match(src,/placeholder="예: 종로244 \/ 마른내로/);
 assert.match(src,/todaySettlementWorkRooms\(/);
 assert.match(src,/작업이 등록된 정산 대상/);
 assert.match(src,/room\.workCount/);
 assert.match(src,/room\.small/);
 assert.match(src,/setQuery\(e\.target\.value\)/);
 const searchAt=src.indexOf('className="settlement-primary-search"');
 const cardsAt=src.indexOf('aria-label="오늘 등록된 작업이 있는 정산 숙소"');
 const bottomAt=src.indexOf('className="settlement-room-list"');
 assert.ok(searchAt>=0&&cardsAt>searchAt&&bottomAt>cardsAt);
});
test('work table refreshes after app focus without altering dispatch targets or ledger',()=>{
 assert.match(src,/window\.addEventListener\('focus',refreshWork\)/);
 assert.match(src,/document\.addEventListener\('visibilitychange',onVisible\)/);
 assert.match(src,/setDailyEntries\(data\|\|\[\]\)/);
 assert.match(src,/lastWorkPollRef\.current<45000/);
 const marker=src.slice(src.indexOf('const refreshWork=async()=>'),src.indexOf('const timer=window.setInterval(refreshWork,30000)'));
 assert.match(marker,/db\.from\('entries'\)/);
 assert.doesNotMatch(marker,/sync_settlement_delivery_targets|db\.from\('settlement_ledger'\)|db\.rpc\(/);
});
