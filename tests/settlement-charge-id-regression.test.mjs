import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../sql/20261212_settlement_charge_id_disambiguation.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('selected work can be charged without ambiguous id/entry aliases',()=>{
 assert.match(sql,/declare key text;v_charge_id uuid;/);
 assert.match(sql,/returning settlement_ledger\.id into v_charge_id/);
 assert.match(sql,/select entry_id,v_charge_id from unnest\(p_entry_ids\) entry_id/);
 assert.match(sql,/select rk\.address_key,min\(rk\.id\) as room_id from room_keys rk/);
 assert.match(sql,/group by rk\.address_key having count\(distinct rk\.id\)=1/);
 assert.match(sql,/select e\.id,p_room_id,v_charge_id,auth\.uid\(\)/);
 assert.match(sql,/return v_charge_id;/);
 assert.doesNotMatch(sql,/declare key text;id uuid|select e\.id,p_room_id,id,auth\.uid\(\)|min\(id\)/);
});

test('charge still saves invoice and all selected entries, and gets an owner-only receipt',()=>{
 assert.match(sql,/insert into public\.settlement_ledger\(/);
 assert.match(sql,/insert into public\.settlement_charge_entries\(entry_id,charge_id\)/);
 assert.match(sql,/insert into public\.settlement_prior_completed_entries\(entry_id,room_id,charge_id,completed_by\)/);
 assert.match(sql,/settlement_delivery_targets t/);
 assert.match(sql,/if not public\.is_owner\(\)/);
 assert.match(sql,/time '13:00'/);
 assert.match(sql,/이미 청구에 사용된 수량 기록입니다/);
 assert.match(ui,/db\.rpc\('settlement_confirm_charge_adjusted'/);
 assert.match(ui,/db\.rpc\('settlement_get_receipt'/);
 assert.match(ui,/setConfirmedReceipt\(\{roomId,day:chargeDay,text\}\)/);
 assert.match(ui,/disabled=\{!confirmedCopyText\} onClick=\{copy\}/);
});
