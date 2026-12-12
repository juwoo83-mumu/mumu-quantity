import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

test('settlement screen does not require dispatch or delivery completion',()=>{
 const view=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 assert.ok(view.includes("db.from('entries')"),'work quantities must be loaded');
 assert.ok(view.includes("dailyEntries"),'work entries should drive pending list');
 assert.ok(view.includes("settlement_confirm_charge"),'owner confirmation must post charge');
 for(const key of ['planExists','isCompleted','completedIds','/api/settlement-day']){
  assert.ok(!view.includes(key),'settlement must be independent of '+key);
 }
});
test('charge function has no dispatch-completion DB precondition',()=>{
 const schema=readFileSync(new URL('../sql/20261212_settlement_ledger.sql',import.meta.url),'utf8');
 const start=schema.indexOf('create or replace function public.settlement_confirm_charge(');
 const end=schema.indexOf('create or replace function public.settlement_refund_charge(',start);
 assert.ok(start>=0 && end>start,'expected charge function');
 const charge=schema.slice(start,end);
 assert.ok(charge.includes('public.settlement_ledger'), 'charge must post to ledger');
 assert.ok(charge.includes("source_count"),'quantity registration proof and manual entry must remain supported');
 assert.ok(charge.includes("청구 수량이 0개"),'zero-value charges must be rejected');
 for(const key of ['settlement_completed_rooms','settlement_sync_completed','배송완료가 확인되지']){
  assert.ok(!charge.includes(key),'charge must not depend on '+key);
 }
 assert.ok(!schema.includes('create table if not exists public.settlement_completed_rooms'),'new installs do not need dispatch snapshots');
});
test('unused dispatch completion API is not included in settlement release',()=>{
 assert.equal(existsSync(new URL('../api/settlement-day.js',import.meta.url)),false);
});
