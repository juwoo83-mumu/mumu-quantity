import {compact} from './deliveryAddresses.js';

// Today means the employee's KST work registration date, never the chosen
// dispatch date. We intentionally do not infer or change invoice eligibility.
export function filterActuallyRegisteredToday(entries,rooms,query){
 const term=compact(query);
 if(term.length<2)return entries;
 const names=new Map(rooms.map(r=>[r.id,r]));
 return entries.filter(entry=>{
  const linked=names.get(entry.delivery_address_id);
  return [entry.address,linked?.room_name,linked?.alias,linked?.building_address]
   .some(value=>compact(value).includes(term));
 });
}

export function actualTodayWorkTotals(entries){
 return entries.reduce((sum,row)=>({
  workCount:sum.workCount+1,
  duvet:sum.duvet+(Number(row.duvet)||0),
  small:sum.small+(Number(row.small)||0),
  large:sum.large+(Number(row.large)||0)
 }),{workCount:0,duvet:0,small:0,large:0});
}
