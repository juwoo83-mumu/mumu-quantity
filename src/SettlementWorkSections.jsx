import React from 'react';
import {compact} from './deliveryAddresses.js';
import {uniqueLegacyRoomForEntry,isWorkWithinSettlementWindow} from './settlementCandidates.js';
import {groupedHistoricalWork} from './settlementHistorySearch.js';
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

// Reflects what the workers registered on the SELECTED KST work date, not
// the billing day. Owner-only server feed is separate from dispatch/ledger.
export function ActualTodayWorkSection({
 actualToday,actualTodayEntries,actualTodayTotals,matchingActualToday,
 actualTodayLoading,actualTodayError,actualTodayReadAt,query,
 showAllActualToday,onToggleAll,selectionContext,onSelect,disabled
}){
 return <section className="settlement-actual-today" aria-label="선택 날짜의 실제 수량등록 작업내역">
  <div className="settlement-unmatched-heading">
   <h3>{actualToday} 수량등록 작업내역 · {actualTodayTotals.workCount}건{query.trim()?' (주소 검색 결과)':''}</h3>
   {matchingActualToday.length>8&&<button type="button" onClick={onToggleAll}>{showAllActualToday?'최근 8건 보기':'전체 '+matchingActualToday.length+'건 보기'}</button>}
  </div>
  <p className="muted">{actualToday}에 직원이 등록한 작업입니다. 위에서 지정한 배송 정산일과 관계없이 조회합니다. 이 작업이 이번 배송분인지 확인한 후 선택해 주세요. 작업 등록만으로 자동 청구되지 않습니다.{actualTodayReadAt?' · 마지막 조회 '+new Date(actualTodayReadAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):''}</p>
  {actualTodayLoading&&<p role="status">{actualToday} 작업내역을 서버에서 직접 조회 중입니다…</p>}
  {actualTodayError&&<p className="settlement-error" role="alert">{actualTodayError}</p>}
  {!actualTodayLoading&&!actualTodayError&&!matchingActualToday.length&&
   <p className="muted">{query.trim()?actualToday+'에 해당 주소로 등록된 작업이 없습니다. 주소와 작업 등록일을 확인해 주세요.':actualToday+'에 등록된 작업이 없습니다.'}</p>}
  {matchingActualToday.length>0&&<div className="settlement-work-search-results">
   {(showAllActualToday?matchingActualToday:matchingActualToday.slice(0,8)).map(entry=>
    <WorkEntryRow key={entry.id} entry={entry} mode="today" day={selectionContext.day}
     room={selectionContext.rooms.find(r=>r.id===entry.delivery_address_id)}
     selectionContext={selectionContext} onSelect={onSelect} disabled={disabled}/>
   )}
  </div>}
  {actualTodayEntries.length>=10000&&<small className="muted">작업 건수가 너무 많습니다. 서버의 날짜 조회 한도를 확인해 주세요.</small>}
 </section>;
}

// The owner's historical address search shows old and still-unlinked entries,
// but never silently guesses a floor or charges a balance.
export function HistoricalWorkSearchSection({
 query,workSearchLoading,workSearchRows,workSearchError,workSearchCompletedIds=[],workSearchTruncated=false,showAllWorkSearch,
 onToggleAll,selectionContext,onSelect,disabled
}){
 if(compact(query).length<2)return null;
 return <section className="settlement-work-search settlement-work-search-prominent" aria-label="옛 작업주소 직접검색 결과">
  <div className="settlement-unmatched-heading">
   <h3>옛 작업주소 직접검색 · {workSearchLoading?'조회 중…':workSearchRows.length+'건'}</h3>
   {workSearchRows.length>8&&<button type="button" onClick={onToggleAll}>{showAllWorkSearch?'최근 8건만 보기':'전체 '+workSearchRows.length+'건 보기'}</button>}
  </div>
  <p className="muted">전체 작업 원본을 날짜 제한 없이 검색합니다. 작업 날짜와 배송일은 다를 수 있습니다. 같은 호스트라도 2층·3층 작업은 별도로 구분하며, 정산완료·오래된 작업도 조회만 가능합니다. 청구는 직접 선택 후 확정해야 합니다.</p>
  {workSearchTruncated&&<p className="settlement-warning" role="status">검색 결과가 너무 많아 최신 500건까지만 보여줍니다. 주소와 층·호실을 더 입력해 주세요.</p>}
  {workSearchRows.length>0&&<div className="settlement-history-room-groups" aria-label="원본 작업내역 호실별 분류">
   {groupedHistoricalWork(workSearchRows,selectionContext.rooms,
    selectionContext.hostMap||[],workSearchCompletedIds).map(group=>
    <div key={group.roomId} className="settlement-history-group">
     <strong>{group.roomName} · {group.count}건</strong>
     <small>{group.hostName?'호스트 '+group.hostName+' · ':''}정산완료 {group.completed}건 · 미완료 {group.pending}건</small>
    </div>)}
  </div>}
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

 </section>;
}

