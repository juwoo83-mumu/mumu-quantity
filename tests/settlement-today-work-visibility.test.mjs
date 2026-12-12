import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pendingSettlementWorkRooms,uniqueHistoricalRoomCandidates} from '../src/settlementPendingWork.js';

const rooms=[
 {id:'dispatch:2f',source:'dispatch',active:true,alias:'종로 244-1, 2층',room_name:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:3f',source:'dispatch',active:true,alias:'종로 244-1, 3층',room_name:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:other',source:'dispatch',active:true,alias:'마른내로2길 3, 401호',room_name:'마른내로2길 3, 401호',building_address:'서울 중구 마른내로2길 3'},
 {id:'dispatch:not-today',source:'dispatch',active:true,alias:'다른곳',room_name:'다른곳',building_address:'서울 종로구 종로 242'},
 {id:'special:sk',source:'special',active:true,alias:'SK',room_name:'SK',building_address:'SK'}
];
const targets=['dispatch:2f','dispatch:3f','dispatch:other'];
const entries=[
 {id:'work-from-dec10',delivery_address_id:'dispatch:2f',duvet:6,small:1,large:0,created_at:'2026-12-10T06:00:00Z'},
 {id:'work-from-dec11',delivery_address_id:'dispatch:2f',duvet:6,small:0,large:0,created_at:'2026-12-11T06:00:00Z'},
 {id:'work-completed',delivery_address_id:'dispatch:2f',duvet:5,small:0,large:0,created_at:'2026-12-07T06:00:00Z'},
 {id:'work-other-delivery',delivery_address_id:'dispatch:not-today',duvet:8,small:0,large:0,created_at:'2026-12-09T06:00:00Z'},
 {id:'work-sk',delivery_address_id:'special:sk',duvet:12,small:0,large:0,created_at:'2026-12-11T06:00:00Z'}
];
const unlinked=[
 {id:'old-3f',address:'종로244-1 3층',delivery_address_id:null,duvet:6,small:0,large:0,created_at:'2026-12-09T06:00:00Z'},
 {id:'old-completed',address:'종로244-1 3층',delivery_address_id:null,duvet:5,small:0,large:0,created_at:'2026-12-07T06:00:00Z'},
 {id:'building-only',address:'서울 종로구 종로 244-1',delivery_address_id:null,duvet:20,small:0,large:0,created_at:'2026-12-08T06:00:00Z'},
 {id:'other-room',address:'마른내로2길 3, 401호',delivery_address_id:null,duvet:4,small:0,large:0,created_at:'2026-12-06T06:00:00Z'}
];
const completed=['work-completed','old-completed'];

test('delivery day uses unbilled previously recorded work, not only same-day work',()=>{
 const candidates=uniqueHistoricalRoomCandidates(rooms,unlinked,completed);
 const rows=pendingSettlementWorkRooms(rooms,[],targets,entries,completed,candidates,'종로244',[]);
 assert.equal(rows.length,2);
 assert.equal(rows[0].id,'dispatch:2f');
 assert.deepEqual({workCount:rows[0].workCount,duvet:rows[0].duvet,small:rows[0].small,large:rows[0].large},
  {workCount:2,duvet:12,small:1,large:0});
 assert.equal(rows[1].id,'dispatch:3f');
 assert.equal(rows[1].workCount,0); // No live room ID for old work.
 assert.equal(rows[1].legacyCandidateCount,1); // Requires owner selection, NOT auto-billed.
});

test('older completed/charged work cannot reappear as pending, even if it matches a lodging',()=>{
 const candidates=uniqueHistoricalRoomCandidates(rooms,unlinked,completed);
 const rows=pendingSettlementWorkRooms(rooms,[],targets,entries,completed,candidates,'',[]);
 assert.ok(rows.every(r=>r.duvet!==17));
 assert.equal(rows.find(r=>r.id==='dispatch:2f').duvet,12);
 assert.equal(candidates.get('dispatch:3f'),1);
});

