import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import handler,{roomWorkBounds} from '../api/settlement-room-work.js';
import {settlementSelectableEntries} from '../src/settlementSelectableEntries.js';

const source=readFileSync(new URL('../api/settlement-room-work.js',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const hook=readFileSync(new URL('../src/useSettlementRoomWork.js',import.meta.url),'utf8');
const work=[
 {id:'374d5a2b-18e8-4c5e-ad94-4461f8fedf80',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',
  delivery_address_id:'dispatch:S6NocjLrzbSGbiRoySoE',duvet:6,small:1,large:0,created_at:'2026-12-11T23:42:47.426Z'},
 {id:'aa5f56fa-d42a-479d-b47c-3a13b7e37cb6',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',
  delivery_address_id:'dispatch:S6NocjLrzbSGbiRoySoE',duvet:6,small:0,large:0,created_at:'2026-12-12T00:13:39.862Z'}
];
function response(){return {
 headers:{},code:200,body:null,
 setHeader(key,value){this.headers[key]=value;return this},
 status(n){this.code=n;return this},
 json(value){this.body=value;return this}
};}

test('Dec 12 delivery-day direct room query includes both Jongro 244 2F registration times',()=>{
 const [from,to]=roomWorkBounds('2026-12-12');
 assert.equal(from,'2026-10-12T15:00:00.000Z');
 assert.equal(to,'2026-12-12T15:00:00.000Z');
 assert.ok(work.every(entry=>entry.created_at>=from&&entry.created_at<to));
});

test('selected-room checkbox list sees exact 2F records even when original ledger/history work result is EMPTY',()=>{
 const shown=settlementSelectableEntries({
  entries:[],serverRoomEntries:work,suggestedEntries:[],foundEntries:[],
  billedEntries:[],completedWorkIds:[],serverCompletedIds:[]
 });
 assert.deepEqual(shown.map(x=>x.id),[work[1].id,work[0].id]);
 assert.equal(shown.reduce((sum,row)=>sum+row.duvet,0),12);
 assert.equal(shown.reduce((sum,row)=>sum+row.small,0),1);
 assert.equal(shown.every(row=>row.delivery_address_id==='dispatch:S6NocjLrzbSGbiRoySoE'),true);
});

test('unpaid checkbox list excludes completed/charged records across BOTH data paths',()=>{
 const one=settlementSelectableEntries({
  entries:work,serverRoomEntries:work,billedEntries:[],completedWorkIds:[],
  serverCompletedIds:[work[0].id]
 });
 assert.deepEqual(one.map(row=>row.id),[work[1].id]);
 const none=settlementSelectableEntries({
  entries:work,serverRoomEntries:work,billedEntries:[work[1].id],
  serverCompletedIds:[work[0].id]
 });
 assert.deepEqual(none,[]);
});

test('owner selected-room API validates date, exact room identity and Authorization',async()=>{
 const missing=response();
 await handler({method:'GET',query:{date:'2026-12-12',room_id:'dispatch:S6NocjLrzbSGbiRoySoE'},headers:{}},missing);
 assert.equal(missing.code,401);
 assert.equal(missing.headers['Cache-Control'],'private, no-store, max-age=0');
 const badRoom=response();
 await handler({method:'GET',query:{date:'2026-12-12',room_id:'dispatch:../bad'},headers:{}},badRoom);
 assert.equal(badRoom.code,400);
 const badDay=response();
 await handler({method:'GET',query:{date:'2030-01-01',room_id:'dispatch:S6NocjLrzbSGbiRoySoE'},headers:{}},badDay);
 assert.equal(badDay.code,400);
});

test('room work API is strictly owner-authorized, read-only, scoped by exact ID and completion locks',()=>{
 assert.match(source,/client\.auth\.getUser\(accessToken\)/);
 assert.match(source,/profile\?\.role!=='owner'/);
 assert.match(source,/profile\?\.approved!==true/);
 assert.match(source,/\.eq\('delivery_address_id',roomId\)/);
 assert.match(source,/\.gte\('created_at',from\)\.lt\('created_at',to\)/);
 assert.match(source,/settlement_charge_entries/);
 assert.match(source,/settlement_prior_completed_entries/);
 assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|\.upsert\(|settlement_confirm_charge/);
});

test('settlement checkbox UI renders direct-server rows independently of other account/history work fetches',()=>{
 assert.match(panel,/useSettlementRoomWork\(session\?\.access_token,selectedRoomId,day,refresh\)/);
 assert.match(panel,/settlementSelectableEntries\(\{/);
 assert.match(panel,/serverRoomEntries:selectedRoomWork\.rows/);
 assert.match(panel,/serverCompletedIds:selectedRoomWork\.completedEntryIds/);
 assert.match(panel,/availableEntries\.map\(entry=><label key=\{entry\.id\}>/);
 assert.match(panel,/숙소별 작업 직접조회:/);
 assert.match(panel,/selectedRoomWork\.error&&<p className="settlement-warning"/);
 assert.match(hook,/payload\?\.room_id!==roomId\|\|payload\?\.date!==day/);
 assert.match(hook,/setRows\(payload\.entries\)/);
 assert.doesNotMatch(hook,/db\.from\(|db\.rpc\(|\.insert\(|\.update\(/);
});