/**
 * Selected lodging's FULL historical raw work search. This stays visible after
 * charging (outside the charge form) and never merges another floor's quantities.
 * Read-only history rows intentionally include completed and pre-window records.
 */
export function RoomOldWorkHistorySearch({
 query,onChange,roomName,day,rows=[],allCount=0,loading,error,truncated,
 finishedWorkIds=new Set()
}){
 const[expanded,setExpanded]=React.useState(false);
 const searching=compact(query).length>=2;
 const done=rows.filter(entry=>finishedWorkIds.has(entry.id)).length;
 const inWindow=rows.filter(entry=>!finishedWorkIds.has(entry.id)
  &&isWorkWithinSettlementWindow(entry,day)).length;
 const visible=expanded?rows:rows.slice(0,8);
 return <section className="settlement-room-old-history" aria-label="선택 숙소 옛 작업주소 전체 검색">
  <h4>선택 숙소의 옛 작업주소 전체 검색 · {roomName}</h4>
  <label>옛 주소 일부 입력 (띄어쓰기·특수문자 무시)
   <input type="search" placeholder="예: 종로244 / 244-1 / 마른내로"
    value={query} onChange={event=>{onChange(event.target.value);setExpanded(false)}}/>
  </label>
  <small className="muted">등록된 모든 날짜의 원본 작업주소를 검색합니다. 완료된 작업도 확인할 수 있지만 재청구되지 않습니다. 같은 호스트의 다른 층은 제외합니다.</small>
  {searching&&<>
   {loading&&<p role="status">전체 작업 원본에서 주소를 검색하고 있습니다…</p>}
   {error&&<p className="settlement-warning" role="alert">{error}</p>}
   {!loading&&!error&&<p className="muted">전체 원본 {truncated?'최신 500건까지':allCount+'건'} 중
    이 숙소·호실 기록 <strong>{rows.length}건</strong> · 완료 {done}건 ·
    선택 배송일 기준 미완료·최근 60일 <strong>{inWindow}건</strong></p>}
   {rows.length>8&&<button type="button" className="settlement-plain"
    onClick={()=>setExpanded(value=>!value)}>{expanded?'최근 8건 보기':'이 호실 전체 '+rows.length+'건 보기'}</button>}
   {rows.length>0&&<div className="settlement-work-search-results">
    {visible.map(entry=><div key={entry.id} className="settlement-work-search-item">
     <strong>{new Date(entry.created_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} · {entry.address}</strong>
     <small>이불 {entry.duvet}개 · 수건 소 {entry.small}개 · 대 {entry.large}개</small>
     <small>{finishedWorkIds.has(entry.id)?'정산완료 · 재청구 제외':
      !isWorkWithinSettlementWindow(entry,day)?'선택 배송일 기준 60일 범위 밖 · 조회만 가능':
      '미완료 기록 · 아래 정산할 작업내역에서 날짜를 확인해 선택'}</small>
    </div>)}
   </div>}
   {!loading&&!error&&rows.length===0&&<p className="muted">원본에 일치하는 주소가 없거나 이 숙소·호실의 기록으로 특정되지 않았습니다. 띄어쓰기 없는 주소나 층·호실을 확인해 주세요.</p>}
  </>}
 </section>;
}
