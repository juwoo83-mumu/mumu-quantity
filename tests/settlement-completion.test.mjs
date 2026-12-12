import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../sql/20261212_settlement_unlinked_without_review.sql',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('explicitly selected unlinked older records do not need a separate review note',()=>{
 assert.match(sql,/delivery_address_id=p_room_id or delivery_address_id is null/);
 assert.doesNotMatch(sql,/delivery_address_id is null and length\(btrim/);
 assert.doesNotMatch(sql,/length\(btrim\(coalesce\(p_note/);
 assert.doesNotMatch(panel,/미연결 작업내역 \{unlinkedChosen\.length\}건 선택됨/);
 assert.doesNotMatch(panel,/if\(unlinkedChosen\.length&&!window\.confirm/);
 assert.doesNotMatch(panel,/chargeNote\.trim\(\)\.length<4/);
 assert.match(panel,/정산 메모 \(선택\)/);
});

test('all selected historic entry IDs are atomically linked to the completed charge',()=>{
 assert.match(sql,/created_at>=\(\(p_day-60\)/);
 assert.match(sql,/if source_count>0 then[\s\S]*insert into public\.settlement_charge_entries\(entry_id,charge_id\)/);
 assert.match(sql,/select entry_id,id from unnest\(p_entry_ids\) entry_id/);
 assert.match(panel,/links\.filter\(row=>row\.charge_id===billed\?\.id\)/);
 assert.match(panel,/정산완료 작업내역/);
 assert.match(panel,/정산완료/);
});

test('settlement still requires delivery-list membership and prohibits duplicate charges',()=>{
 assert.match(sql,/settlement_delivery_targets t[\s\S]*t\.room_id=p_room_id/);
 assert.match(sql,/time '13:00'/);
 assert.match(sql,/해당 숙소의 정산일 청구가 이미 확정되었습니다/);
 assert.match(sql,/settlement_charge_entries where entry_id=any\(p_entry_ids\)/);
 assert.match(sql,/if not public\.is_owner\(\)/);
});

test('unselected previous records are cleared separately only for the same lodging',()=>{
 assert.match(sql,/insert into public\.settlement_charge_entries\(entry_id,charge_id\)[\s\S]*unnest\(p_entry_ids\)/);
 assert.doesNotMatch(sql,/update public\.entries/);
 const autoSql=readFileSync(new URL('../sql/20261212_settlement_prior_auto_complete.sql',import.meta.url),'utf8');
 assert.match(autoSql,/e\.delivery_address_id=p_room_id or/);
 assert.match(autoSql,/having count\(distinct id\)=1/);
 assert.match(panel,/오늘 날짜에 등록한 작업을 선택한 경우 같은 숙소의 이전 미정산 내역을 별도 청구 없이 완료 처리/);
});

test('linked room work records retain their lodging ID for correct labels',()=>{
 assert.match(panel,/db\.from\('entries'\)\.select\('id,address,duvet,small,large,created_at,delivery_address_id'\)/);
 assert.match(panel,/setSettledEntries\(\[\]\)/);
});
