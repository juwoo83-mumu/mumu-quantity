// Compose the OWNER'S selected-room checkbox list. The dedicated exact-room
// server response is independent from receipt/account/history fetch failures.
export function settlementSelectableEntries({
 entries=[],serverRoomEntries=[],suggestedEntries=[],foundEntries=[],
 selectedHistorical=[],selectedDirect=[],billedEntries=[],completedWorkIds=[],
 serverCompletedIds=[],limit=120
}){
 const completed=new Set([...billedEntries,...completedWorkIds,...serverCompletedIds]);
 return [...new Map([
  ...entries,...serverRoomEntries,...suggestedEntries,...foundEntries,
  ...selectedHistorical,...selectedDirect
 ].map(row=>[row.id,row])).values()]
 .filter(row=>!completed.has(row.id))
 .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))
 .slice(0,limit);
}
