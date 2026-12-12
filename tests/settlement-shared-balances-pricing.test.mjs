import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settlementCharge,settlementAdjustedCharge,settlementCopyText} from '../src/settlementMath.js';

const sql=readFileSync(new URL('../sql/20261212_shared_room_balances_and_discounts.sql',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('per-room recurring 3000 discount reduces every charge, one-off 8000 extra applies only to that invoice',()=>{
 const q={duvet:2,small:0,large:0};
 assert.equal(settlementCharge(q),15000);
 assert.equal(settlementAdjustedCharge(q,3000),12000);
 assert.equal(settlementAdjustedCharge(q,3000,8000),20000);
 assert.equal(settlementAdjustedCharge(q,3000),12000);
 assert.equal(settlementAdjustedCharge({duvet:0,small:0,large:0},0,8000),8000);
 assert.equal(settlementAdjustedCharge(q,30000),-15000); // UI/DB must block non-positive invoice.
 assert.throws(()=>settlementAdjustedCharge(q,-1),/invalid recurring discount/);
 assert.throws(()=>settlementAdjustedCharge(q,0,-1),/invalid one-off extra/);
});

test('receipt includes exactly saved per-charge extra and discount, not altered account balance',()=>{
 assert.equal(settlementCopyText({duvet:2,small:0,large:0,extra_amount:8000,discount_amount:3000,extra_note:'추가 배송'},55000),
  '이불 1세트, 추가금 8,000원 (추가 배송), 할인 3,000원, 잔액 55,000원');
 assert.match(sql,/\x27extra_amount\x27,v_charge\.extra_amount/);
 assert.match(sql,/\x27discount_amount\x27,v_charge\.discount_amount/);
 assert.match(sql,/\x27balance\x27,v_balance/);
});

test('shared room balance connections are separate from room-specific work IDs',()=>{
 assert.match(sql,/create table if not exists public\.settlement_shared_room_accounts/);
 assert.match(sql,/room_id text primary key/);
 assert.match(sql,/primary_room_id text not null/);
 assert.match(sql,/return 'room:'\|\|v_primary/);
 assert.match(sql,/public\.settlement_link_shared_room/);
 assert.match(sql,/public\.settlement_unlink_shared_room/);
 assert.match(sql,/select 1 from public\.settlement_accounts where account_key=v_source_key and opening_balance is not null/);
 assert.match(sql,/이미 정산된 숙소|청구 이력이 있어 자동 연결할 수 없습니다/);
 assert.match(sql,/settlement_delivery_targets t/);
 assert.match(sql,/e\.delivery_address_id=p_room_id/);
 assert.doesNotMatch(sql,/update public\.entries|update public\.settlement_ledger/i);
});

test('recurring room pricing is persisted and immutable for older confirmed charges',()=>{
 assert.match(sql,/create table if not exists public\.settlement_room_pricing/);
 assert.match(sql,/recurring_discount bigint not null default 0/);
 assert.match(sql,/public\.settlement_set_recurring_discount/);
 assert.match(sql,/select coalesce\(\(select p\.recurring_discount from public\.settlement_room_pricing/);
 assert.match(sql,/total:=total\+p_extra_amount-v_discount/);
 assert.match(sql,/extra_amount,discount_amount,extra_note/);
 assert.match(sql,/if total<=0 then raise exception/);
});

test('only owner can change groups, recurring prices and issue adjusted charges',()=>{
 for(const fn of [
 'settlement_link_shared_room','settlement_unlink_shared_room',
 'settlement_set_recurring_discount','settlement_confirm_charge_adjusted'
 ])assert.match(sql,new RegExp('grant execute on function public\\.'+fn+'\\('));
 assert.match(sql,/if not public\.is_owner\(\)/);
 assert.match(sql,/using \(\(select public\.is_owner\(\)\)\)/);
 assert.match(ui,/db\.rpc\('settlement_confirm_charge_adjusted'/);
 assert.match(ui,/db\.rpc\('settlement_link_shared_room'/);
 assert.match(ui,/숙소별 잔액 관리/);
 assert.match(ui,/선택 숙소 연결/);
 assert.match(ui,/매회 할인액 저장/);
 assert.match(ui,/이번 청구에만 적용할 추가금/);
});
