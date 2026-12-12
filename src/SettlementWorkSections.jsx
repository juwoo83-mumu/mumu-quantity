import React from 'react';
import {compact} from './deliveryAddresses.js';
import {uniqueLegacyRoomForEntry} from './settlementCandidates.js';
import {workSelectionStatus} from './settlementWorkSelection.js';

// A shared, read-only work row. Clicking selects a record for review, never bills.
function WorkEntryRow({entry,room,mode,day,selectionContext,onSelect,disabled}){
 const status=workSelectionStatus(entry,room,selectionContext);
 const kst={timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'};
 const when=mode==='today'
  ?new Date(entry.created_at).toLocaleTimeString('ko-KR',kst)
  :new Date(entry.created_at).toLocaleString('ko-KR',{
    ...kst,year:'numeric',month:'2-digit',day:'2-digit'
   });
 return <div className="settlement-work-search-item">
  <strong>{when} · {mode==='today'?(room?.room_name||entry.address):entry.address}</strong>
  {mode==='today'?<>
   <small>등록 수량: 이불커버 {entry.duvet}개 · 수건 소 {entry.small}개 · 수건 대 {entry.large}개</small>
   <small>{entry.address}</small>
  </>:<small>이불 {entry.duvet} · 수건 소 {entry.small} · 대 {entry.large} · {room?'확인 숙소: '+room.room_name:'호실·숙소 ID 확인 필요'}</small>}
  {status.allowed
   ?<button type="button" disabled={disabled} onClick={()=>onSelect(entry,room)}>
     {mode==='today'?'이 작업을 '+day+' 배송 정산에 선택':room.room_name+'에 작업 선택'}
    </button>
   :<small>{status.reason}</small>}
 </div>;
}

// Reflects what the workers registered on the ACTUAL KST day, not the owner's
// selected billing day. Its data feed is independent of all ledger/history loads.
export function ActualTodayWorkSection({
 actualToday,actualTodayEntries,actualTodayTotals,matchingActualToday,
 actualTodayLoading,actualTodayError,actualTodayReadAt,query,
 showAllActualToday,onToggleAll,selectionContext,onSelect,disabled
}){
 return <section className="settlement-actual-today" aria-label="오늘 실제 수량등록 작업내역">
  <div className="settlement-unmatched-heading">
   <h3>오늘 수량등록 작업내역 · {actualTodayTotals.workCount}건{query.trim()?' (주소 검색 결과)':''}</h3>
   {matchingActualToday.length>8&&<button type="button" onClick={onToggleAll}>{showAllActualToday?'최근 8건 보기':'전체 '+matchingActualToday.length+'건 보기'}</button>}
  </div>
  <p className="muted">{actualToday}에 직원이 입력한 실제 작업기록입니다. 위의 정산일과 별개로 조회합니다. 등록일이 오늘이라고 오늘 배송에 자동 청구되지는 않습니다.{actualTodayReadAt?' · 마지막 조회 '+new Date(actualTodayReadAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):''}</p>
  {actualTodayLoading&&<p role="status">오늘 작업내역을 직접 조회하고 있습니다…</p>}
  {actualTodayError&&<p className="settlement-error" role="alert">{actualTodayError}</p>}
  {!actualTodayLoading&&!actualTodayError&&!matchingActualToday.length&&
   <p className="muted">{query.trim()?'검색한 주소의 오늘 등록 작업이 없습니다. 아래 전체 작업주소 검색도 확인해 주세요.':'오늘 등록된 작업이 없습니다.'}</p>}
  {matchingActualToday.length>0&&<div className="settlement-work-search-results">
   {(showAllActualToday?matchingActualToday:matchingActualToday.slice(0,8)).map(entry=>
    <WorkEntryRow key={entry.id} entry={entry} mode="today" day={selectionContext.day}
     room={selectionContext.rooms.find(r=>r.id===entry.delivery_address_id)}
     selectionContext={selectionContext} onSelect={onSelect} disabled={disabled}/>
   )}
  </div>}
  {actualTodayEntries.length>=1000&&<small className="muted">오늘 작업이 1,000건을 초과했습니다. 정확한 주소로 다시 검색해 주세요.</small>}
 </section>;
}

// The owner's historical address search shows old and still-unlinked entries,
// but never silently guesses a floor or charges a balance.
export function HistoricalWorkSearchSection({
 query,workSearchLoading,workSearchRows,workSearchError,showAllWorkSearch,
 onToggleAll,selectionContext,onSelect,disabled
}){
 if(compact(query).length<2)return null;
 return <section className="settlement-work-search settlement-work-search-prominent" aria-label="옛 작업주소 직접검색 결과">
  <div className="settlement-unmatched-heading">
   <h3>옛 작업주소 직접검색 · {workSearchLoading?'조회 중…':workSearchRows.length+'건'}</h3>
   {workSearchRows.length>8&&<button type="button" onClick={onToggleAll}>{showAllWorkSearch?'최근 8건만 보기':'전체 '+workSearchRows.length+'건 보기'}</button>}
  </div>
  <p className="muted">작업 날짜와 배송일은 다를 수 있습니다. 숙소·호실이 확인된 미정산 기록만 선택할 수 있습니다. 선택만으로 청구되지 않습니다.</p>
  {workSearchError&&<p className="settlement-error" role="alert">작업내역 검색 오류: {workSearchError}</p>}
  {!workSearchLoading&&!workSearchError&&!workSearchRows.length&&<p className="muted">주소에 일치하는 작업이 없습니다. 검색어를 바꿔 주세요.</p>}
  {!!workSearchRows.length&&<div className="settlement-work-search-results">
   {(showAllWorkSearch?workSearchRows:workSearchRows.slice(0,8)).map(entry=>
    <WorkEntryRow key={entry.id} entry={entry} mode="historical" day={selectionContext.day}
     room={entry.delivery_address_id
      ?selectionContext.rooms.find(r=>r.id===entry.delivery_address_id)
      :uniqueLegacyRoomForEntry(entry,selectionContext.rooms)}
     selectionContext={selectionContext} onSelect={onSelect} disabled={disabled}/>
   )}
  </div>}
  {workSearchRows.length>=200&&<small className="muted">최신 200건만 표시합니다. 층·호실까지 입력해 좁혀 주세요.</small>}
 </section>;
}
