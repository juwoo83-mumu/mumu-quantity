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

const owner=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
const sections=readFileSync(new URL('../src/SettlementWorkSections.jsx',import.meta.url),'utf8');
const selection=readFileSync(new URL('../src/settlementWorkSelection.js',import.meta.url),'utf8');

test('work-day feed uses owner-authenticated server endpoint independent of delivery date',()=>{
 const start=hooks.indexOf('const readWorkDate=async()=>');
 const end=hooks.indexOf('const timer=window.setInterval(',start);
 assert.ok(start>=0&&end>start);
 const fetch=hooks.slice(start,end);
 assert.match(fetch,/\/api\/settlement-work-by-day\?date=/);
 assert.match(fetch,/encodeURIComponent\(workDate\)/);
 assert.match(fetch,/Authorization:'Bearer '\+accessToken/);
 assert.match(fetch,/setActualTodayEntries\(payload\.entries\)/);
 assert.match(fetch,/setActualTodayError\(/);
 assert.doesNotMatch(fetch,/db\.from\('entries'\)|settlement_search_work_entries|settlement_delivery_targets|\.eq\('delivery_date',day\)/);
});

test('selected registration date UI is separate from delivery date and above historic search',()=>{
 const intro=owner.indexOf('className="settlement-primary-search"');
 const today=owner.indexOf('<ActualTodayWorkSection');
 const historical=owner.indexOf('<HistoricalWorkSearchSection');
 const queue=owner.indexOf('aria-label="선택 배송일에 정산할 미정산 작업 후보"');
 assert.ok(intro>0&&today>intro&&historical>today&&queue>historical);
 assert.match(owner,/작업 등록일 조회/);
 assert.match(owner,/value=\{workDate\}/);
 assert.match(owner,/useActualTodayEntries\(db,session\?\.access_token,refresh,workDate\)/);
 assert.match(sections,/aria-label="선택 날짜의 실제 수량등록 작업내역"/);
 assert.match(sections,/수량등록 작업내역/);
 assert.match(sections,/등록 수량: 이불커버 \{entry\.duvet\}개/);
 assert.match(sections,/이 작업을 '\+day\+' 배송 정산에 선택/);
 assert.match(sections,/actualTodayError&&<p className="settlement-error" role="alert">/);
 assert.match(owner,/setShowAllActualToday\(v=>!v\)/);
});

test('registration date fetch remains read-only and uses explicit shared work selection guard',()=>{
 const start=hooks.indexOf('const readWorkDate=async()=>');
 const end=hooks.indexOf('const timer=window.setInterval(',start);
 const fetch=hooks.slice(start,end);
 assert.doesNotMatch(fetch,/db\.rpc|\.insert\(|\.update\(|\.delete\(|settlement_confirm_charge/);
 assert.match(selection,/targetRoomIds\.has\(room\.id\)/);
 assert.match(selection,/completedWorkIdSet\.has\(entry\.id\)/);
 assert.match(selection,/isWorkWithinSettlementWindow\(entry,day\)/);
 assert.match(owner,/workSelectionStatus\(entry,room,workSelectionContext\)/);
 assert.match(sections,/onSelect\(entry,room\)/);
 assert.match(owner,/function selectFromAddressSearch\(entry,room\)/);
});
