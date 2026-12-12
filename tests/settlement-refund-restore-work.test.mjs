import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../sql/20261212_refund_reopen_completed_work.sql',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');

test('refund preserves financial ledger and restores selected AND older auto-completed work atomically',()=>{
 assert.match(sql,/create or replace function public\.settlement_refund_charge\(p_charge_id uuid,p_note text\)/);
 assert.match(sql,/insert into public\.settlement_ledger\(account_key,entry_type,signed_amount,delivery_date,source_room_id,/);
 assert.match(sql,/perform public\.settlement_restore_refunded_work\(p_charge_id\)/);
 assert.match(sql,/insert into public\.settlement_refund_restored_work/);
 assert.match(sql,/from public\.settlement_charge_entries c where c\.charge_id=p_charge_id/);
 assert.match(sql,/from public\.settlement_prior_completed_entries c where c\.charge_id=p_charge_id/);
 assert.match(sql,/delete from public\.settlement_charge_entries c where c\.charge_id=p_charge_id/);
 assert.match(sql,/delete from public\.settlement_prior_completed_entries c where c\.charge_id=p_charge_id/);
 assert.doesNotMatch(sql,/delete from public\.settlement_ledger|delete from public\.entries|update public\.entries/);
});

test('refund work restoration is safe for historical refunds and idempotent',()=>{
 assert.match(sql,/create or replace function public\.settlement_restore_refunded_work\(p_charge_id uuid\)/);
 assert.match(sql,/where l\.entry_type='refund' and l\.reversal_of=p_charge_id/);
 assert.match(sql,/on conflict\(original_charge_id,entry_id,completion_kind\) do nothing/);
 assert.match(sql,/where c\.charge_id=p_charge_id/);
 assert.match(sql,/returns jsonb/);
 assert.match(sql,/selected_restored/);
 assert.match(sql,/prior_restored/);
});

test('restoration audit is owner-only and retains original charge provenance',()=>{
 assert.match(sql,/create table if not exists public\.settlement_refund_restored_work/);
 assert.match(sql,/original_charge_id uuid not null references public\.settlement_ledger\(id\)/);
 assert.match(sql,/refund_id uuid not null references public\.settlement_ledger\(id\)/);
 assert.match(sql,/completion_kind text not null check/);
 assert.match(sql,/alter table public\.settlement_refund_restored_work enable row level security/);
 assert.match(sql,/using \(\(select public\.is_owner\(\)\)\)/);
 assert.match(sql,/if not public\.is_owner\(\)/);
 assert.match(sql,/revoke execute on function public\.settlement_restore_refunded_work\(uuid\) from public,anon/);
});

test('owner UI shows refunded work as restored, not completed, and continues excluding only active links',()=>{
 assert.match(panel,/db\.from\('settlement_refund_restored_work'\)/);
 assert.match(panel,/setRefundedWorkEntries/);
 assert.match(panel,/미정산으로 복구된 작업내역/);
 assert.match(panel,/이전 자동완료 취소 · 미정산 복구/);
 assert.match(panel,/청구 포함 작업 취소 · 미정산 복구/);
 assert.match(panel,/!refunded&&<h4>정산완료 작업내역/);
 assert.match(panel,/setBilledEntries\(\[\.\.\.links\.map/);
 assert.match(panel,/잔액 및 작업 복구/);
});
