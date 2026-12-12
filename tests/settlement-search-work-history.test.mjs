import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compact} from '../src/deliveryAddresses.js';
import {matchingSettlementRooms} from '../src/settlementRoomSearch.js';

const sql=readFileSync(new URL('../sql/20261212_search_actual_settlement_work_history.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const sections=readFileSync(new URL('../src/SettlementWorkSections.jsx',import.meta.url),'utf8');
const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
const server=readFileSync(new URL('../api/settlement-work-history.js',import.meta.url),'utf8');
const statusSource=readFileSync(new URL('../src/settlementWorkSelection.js',import.meta.url),'utf8');

test('marne address searches match whitespace-variant historic work',()=>{
 const spellings=['마른내로2길3','마른내로 2길 3','마른내로2길 3, 401','마른내로 2길 3 에린4층'];
 assert.equal(compact(spellings[0]),compact(spellings[1]));
 assert.ok(compact(spellings[2]).includes(compact('마른내로2길3')));
 assert.ok(compact(spellings[3]).includes(compact('마른내로2길3')));
});

test('directory-only search cannot substitute for actual work entry search',()=>{
 const rooms=[{id:'roomA',source:'dispatch',active:true,alias:'파란대문',room_name:'파란대문',display_address:'파란대문',building_address:'서울시 종로구 다른길'}];
 assert.equal(matchingSettlementRooms(rooms,[],['roomA'],'마른내로2길3',[]).length,0);
 assert.match(sql,/from public\.entries e/);
 assert.match(sql,/public\.settlement_address_key\(e\.address\) like/);
 assert.match(sql,/order by e\.created_at desc/);
 assert.doesNotMatch(sql,/settlement_delivery_targets/);
});

test('work history search is owner-only, read-only, all dates, and bounded',()=>{
 assert.match(sql,/if not public\.is_owner\(\) then/);
 assert.match(sql,/returns table\(/);
 assert.match(sql,/security definer/);
 assert.match(sql,/limit least\(greatest\(coalesce\(p_limit,120\),1\),200\)/);
 assert.match(sql,/revoke execute on function public\.settlement_search_work_entries\(text,integer\)/);
 assert.doesNotMatch(sql,/insert into|delete from|update public\./i);
});

test('owner search displays unlinked and old raw work in a dedicated component',()=>{
 assert.match(hooks,/\/api\/settlement-work-history\?q=/);
 assert.match(hooks,/setWorkSearchRows\(payload\.entries\)/);
 assert.match(server,/admin\.from\('entries'\)/);
 assert.match(server,/historyRowMatches\(entry,term\)/);
 assert.match(sections,/옛 작업주소 직접검색 결과/);
 assert.match(sections,/작업 날짜와 배송일은 다를 수 있습니다/);
 assert.match(sections,/호실·숙소 ID 확인 필요/);
 assert.match(sections,/entry\.address/);
 assert.match(sections,/entry\.duvet/);
 assert.match(sections,/entry\.delivery_address_id/);
 assert.match(sections,/onSelect\(entry,room\)/);
 assert.match(ui,/<HistoricalWorkSearchSection/);
});

test('actual work search does not change eligibility for charging or room IDs',()=>{
 assert.match(ui,/targetRoomIds\.has\(selected\.id\)/);
 assert.match(ui,/db\.rpc\('settlement_confirm_charge_adjusted'|db\.rpc\('settlement_confirm_charge'/);
 assert.doesNotMatch(sql,/update public\.entries|settlement_confirm_charge/);
});
