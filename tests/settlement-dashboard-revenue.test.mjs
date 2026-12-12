import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../sql/20261212_owner_dashboard_revenue.sql',import.meta.url),'utf8');
const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
const widget=readFileSync(new URL('../src/SettlementRevenueStats.jsx',import.meta.url),'utf8');

test('owner-only sales stats use confirmed Airbnb ledger entries rather than estimated quantities',()=>{
 assert.match(sql,/public\.is_owner\(\)/);
 assert.match(sql,/entry_type in \('charge','refund'\)/);
 assert.match(sql,/revenue_category='airbnb'/);
 assert.match(sql,/sum\(-l\.signed_amount\)/);
 assert.match(sql,/public\.settlement_ledger/);
 assert.doesNotMatch(sql,/public\.entries|public\.settlement_prior_completed_entries|entry_type='topup'|entry_type='correction'/);
 assert.match(sql,/revoke execute on function public\.settlement_dashboard_revenue\(\) from public,anon/);
 assert.match(sql,/grant execute on function public\.settlement_dashboard_revenue\(\) to authenticated/);
});

test('dashboard aggregates today, current month, prior month, lifetime, monthly 12 and refunds',()=>{
 for(const key of ['today_net','month_net','previous_month_net','total_net','charge_count','refund_count','monthly'])
  assert.ok(sql.includes("'"+key+"'"),key);
 assert.match(sql,/date_trunc\('month',v_today::timestamp\)::date/);
 assert.match(sql,/interval '11 months'/);
 assert.match(sql,/count\(l\.id\) filter\(where l\.entry_type='refund'\)/);
});

test('sales widget stays owner-only and refreshes after switching tabs',()=>{
 assert.match(main,/import SettlementRevenueStats from '\.\/SettlementRevenueStats\.jsx'/);
 assert.match(main,/\{owner&&tab==='dashboard'&&<SettlementRevenueStats db=\{db\}\/>\}/);
 assert.match(widget,/db\.rpc\('settlement_dashboard_revenue'\)/);
 assert.match(widget,/window\.setInterval\(load,60000\)/);
 assert.match(widget,/window\.addEventListener\('focus',load\)/);
 assert.match(widget,/충전금·초기 잔액·잔액 조정과 SK·개인고객 매출은 포함하지 않습니다/);
 assert.match(widget,/누적 실매출/);
 assert.match(widget,/최근 12개월/);
 assert.match(widget,/role="alert"/);
});
