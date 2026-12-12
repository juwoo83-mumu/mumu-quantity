import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {uniqueLegacyRoomForEntry,legacyWorkForRoom,isWorkWithinSettlementWindow,searchUnlinkedEntries} from '../src/settlementCandidates.js';

const rooms=[
 {id:'dispatch:S6NocjLrzbSGbiRoySoE',source:'dispatch',active:true,room_name:'종로 244-1, 2층',alias:'종로 244-1, 2층',display_address:'종로 244-1, 2층',building_address:'서울 종로구 종로 244-1'},
 {id:'dispatch:R4s95sV4XLkbufz0D2rN',source:'dispatch',active:true,room_name:'종로 244-1, 3층',alias:'종로 244-1, 3층',display_address:'종로 244-1, 3층',building_address:'서울 종로구 종로 244-1'}
];
const old2={id:'e2',address:'종로244-1 2층',delivery_address_id:null,duvet:5,small:0,large:0,created_at:'2026-12-08T07:12:15.824Z'};
const old3={id:'e3',address:'종로244-1, 3층',delivery_address_id:null,duvet:8,small:0,large:0,created_at:'2026-12-10T23:57:40.843Z'};
const linked={id:'today',address:'서울 종로구 종로 244-1 · 종로 244-1, 2층',delivery_address_id:rooms[0].id,duvet:6,small:1,large:0,created_at:'2026-12-11T23:42:47.426Z'};
const unknown={id:'ambiguous',address:'서울 종로구 종로 244-1',delivery_address_id:null,duvet:4,small:0,large:0,created_at:'2026-12-11T23:50:00Z'};

test('종로 244 global raw address search finds both old floors and actual today work',()=>{
 const records=[old2,old3,linked,unknown];
 assert.equal(records.filter(x=>x.address.replace(/[^가-힣a-zA-Z0-9]/g,'').includes('종로244')).length,4);
 assert.deepEqual(searchUnlinkedEntries(records,'종로 244').map(x=>x.id),['e2','e3','ambiguous']);
 assert.equal(uniqueLegacyRoomForEntry(old2,rooms)?.id,rooms[0].id);
 assert.equal(uniqueLegacyRoomForEntry(old3,rooms)?.id,rooms[1].id);
 assert.equal(uniqueLegacyRoomForEntry(unknown,rooms),null);
});

test('inside one selected lodging direct old-address search never mixes the other floor',()=>{
 const rows=searchUnlinkedEntries([old2,old3,unknown],'종로 244');
 assert.deepEqual(legacyWorkForRoom(rows,rooms[0],rooms).map(x=>x.id),['e2']);
 assert.deepEqual(legacyWorkForRoom(rows,rooms[1],rooms).map(x=>x.id),['e3']);
 assert.deepEqual(legacyWorkForRoom(rows,null,rooms),[]);
});

test('duplicate aliases across different host properties block automatic old-record selection',()=>{
 const duplicate={...rooms[0],id:'dispatch:other-2f',building_address:'서울 강남구 다른 길 9'};
 assert.equal(uniqueLegacyRoomForEntry(old2,[...rooms,duplicate]),null);
 assert.deepEqual(legacyWorkForRoom([old2],rooms[0],[...rooms,duplicate]),[]);
});

test('a delivery day can choose previous recorded work, but not future or older than 60 days',()=>{
 assert.equal(isWorkWithinSettlementWindow(old2,'2026-12-12'),true);
 assert.equal(isWorkWithinSettlementWindow(old3,'2026-12-12'),true);
 assert.equal(isWorkWithinSettlementWindow(linked,'2026-12-12'),true);
 assert.equal(isWorkWithinSettlementWindow({...old2,created_at:'2026-12-13T00:00:00Z'},'2026-12-12'),false);
 assert.equal(isWorkWithinSettlementWindow({...old2,created_at:'2026-09-01T00:00:00Z'},'2026-12-12'),false);
 assert.equal(isWorkWithinSettlementWindow({...old2,created_at:'nonsense'},'2026-12-12'),false);
});

