// Seoul business dates, independent of the viewer's device time zone.
export const todayKST=()=>new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'
}).format(new Date());
export const isoDaysBefore=(day,n)=>{
 const d=new Date(day+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()-n);
 return d.toISOString().slice(0,10);
};
export const isoDaysAfter=(day,n)=>{
 const d=new Date(day+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+n);
 return d.toISOString().slice(0,10);
};
