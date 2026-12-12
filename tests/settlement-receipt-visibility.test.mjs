import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settlementCopyText,settlementCharge} from '../src/settlementMath.js';

const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const sql=readFileSync(new URL('../sql/20261212_settlement_receipt_rpc.sql',import.meta.url),'utf8');

test('preview before billing shows quantities and estimated post-charge balance',()=>{
 assert.match(panel,/const previewText=!billed&&!!selected&&estimated>0&&balanceAfter!==null/);
 assert.match(panel,/settlementCopyText\(\{\.\.\.currentCounts,extra_amount:extraAmount,discount_amount:roomDiscount,extra_note:extraReason\.trim\(\)\},balanceAfter\)/);
 assert.match(panel,/copyText=confirmedCopyText\|\|previewText/);
 assert.match(panel,/예상 잔액 안내문/);
 const q={duvet:2,small:1,large:0},balance=50000;
 assert.equal(settlementCopyText(q,balance-settlementCharge(q)),
  '이불 1세트, 수건 소 1, 잔액 34,300원');
});

test('a receipt can always be regenerated from saved charge via protected server function',()=>{
 assert.match(panel,/db\.rpc\('settlement_get_receipt'/);
 assert.match(panel,/confirmedCopyText=localReceipt\|\|/);
 assert.match(panel,/확정 안내문 다시 생성/);
 assert.match(sql,/public\.is_owner\(\)/);
 assert.match(sql,/l\.source_room_id=p_room_id and l\.delivery_date=p_day/);
 assert.match(sql,/v_opening::numeric \+ coalesce\(sum\(l\.signed_amount\),0\)/);
 assert.match(sql,/if exists\(select 1 from public\.settlement_ledger x where x\.entry_type='refund'/);
 assert.match(sql,/grant execute on function public\.settlement_get_receipt\(text,date\) to authenticated/);
});

test('only confirmed notices can be copied and charge failure reports a clear error',()=>{
 assert.match(panel,/disabled=\{!confirmedCopyText\} onClick=\{copy\}/);
 assert.match(panel,/if\(!confirmedCopyText\)/);
 assert.match(panel,/if\(chargeError\)throw chargeError/);
 assert.match(panel,/청구가 저장되지 않았습니다/);
 assert.match(panel,/청구는 저장됐습니다\. 안내문 오류/);
 assert.match(panel,/setConfirmedReceipt\(\{roomId,day:chargeDay,text\}\)/);
});
