import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import handler,{workDateBounds} from '../api/settlement-work-by-day.js';
import {todayKST} from '../src/settlementDates.js';

const route=readFileSync(new URL('../api/settlement-work-by-day.js',import.meta.url),'utf8');
const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');

function fakeResponse(){
 return {
  code:200,body:null,headers:{},
  setHeader(k,v){this.headers[k]=v;return this},
  status(code){this.code=code;return this},
  json(body){this.body=body;return this}
 };
}

test('12th KST work-day bounds include both Jongro 244 registered entries',()=>{
 const [from,to]=workDateBounds('2026-12-12');
 assert.equal(from,'2026-12-11T15:00:00.000Z');
 assert.equal(to,'2026-12-12T15:00:00.000Z');
 for(const stamp of ['2026-12-11T23:42:47.426Z','2026-12-12T00:13:39.862Z']){
  assert.ok(stamp>=from&&stamp<to);
 }
 assert.ok('2026-12-11T14:59:00Z'<from);
});

test('owner work date endpoint rejects unauthenticated, invalid-date and non-GET',async()=>{
 const invalid=fakeResponse();
 await handler({method:'GET',query:{date:'2060-01-01'},headers:{}},invalid);
 assert.equal(invalid.code,400);
 const noAuth=fakeResponse();
 await handler({method:'GET',query:{date:todayKST()},headers:{}},noAuth);
 assert.equal(noAuth.code,401);
 const badMethod=fakeResponse();
 await handler({method:'POST',query:{date:todayKST()},headers:{}},badMethod);
 assert.equal(badMethod.code,405);
 assert.equal(noAuth.headers['Cache-Control'],'private, no-store, max-age=0');
});

test('API verifies fresh owner login before privileged Supabase reads; never writes',()=>{
 assert.match(route,/authenticated\.auth\.getUser\(token\)/);
 assert.match(route,/profile\.role!=='owner'/);
 assert.match(route,/!profile\?\.approved/);
 assert.match(route,/admin\.from\('entries'\)/);
 assert.match(route,/\.gte\('created_at',from\)\.lt\('created_at',to\)/);
 assert.match(route,/\.order\('created_at',\{ascending:false\}\)/);
 assert.match(route,/\.range\(offset,offset\+999\)/);
 assert.match(route,/const \[from,to\]=workDateBounds\(day\)/);
 assert.doesNotMatch(route,/\.insert\(|\.update\(|\.delete\(|\.upsert\(|sync_settlement_delivery_targets/);
});

test('work date lookup separates selected registration date from delivery billing day',()=>{
 assert.match(panel,/const\[workDate,setWorkDate\]=useState\(initialWorkDate\)/);
 assert.match(panel,/const\[day,setDay\]=useState\(todayKST\)/);
 assert.match(panel,/작업 등록일 조회/);
 assert.match(panel,/배송 정산일/);
 assert.match(panel,/value=\{workDate\}/);
 assert.match(panel,/value=\{day\}/);
 assert.match(hooks,/\/api\/settlement-work-by-day\?date=/);
 assert.match(hooks,/encodeURIComponent\(workDate\)/);
 assert.match(hooks,/payload\?\.date!==workDate/);
 assert.match(hooks,/setActualTodayEntries\(payload\.entries\)/);
});

test('direct bookmarked link opens owner settlement on the exact work date and address',()=>{
 assert.match(main,/get\('tab'\)==='settlement'/);
 assert.match(main,/tab===\'settlement\'&&owner&&<SettlementPanel/);
 assert.match(panel,/new URLSearchParams\(window\.location\.search\)\.get\('workDate'\)/);
 assert.match(panel,/new URLSearchParams\(window\.location\.search\)\.get\('workQuery'\)/);
 assert.match(panel,/candidate>=isoDaysBefore\(now,30\)/);
 assert.match(panel,/candidate<=now/);
 assert.match(main,/profile\.role!=='owner'&&tab==='settlement'/);
});
