import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterActuallyRegisteredToday,actualTodayWorkTotals} from '../src/settlementTodayWork.js';

const rooms=[
 {id:'dispatch:S6NocjLrzbSGbiRoySoE',room_name:'종로 244-1, 2층',alias:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:R4s95sV4XLkbufz0D2rN',room_name:'종로 244-1, 3층',alias:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:other',room_name:'마른내로2길 3',alias:'마른내로2길 3',building_address:'서울 중구 마른내로2길 3'}
];
const actualToday=[
 {id:'aa5f56fa-d42a-479d-b47c-3a13b7e37cb6',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',delivery_address_id:rooms[0].id,duvet:6,small:0,large:0,created_at:'2026-12-12T00:13:39.862Z'},
 {id:'374d5a2b-18e8-4c5e-ad94-4461f8fedf80',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',delivery_address_id:rooms[0].id,duvet:6,small:1,large:0,created_at:'2026-12-11T23:42:47.426Z'},
 {id:'other',address:'서울 중구 마른내로2길 3',delivery_address_id:rooms[2].id,duvet:8,small:0,large:2,created_at:'2026-12-12T01:00:00Z'}
];

test('2026-12-12 today actual Jongro 244 2F work is shown twice with correct quantities',()=>{
 const rows=filterActuallyRegisteredToday(actualToday,rooms,'종로244');
 assert.deepEqual(rows.map(x=>x.id),actualToday.slice(0,2).map(x=>x.id));
 assert.deepEqual(actualTodayWorkTotals(rows),{workCount:2,duvet:12,small:1,large:0});
});

test('normalized Korean address includes spaced, no-space, floor and room name matching',()=>{
 assert.equal(filterActuallyRegisteredToday(actualToday,rooms,'종로 244').length,2);
 assert.equal(filterActuallyRegisteredToday(actualToday,rooms,'종로244-1,2층').length,2);
 assert.equal(filterActuallyRegisteredToday(actualToday,rooms,'종로 244-1, 3층').length,0);
 assert.equal(filterActuallyRegisteredToday(actualToday,rooms,'마른내로2길3').length,1);
 assert.equal(filterActuallyRegisteredToday(actualToday,rooms,'').length,3);
});

test('blank address entries still match stable lodging labels when old address differs',()=>{
 const work=[{id:'alias',address:'직원 임시 주소',delivery_address_id:rooms[0].id,duvet:4,small:0,large:0}];
 assert.deepEqual(filterActuallyRegisteredToday(work,rooms,'종로 244').map(x=>x.id),['alias']);
 assert.equal(filterActuallyRegisteredToday(work,rooms,'종로 244-1 3층').length,0);
});

test('actual feed is fetched separately from selected delivery date and history RPC, reporting failures',()=>{
 const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 const start=src.indexOf('const readActualToday=async()=>');
 const end=src.indexOf('const timer=window.setInterval(',start);
 assert.ok(start>=0&&end>start);
 const fetch=src.slice(start,end);
 assert.match(fetch,/const today=todayKST\(\)/);
 assert.match(fetch,/db\.from\('entries'\)/);
 assert.match(fetch,/\.gte\('created_at',today\+'T00:00:00\+09:00'\)/);
 assert.match(fetch,/\.lt\('created_at',isoDaysAfter\(today,1\)\+'T00:00:00\+09:00'\)/);
 assert.match(fetch,/\.order\('created_at',\{ascending:false\}\)/);
 assert.match(fetch,/setActualTodayEntries\(data\|\|\[\]\)/);
 assert.match(fetch,/setActualTodayError\(/);
 assert.doesNotMatch(fetch,/p_query:query|settlement_search_work_entries|settlement_delivery_targets|\.eq\('delivery_date',day\)/);
});

test('today entries show above old-address search and selected-day settlement queue',()=>{
 const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 const anchor=src.indexOf('className="settlement-primary-search"');
 const today=src.indexOf('aria-label="오늘 실제 수량등록 작업내역"');
 const historical=src.indexOf('aria-label="옛 작업주소 직접검색 결과"');
 const queue=src.indexOf('aria-label="선택 배송일에 정산할 미정산 작업 후보"');
 assert.ok(anchor>0&&today>anchor&&historical>today&&queue>historical);
 assert.match(src,/오늘 수량등록 작업내역/);
 assert.match(src,/등록 수량: 이불커버 \{entry\.duvet\}개/);
 assert.match(src,/이 작업을 \{day\} 배송 정산에 선택/);
 assert.match(src,/이 숙소는 해당 배송일 청구 확정됨/);
 assert.match(src,/actualTodayError&&<p className="settlement-error" role="alert">/);
 assert.match(src,/setShowAllActualToday\(v=>!v\)/);
});

test('today registration read-only until user explicitly selects an entry and confirms charge',()=>{
 const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 const start=src.indexOf('const readActualToday=async()=>');
 const end=src.indexOf('const timer=window.setInterval(',start);
 const fetch=src.slice(start,end);
 assert.doesNotMatch(fetch,/db\.rpc|\.insert\(|\.update\(|\.delete\(|settlement_confirm_charge/);
 assert.match(src,/targetRoomIds\.has\(room\.id\)/);
 assert.match(src,/const completed=completedWorkIdSet\.has\(entry\.id\)/);
 assert.match(src,/selectFromAddressSearch\(entry,room\)/);
 assert.match(src,/if\(!targetRoomIds\.has\(room\.id\)\)/);
});
