import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import handler from '../api/settlement-work-history.js';
import {historyNeedle,historyRowMatches,roomForHistoricalEntry,groupedHistoricalWork} from '../src/settlementHistorySearch.js';
import {legacyWorkForRoom,isWorkWithinSettlementWindow} from '../src/settlementCandidates.js';

const rooms=[
 {id:'dispatch:S6NocjLrzbSGbiRoySoE',room_name:'종로 244-1, 2층',source:'dispatch',active:true,
  alias:'종로 244-1, 2층',display_address:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:R4s95sV4XLkbufz0D2rN',room_name:'종로 244-1, 3층',source:'dispatch',active:true,
  alias:'종로 244-1, 3층',display_address:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'}
];
const hostMap=rooms.map(room=>({room_id:room.id,host_id:'shared-host',host_name:'정다운'}));
const make=(index,floor)=>({
 id:'old-'+index,address:index%3===0?'종로244~1 '+floor+'층':index%3===1?'종로 244-1 '+floor+'층':'종로244-1,'+floor+'층',
 created_at:'2026-10-01T02:52:15Z',delivery_address_id:null,duvet:3,small:0,large:0
});
const old2=Array.from({length:36},(_,i)=>make(i+1,2));
const old3=Array.from({length:42},(_,i)=>make(i+40,3));
const linked=[
 {id:'link2a',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',
  created_at:'2026-12-11T23:42:47.426Z',delivery_address_id:rooms[0].id,duvet:6,small:1,large:0},
 {id:'link2b',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',
  created_at:'2026-12-12T00:13:39.862Z',delivery_address_id:rooms[0].id,duvet:6,small:0,large:0}
];
const all=[...old2,...old3,...linked];
const completed=[...old2.map(e=>e.id),...linked.map(e=>e.id)];
const route=readFileSync(new URL('../api/settlement-work-history.js',import.meta.url),'utf8');
const hook=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const views=readFileSync(new URL('../src/SettlementWorkSections.jsx',import.meta.url),'utf8');
const reply=()=>({code:200,headers:{},jsonData:null,
 setHeader(k,v){this.headers[k]=v;return this},
 status(n){this.code=n;return this},
 json(v){this.jsonData=v;return this}
});

test('all 80 historic Jongro244 samples match across whitespace and punctuation, all dates',()=>{
 assert.equal(historyNeedle('종로 244'),'종로244');
 assert.equal(historyNeedle('종로244'),'종로244');
 assert.equal(historyNeedle('종로244-1'),'종로2441');
 assert.equal(all.length,80);
 assert.equal(all.filter(entry=>historyRowMatches(entry,historyNeedle('종로 244'))).length,80);
 assert.equal(all.filter(entry=>historyRowMatches(entry,historyNeedle('244'))).length,80);
 assert.equal(historyRowMatches({address:'마른내로5길'},'종로244'),false);
});

test('same host 2F and 3F are two different room groups, never merged into one invoice',()=>{
 const groups=groupedHistoricalWork(all,rooms,hostMap,completed);
 assert.equal(groups.length,2);
 assert.deepEqual(groups.map(g=>[g.roomName,g.count,g.completed,g.pending]).sort(),[
  ['종로 244-1, 2층',38,38,0],['종로 244-1, 3층',42,0,42]
 ].sort());
 assert.equal(groups[0].hostId,groups[1].hostId);
 assert.equal(groups[0].hostName,'정다운');
 assert.equal(groups[1].hostName,'정다운');
});

test('room-level old raw search excludes 3F from 2F even for query 244',()=>{
 assert.equal(legacyWorkForRoom(all,rooms[0],rooms).length,36);
 assert.equal(legacyWorkForRoom(all,rooms[1],rooms).length,42);
 assert.equal(roomForHistoricalEntry(old3[0],rooms).id,rooms[1].id);
 assert.equal(roomForHistoricalEntry(linked[0],rooms).id,rooms[0].id);
});

test('old records outside current 60-day delivery window remain searchable but unselectable',()=>{
 const old=old3[0];
 assert.equal(historyRowMatches(old,'종로244'),true);
 assert.equal(isWorkWithinSettlementWindow(old,'2026-12-12'),false);
 assert.equal(isWorkWithinSettlementWindow(linked[0],'2026-12-12'),true);
});

test('full history endpoint validates query and refuses anonymous access',async()=>{
 let res=reply();await handler({method:'GET',query:{q:'종로244'},headers:{}},res);
 assert.equal(res.code,401);
 assert.equal(res.headers['Cache-Control'],'private, no-store, max-age=0');
 res=reply();await handler({method:'GET',query:{q:'2'},headers:{}},res);
 assert.equal(res.code,400);
 res=reply();await handler({method:'POST',query:{q:'종로244'},headers:{}},res);
 assert.equal(res.code,405);
});

test('owner history server reads raw entries across ALL dates without writes',()=>{
 assert.match(route,/authDb\.auth\.getUser\(token\)/);
 assert.match(route,/profile\.role!=='owner'/);
 assert.match(route,/!profile\?\.approved/);
 assert.match(route,/admin\.from\('entries'\)/);
 assert.match(route,/\.ilike\('address','%'\+term\[0\]\+'%'\)/);
 assert.match(route,/historyRowMatches\(entry,term\)/);
 assert.match(route,/settlement_charge_entries/);
 assert.match(route,/settlement_prior_completed_entries/);
 assert.doesNotMatch(route,/isoDaysBefore|date\='|gte\('created_at'|delivery_date|\.insert\(|\.update\(|\.delete\(|\.upsert\(/);
});

test('global and room old-search use one history hook; billed room still displays history',()=>{
 assert.match(hook,/export function useSettlementWorkSearch/);
 assert.match(hook,/\/api\/settlement-work-history\?q=/);
 assert.match(hook,/setWorkSearchCompletedIds\(payload\.completedEntryIds\)/);
 assert.match(panel,/useSettlementWorkSearch\(db,session\?\.access_token,refresh,query\)/);
 assert.match(panel,/useSettlementWorkSearch\(db,session\?\.access_token,refresh,legacyQuery\)/);
 assert.match(panel,/legacyRoomHistory=useMemo\(\(\)=>legacyWorkForRoom\(legacySearchRows,selected,rooms\)/);
 assert.match(panel,/sameHostOtherRooms/);
 assert.match(views,/groupedHistoricalWork\(/);
 assert.match(views,/선택 숙소의 옛 작업주소 전체 검색/);
 assert.match(views,/정산완료 · 재청구 제외/);
 const historyIndex=panel.indexOf('<RoomOldWorkHistorySearch');
 const invoiceIndex=panel.indexOf('{billed?<div>',historyIndex);
 assert.ok(historyIndex>0&&invoiceIndex>historyIndex);
});

test('completed past entries are excluded from direct charge candidates, still visible in history',()=>{
 assert.match(panel,/\.filter\(row=>isWorkWithinSettlementWindow\(row,day\)/);
 assert.match(panel,/&&\!completedWorkIdSet\.has\(row\.id\)/);
 assert.match(views,/finishedWorkIds\.has\(entry\.id\)/);
 assert.match(views,/isWorkWithinSettlementWindow\(entry,day\)/);
});
