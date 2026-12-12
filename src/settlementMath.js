export const coverPrice=n=>n===0?0:n===1?12000:15000+Math.floor((n-2)/2)*7000+(n-2)%2*3000;
export const settlementCharge=q=>{
 const duvet=Number(q.duvet)||0,small=Number(q.small)||0,large=Number(q.large)||0;
 if([duvet,small,large].some(n=>!Number.isInteger(n)||n<0))throw Error('invalid quantities');
 return coverPrice(duvet)+small*700+large*900+(duvet===0&&small+large>0?4000:0);
};
export const krw=n=>Number(n||0).toLocaleString('ko-KR')+'원';
export const settlementCopyText=(q,balance)=>{
 const parts=[
  q.duvet>0?'이불 '+(q.duvet/2)+'세트':null,
  q.small>0?'수건 소 '+q.small:null,
  q.large>0?(q.small>0?'대 ':'수건 대 ')+q.large:null
 ].filter(Boolean);
 const extra=Number(q.extra_amount)||0;
 const discount=Number(q.discount_amount)||0;
 if(extra>0)parts.push('추가금 '+krw(extra)+(q.extra_note?' ('+String(q.extra_note).slice(0,80)+')':''));
 if(discount>0)parts.push('할인 '+krw(discount));
 return parts.join(', ')+(parts.length?', ':'')+'잔액 '+krw(balance)+(balance<20000?'\n입금 확인 부탁드려요':'');
};
// Per-room discount is reused on every charge; one-off extras are added only once.
export const settlementAdjustedCharge=(quantities,discount=0,extra=0)=>{
 if(!Number.isSafeInteger(discount)||discount<0||discount>100000)throw Error('invalid recurring discount');
 if(!Number.isSafeInteger(extra)||extra<0||extra>100000000)throw Error('invalid one-off extra');
 return settlementCharge(quantities)+extra-discount;
};
// Net service sales only: deposits, opening balances and manual corrections are not sales.
export const revenueFromLedger=rows=>rows
 .filter(row=>['charge','refund'].includes(row.entry_type)&&row.revenue_category==='airbnb')
 .reduce((sum,row)=>sum-Number(row.signed_amount),0);

// Settlement eligibility is independent of driver checkoffs and fixed to 13:00 Asia/Seoul.
export function settlementReady(day,now=new Date()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 if(!day||day>today)return false;
 if(day<today)return true;
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(now));
 return hour>=13;
}

/** Treat an empty numeric input as zero while the field is being edited. */
export const countValue=value=>{
 const raw=String(value??'').trim();
 if(!raw)return 0;
 const parsed=Number(raw);
 return Number.isSafeInteger(parsed)&&parsed>=0&&parsed<=100000?parsed:0;
};

/** Parse a signed KRW amount without silently coercing blanks or bad input to zero. */
export const amount=value=>{
 const raw=String(value??'').trim().replace(/,/g,'');
 if(!/^[+-]?\d+$/.test(raw))return null;
 const parsed=Number(raw);
 return Number.isSafeInteger(parsed)?parsed:null;
};
