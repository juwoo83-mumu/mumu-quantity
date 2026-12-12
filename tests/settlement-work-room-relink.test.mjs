import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidateForUnmatchedWork,unmatchedDailyWork} from '../src/settlementWorkIdentity.js';

const old={id:'old401',source:'dispatch',active:true,alias:'마른내로2길 3, 401',room_name:'마른내로2길 3, 401',building_address:'서울 중구 마른내로2길 3'};
const target={id:'today401',source:'dispatch',active:true,alias:'마른내로2길 3, 401호',room_name:'마른내로2길 3, 401호',building_address:'서울시 중구 마른내로2길 3'};
const other={id:'today501',source:'dispatch',active:true,alias:'마른내로2길 3, 501호',room_name:'마른내로2길 3, 501호',building_address:'서울시 중구 마른내로2길 3'};
const hosts=[{room_id:'old401',host_name:'에린'},{room_id:'today401',host_name:'에린'},{room_id:'today501',host_name:'에린'}];
const entry={id:'work',address:'마른내로2길 3, 401',duvet:6,small:0,large:0,
 delivery_address_id:'old401',created_at:'2026-12-12T00:16:43Z'};

test('current 401 and 401호 from same building/host can be explicitly reconciled',()=>{
 assert.equal(candidateForUnmatchedWork(entry,[old,target,other],hosts,['today401','today501'])?.id,'today401');
 assert.equal(candidateForUnmatchedWork(entry,[old,target,other],hosts,['today501']),null);
 assert.deepEqual(unmatchedDailyWork([entry],[old,target,other],hosts,['today401','today501']).map(x=>x.id),['work']);
});

test('do not link records across room, building, host or ambiguity',()=>{
 const changedHost=hosts.map(x=>x.room_id==='today401'?{...x,host_name:'다른사람'}:x);
 assert.equal(candidateForUnmatchedWork(entry,[old,target],changedHost,['today401']),null);
 assert.equal(candidateForUnmatchedWork(entry,[old,{...target,building_address:'서울 강남구 다른로 1'}],hosts,['today401']),null);
 assert.equal(candidateForUnmatchedWork(entry,[old,other],hosts,['today501']),null);
 const duplicate={...target,id:'duplicate401'};
 assert.equal(candidateForUnmatchedWork(entry,[old,target,duplicate],[
  ...hosts,{room_id:'duplicate401',host_name:'에린'}],['today401','duplicate401']),null);
 assert.equal(candidateForUnmatchedWork({...entry,delivery_address_id:'today401'},[old,target],hosts,['today401']),null);
});

const ui=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../sql/20261212_reconcile_duplicate_work_room_ids.sql',import.meta.url),'utf8');

test('owner settlement lists matching daily work without requiring search input',()=>{
 assert.match(ui,/배송대상 · 미정산 작업 후보/);
 assert.match(ui,/등록 작업 중 배송리스트 ID 불일치/);
 assert.match(ui,/unmatchedDailyWork\(dailyEntries,rooms,hostMap,deliveryTargetIds\)/);
 assert.match(ui,/pendingDeliveryRooms\.map/);
 const candidateHelper=readFileSync(new URL('../src/settlementPendingWork.js',import.meta.url),'utf8');
 assert.match(ui,/pendingSettlementWorkRooms\(/);
 assert.match(candidateHelper,/allowed\.has\(entry\.delivery_address_id\)/);
 assert.match(candidateHelper,/totals\.get\(entry\.delivery_address_id\)/);
 assert.match(ui,/select\('id,address,duvet,small,large,created_at,delivery_address_id'\)/);
});

test('room-ID relinking requires a deliberate owner action and makes no charge',()=>{
 assert.match(ui,/window\.confirm\(msg\)/);
 assert.match(ui,/db\.rpc\('settlement_relink_work_entry'/);
 assert.match(ui,/setSelectedRoomId\(target\.id\)/);
 assert.match(ui,/청구는 아직 진행하지 않았습니다/);
 assert.match(sql,/if not public\.is_owner\(\)/);
 assert.match(sql,/settlement_delivery_targets t/);
 assert.match(sql,/public\.settlement_charge_entries c/);
 assert.match(sql,/public\.settlement_prior_completed_entries c/);
 assert.match(sql,/public\.settlement_work_room_relinks/);
 assert.match(sql,/v_old_key<>v_target_key/);
 assert.match(sql,/v_old_building<>v_target_building/);
 assert.match(sql,/public\.settlement_address_key\(v_old_host\)/);
 assert.doesNotMatch(sql,/insert into public\.settlement_ledger|delete from public\.entries|update public\.settlement_accounts/i);
});
