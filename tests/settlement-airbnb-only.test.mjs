import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const migration=readFileSync(new URL('../sql/20261212_airbnb_only_settlement.sql',import.meta.url),'utf8');

test('settlement screen is Airbnb-only and never asks for a revenue category',()=>{
 assert.match(panel,/에어비앤비 숙소 정산 전용/);
 assert.match(panel,/SK 호텔·개인고객 매출은 여기서 정산하지 않습니다/);
 assert.match(panel,/에어비앤비 실매출/);
 assert.doesNotMatch(panel,/Object\.entries\(categories\)|setCategory\(|매출 분류/);
 assert.doesNotMatch(panel,/current\?\.revenue_category/);
 assert.match(panel,/targetRoomIds\.has\(selected\.id\)/);
});

test('database automatically classifies dispatch room charges and protects SK/private',()=>{
 assert.match(migration,/source='dispatch'/);
 assert.match(migration,/create or replace function public\.settlement_account_for_room/);
 assert.match(migration,/create or replace function public\.settlement_initialize/);
 assert.match(migration,/create or replace function public\.settlement_confirm_charge/);
 assert.match(migration,/update public\.settlement_accounts set revenue_category='airbnb'/);
 assert.match(migration,/'airbnb',auth\.uid\(\)/);
 assert.doesNotMatch(migration,/if cat='unclassified'/);
 assert.match(migration,/revoke execute on function public\.settlement_set_category/);
});

test('all original settlement safety and accounting policies remain',()=>{
 assert.match(migration,/if not public\.is_owner\(\)/);
 assert.match(migration,/settlement_delivery_targets t/);
 assert.match(migration,/time '13:00'/);
 assert.match(migration,/해당 숙소의 정산일 청구가 이미 확정되었습니다/);
 assert.match(migration,/settlement_charge_entries where entry_id=any\(p_entry_ids\)/);
 assert.match(migration,/insert into public\.settlement_charge_entries\(entry_id,charge_id\)/);
 assert.match(migration,/signed_amount,delivery_date,source_room_id/);
 assert.doesNotMatch(migration,/truncate|delete from public\.settlement_ledger|update public\.entries/i);
});
