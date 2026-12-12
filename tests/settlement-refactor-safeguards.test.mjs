import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {todayKST,isoDaysAfter,isoDaysBefore} from '../src/settlementDates.js';
import {workSelectionStatus} from '../src/settlementWorkSelection.js';

const rooms=[
 {id:'dispatch:2f',source:'dispatch',active:true,alias:'종로 244-1, 2층',room_name:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:3f',source:'dispatch',active:true,alias:'종로 244-1, 3층',room_name:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'},
 {id:'special:sk',source:'special',active:true,alias:'SK',room_name:'SK',building_address:''}
];
const today={id:'today2f',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',
 delivery_address_id:'dispatch:2f',created_at:'2026-12-12T00:13:39.862Z'};
const old2={...today,id:'old2f',delivery_address_id:null,address:'종로244-1 2층',created_at:'2026-12-08T07:12:15.824Z'};
const old3={...today,id:'old3f',delivery_address_id:null,address:'종로244-1 3층',created_at:'2026-12-08T07:12:15.824Z'};
const ctx=(overrides={})=>({day:'2026-12-12',rooms,targetRoomIds:new Set(['dispatch:2f','dispatch:3f']),
 completedWorkIdSet:new Set(),charges:[],...overrides});
const allow=(row,room,context=ctx())=>workSelectionStatus(row,room,context).allowed;

test('Seoul dates advance and subtract calendar days without device-zone guesses',()=>{
 assert.equal(isoDaysBefore('2026-12-12',60),'2026-10-13');
 assert.equal(isoDaysAfter('2026-12-12',1),'2026-12-13');
 assert.match(todayKST(),/^\d{4}-\d{2}-\d{2}$/);
});

test('2026-12-12 linked Jongro 2F work and distinct older 2F/3F work are separately eligible',()=>{
 assert.equal(allow(today,rooms[0]),true);
 assert.equal(allow(old2,rooms[0]),true);
 assert.equal(allow(old3,rooms[1]),true);
 assert.equal(allow(old2,rooms[1]),false);
 assert.equal(allow(old3,rooms[0]),false);
 assert.equal(allow({...old2,delivery_address_id:'dispatch:3f'},rooms[0]),false);
});

test('out-of-target, completed, charged, special, future, stale and missing room work are rejected',()=>{
 assert.equal(allow(today,rooms[0],ctx({targetRoomIds:new Set(['dispatch:3f'])})),false);
 assert.equal(allow(today,rooms[0],ctx({completedWorkIdSet:new Set([today.id])})),false);
 assert.equal(allow(today,rooms[0],ctx({charges:[{source_room_id:'dispatch:2f',entry_type:'charge'}]})),false);
 assert.equal(allow({...today,delivery_address_id:'special:sk'},rooms[2]),false);
 assert.equal(allow(today,null),false);
 assert.equal(allow({...today,created_at:'2026-12-13T00:00:00Z'},rooms[0]),false);
 assert.equal(allow({...today,created_at:'2026-09-01T00:00:00Z'},rooms[0]),false);
});

test('ambiguous historical addresses never auto-select into another host/floor',()=>{
 const aliasDuplicate={...rooms[0],id:'dispatch:duplicate-2f',building_address:'서울 강남구 다른길 9'};
 assert.equal(allow(old2,rooms[0],ctx({rooms:[...rooms,aliasDuplicate]})),false);
 assert.equal(allow({...old2,address:'서울 종로구 종로 244-1'},rooms[0]),false);
});

test('reader modules are read-only and owner charge RPC remains in orchestration',()=>{
 const repo=readFileSync(new URL('../src/settlementWorkRepository.js',import.meta.url),'utf8');
 const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
 const view=readFileSync(new URL('../src/SettlementWorkSections.jsx',import.meta.url),'utf8');
 const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 assert.doesNotMatch(repo,/\.insert\(|\.delete\(|\.update\(|db\.rpc\(/);
 assert.doesNotMatch(hooks,/\.insert\(|\.delete\(|\.update\(/);
 assert.doesNotMatch(view,/db\.from\(|db\.rpc\(/);
 assert.match(panel,/db\.rpc\('settlement_confirm_charge_adjusted'/);
 assert.match(panel,/const check=workSelectionStatus\(entry,room,workSelectionContext\)/);
 assert.match(view,/const status=workSelectionStatus\(entry,room,selectionContext\)/);
});

test('dedicated modules preserve separate KST feed and prior-day work API contracts',()=>{
 const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
 const repo=readFileSync(new URL('../src/settlementWorkRepository.js',import.meta.url),'utf8');
 const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 assert.match(hooks,/export function useActualTodayEntries\(/);
 assert.match(hooks,/export function useSettlementWorkSearch\(/);
 assert.match(hooks,/db\.rpc\('settlement_search_work_entries'/);
 assert.match(hooks,/\/api\/settlement-work-by-day\?date=/);
 assert.match(repo,/export async function loadLegacyRows\(/);
 assert.match(repo,/export async function loadLinkedWorkRows\(/);
 assert.match(repo,/export async function loadPriorCompleted\(/);
 assert.match(panel,/useActualTodayEntries\(db,session\?\.access_token,refresh,workDate\)/);
 assert.match(panel,/useSettlementWorkSearch\(db,session\?\.access_token,refresh,query\)/);
});