const panel=readFileSync(new URL('../src/SettlementPanel.jsx',import.meta.url),'utf8');
const sections=readFileSync(new URL('../src/SettlementWorkSections.jsx',import.meta.url),'utf8');
const hooks=readFileSync(new URL('../src/useSettlementWorkFeeds.js',import.meta.url),'utf8');
const statusSource=readFileSync(new URL('../src/settlementWorkSelection.js',import.meta.url),'utf8');

test('owner search is above the settlement queue, and can select matching records',()=>{
 const search=panel.indexOf('className="settlement-primary-search"');
 const results=panel.indexOf('<HistoricalWorkSearchSection');
 const pending=panel.indexOf('aria-label="선택 배송일에 정산할 미정산 작업 후보"');
 assert.ok(search>=0&&results>search&&pending>results);
 assert.match(sections,/aria-label="옛 작업주소 직접검색 결과"/);
 assert.match(hooks,/\/api\/settlement-work-history\?q=/);
 assert.match(panel,/onSelect=\{selectFromAddressSearch\}/);
 assert.match(sections,/전체 '\+workSearchRows\.length\+'건 보기/);
 assert.match(sections,/최근 8건만 보기/);
 assert.match(panel,/id="settlement-entry-selection"/);
});

test('one shared guard validates room and delivery day; handler never bills directly',()=>{
 assert.match(statusSource,/targetRoomIds\.has\(room\.id\)/);
 assert.match(statusSource,/isWorkWithinSettlementWindow\(entry,day\)/);
 assert.match(statusSource,/completedWorkIdSet\.has\(entry\.id\)/);
 assert.match(statusSource,/uniqueLegacyRoomForEntry\(entry,rooms\)\?\.id!==room\.id/);
 assert.match(panel,/pendingWorkPickRef\.current=\{roomId:room\.id,roomName:room\.room_name,entry\}/);
 assert.match(panel,/setChosenEntryIds\(\[selection\.entry\.id\]\)/);
 assert.match(panel,/setChosenEntryIds\(old=>old\.includes\(entry\.id\)\?old:\[\.\.\.old,entry\.id\]\)/);
 assert.match(panel,/청구는 아직 진행하지 않았습니다/);
 assert.match(panel,/setDirectPickedWorks\(previous=>same/);
 const start=panel.indexOf('function selectFromAddressSearch(');
 const end=panel.indexOf('async function relinkDailyWork(',start);
 assert.ok(start>=0&&end>start);
 const fn=panel.slice(start,end);
 assert.match(fn,/workSelectionStatus\(entry,room,workSelectionContext\)/);
 assert.doesNotMatch(fn,/db\.rpc\(|settlement_confirm_charge|settlement_ledger|settlement_adjust/);
});

test('room-local old-address search now reads FULL history and stays visible after billing',()=>{
 assert.match(panel,/useSettlementWorkSearch\(db,session\?\.access_token,refresh,legacyQuery\)/);
 assert.match(panel,/legacyRoomHistory=useMemo\(\(\)=>legacyWorkForRoom\(legacySearchRows,selected,rooms\)/);
 assert.match(panel,/isWorkWithinSettlementWindow\(row,day\)/);
 assert.match(panel,/!completedWorkIdSet\.has\(row\.id\)/);
 assert.match(panel,/<RoomOldWorkHistorySearch key=\{selected\.id\}/);
 assert.match(sections,/선택 숙소의 옛 작업주소 전체 검색/);
 const oldHistory=panel.indexOf('<RoomOldWorkHistorySearch');
 const billed=panel.indexOf('{billed?<div>',oldHistory);
 assert.ok(oldHistory>0&&billed>oldHistory);
 assert.match(panel,/selectedHistorical=legacyWorkForRoom\(/);
});
