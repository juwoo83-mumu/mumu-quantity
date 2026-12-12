import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settlementCopyText} from '../src/settlementMath.js';

const sql=readFileSync(new URL('../sql/20261212_settlement_prior_auto_complete.sql',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('customer receipt is based on confirmed charge and authoritative post-charge balance',()=>{
 assert.match(panel,/db\.rpc\('settlement_confirm_charge'/);
 assert.match(panel,/db\.from\('settlement_ledger'\)\.select\('id,entry_type,duvet,small,large,signed_amount'\)\.eq\('id',chargeId\)/);
 assert.match(panel,/db\.from\('settlement_balances'\)\.select\('balance'\)\.eq\('account_key',key\)/);
 assert.match(panel,/setConfirmedReceipt\(\{roomId,day:chargeDay,text:settlementCopyText\(posted,Number\(balance\.balance\)\)\}\)/);
 assert.match(panel,/copyText=localReceipt\|\|/);
 assert.equal(settlementCopyText({duvet:2,small:3,large:1},9100),'이불 1세트, 수건 소 3, 대 1, 잔액 9,100원\n입금 확인 부탁드려요');
});

test('prior unselected work is marked complete without increasing the selected invoice',()=>{
 assert.match(sql,/create table if not exists public\.settlement_prior_completed_entries/);
 assert.match(sql,/if exists\([\s\S]*?e\.id=any\(p_entry_ids\)[\s\S]*?e\.created_at>=\(p_day::timestamp at time zone 'Asia\/Seoul'\)/);
 assert.match(sql,/e\.created_at<\(p_day::timestamp at time zone 'Asia\/Seoul'\)/);
 assert.match(sql,/insert into public\.settlement_prior_completed_entries\(entry_id,room_id,charge_id,completed_by\)/);
 assert.match(sql,/public\.settlement_charge_entries\(entry_id,charge_id\)/);
 assert.match(sql,/and not exists\(select 1 from public\.settlement_prior_completed_entries c where c\.entry_id=e\.id\)/);
 assert.match(sql,/on conflict\(entry_id\) do nothing/);
 assert.match(panel,/entry\.autoPrior\?'이전 내역 완료 · 청구 제외'/);
 assert.match(panel,/setBilledEntries\(\[\.\.\.links\.map/);
});

test('prior unlinked addresses require an unambiguous exact lodging identity',()=>{
 assert.match(sql,/having count\(distinct id\)=1/);
 assert.match(sql,/k\.room_id=p_room_id and k\.address_key=public\.settlement_address_key\(e\.address\)/);
 assert.match(sql,/e\.delivery_address_id=p_room_id or/);
 assert.match(sql,/e\.delivery_address_id is null/);
 assert.match(sql,/where d\.source='dispatch' and d\.active/);
});

test('do not weaken existing owner, delivery-list, cutoff or duplicate-billing guards',()=>{
 assert.match(sql,/if not public\.is_owner\(\)/);
 assert.match(sql,/settlement_delivery_targets t/);
 assert.match(sql,/time '13:00'/);
 assert.match(sql,/해당 숙소의 정산일 청구가 이미 확정되었습니다/);
 assert.match(sql,/이미 정산완료 처리된 과거 작업내역/);
 assert.match(sql,/'airbnb',auth\.uid\(\)/);
 assert.match(sql,/enable row level security/);
});
