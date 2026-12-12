import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validDate} from '../api/settlement-targets.js';

test('owner settlement daily list only supports today and 30-day saved history',()=>{
 assert.equal(validDate('2026-12-12','2026-12-12'),true);
 assert.equal(validDate('2026-11-12','2026-12-12'),true);
 assert.equal(validDate('2026-11-11','2026-12-12'),false);
 assert.equal(validDate('2026-12-13','2026-12-12'),false);
 assert.equal(validDate('2026-02-30','2026-12-12'),false);
 assert.equal(validDate('not-a-date','2026-12-12'),false);
});
test('owner settlement target list comes from daily dispatch feed, not quantity entries',()=>{
 const src=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
 const api=readFileSync(new URL('../api/settlement-targets.js',import.meta.url),'utf8');
 assert.match(src,/fetch\('\/api\/settlement-targets\?date='/);
 const search=readFileSync(new URL('../src/settlementRoomSearch.js',import.meta.url),'utf8');
 assert.match(search,/target\.has\(r\.id\)/); // blank search still lists only dispatch targets
 assert.match(search,/r\.source==='dispatch'/);
 assert.match(src,/targetRoomIds\.has\(selected\.id\)/);
 assert.match(src,/setTargetError\(/);
 assert.match(api,/\/api\/integrations\/settlement-list/);
 assert.match(api,/profile\.role!=='owner'/);
 assert.match(api,/sync_settlement_delivery_targets/);
});
test('server-side charge requires a snapshot of actual scheduled delivery targets',()=>{
 const sql=readFileSync(new URL('../sql/20261212_settlement_daily_delivery_targets.sql',import.meta.url),'utf8');
 assert.match(sql,/create table if not exists public\.settlement_delivery_targets/);
 assert.match(sql,/public\.settlement_confirm_charge/);
 assert.match(sql,/not exists \(select 1 from public\.settlement_delivery_targets t/);
 assert.match(sql,/settlement_delivery_targets t[\s\S]*t\.room_id=p_room_id/);
 assert.match(sql,/settlement_one_charge_per_room_day|해당 숙소의 정산일 청구가 이미 확정되었습니다/);
});