test('never merge neighboring floor counts, legacy work or another delivery room into billed quantity',()=>{
 const candidates=uniqueHistoricalRoomCandidates(rooms,unlinked,completed);
 const rows=pendingSettlementWorkRooms(rooms,[],targets,entries,completed,candidates,'',[]);
 assert.deepEqual(rows.map(r=>r.id).sort(),['dispatch:2f','dispatch:3f','dispatch:other'].sort());
 assert.equal(rows.find(r=>r.id==='dispatch:3f').duvet,0);
 assert.equal(rows.find(r=>r.id==='dispatch:other').workCount,0);
 assert.equal(rows.find(r=>r.id==='dispatch:other').legacyCandidateCount,1);
 assert.ok(!rows.some(r=>r.id==='dispatch:not-today'||r.id==='special:sk'));
 assert.equal(candidates.get('dispatch:2f'),undefined); // Building-only ambiguous address excluded.
});

test('ambiguous old aliases never receive a suggested room or a fabricated amount',()=>{
 const duplicate={...rooms[1],id:'dispatch:duplicate-3f'};
 const match=uniqueHistoricalRoomCandidates([...rooms,duplicate],unlinked,completed);
 assert.equal(match.has('dispatch:3f'),false);
 assert.equal(match.has('dispatch:duplicate-3f'),false);
 assert.equal(match.has('dispatch:2f'),false);
});

const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('owner UI distinguishes selected delivery day from historical work date',()=>{
 assert.match(src,/이번 배송 정산대기 작업·숙소 찾기/);
 assert.match(src,/등록일과 배송일은 다를 수 있습니다/);
 assert.match(src,/pendingSettlementWorkRooms\(/);
 assert.match(src,/uniqueHistoricalRoomCandidates\(/);
 assert.match(src,/최근 60일/);
 assert.match(src,/과거 주소기록/);
 assert.match(src,/수량 자동 합산 안 함/);
 assert.match(src,/숙소 ID 연결/);
 const searchAt=src.indexOf('className="settlement-primary-search"');
 const cardsAt=src.indexOf('aria-label="선택 배송일에 정산할 미정산 작업 후보"');
 const bottomAt=src.indexOf('className="settlement-room-list"');
 assert.ok(searchAt>=0&&cardsAt>searchAt&&bottomAt>cardsAt);
});

test('previous-date unbilled work readers are paged with original Seoul date bounds',()=>{
 const repository=readFileSync(new URL('../src/settlementWorkRepository.js',import.meta.url),'utf8');
 assert.match(repository,/async function loadLinkedWorkRows\(db,day\)/);
 assert.match(repository,/\.gte\('created_at',isoDaysBefore\(day,60\)/);
 assert.match(repository,/\.lt\('created_at',isoDaysAfter\(day,1\)/);
 assert.match(repository,/\.not\('delivery_address_id','is',null\)/);
 assert.match(repository,/\.range\(offset,offset\+999\)/);
 assert.match(src,/loadChargeWorkLocks\(db\)/);
 assert.match(src,/loadPriorCompleted\(db\)/);
 assert.match(src,/completedWorkIds/);
 assert.match(src,/setPendingLinkedWork\(linkedWorkData\)/);
});

test('background legacy refresh remains independent and read-only',()=>{
 assert.match(src,/window\.addEventListener\('focus',refreshWork\)/);
 assert.match(src,/document\.addEventListener\('visibilitychange',onVisible\)/);
 assert.match(src,/setPendingLinkedWork\(linked\)/);
 assert.match(src,/setRecentUnlinked\(legacy\)/);
 const marker=src.slice(src.indexOf('const refreshWork=async()=>'),src.indexOf('const timer=window.setInterval(refreshWork,30000)'));
 assert.match(marker,/loadLinkedWorkRows\(db,day\)/);
 assert.doesNotMatch(marker,/sync_settlement_delivery_targets|db\.from\('settlement_ledger'\)|db\.rpc\(/);
});
