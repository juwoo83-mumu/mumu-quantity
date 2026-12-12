import React,{useEffect,useState} from 'react';

const money=value=>Number(value||0).toLocaleString('ko-KR')+'원';
const count=value=>Number(value||0).toLocaleString('ko-KR');

// Settlement revenue is a confirmed ledger statistic, not an estimate based
// on staff-entered work quantities. Fetch only while the owner dashboard is open.
export default function SettlementRevenueStats({db}){
 const[stats,setStats]=useState(null);
 const[loading,setLoading]=useState(true);
 const[error,setError]=useState('');
 const[version,setVersion]=useState(0);

 useEffect(()=>{
  let alive=true,inFlight=false;
  const load=async()=>{
   if(inFlight)return;
   inFlight=true;
   if(alive){setLoading(true);setError('');}
   try{
    const {data,error:queryError}=await db.rpc('settlement_dashboard_revenue');
    if(queryError)throw queryError;
    if(!data||!Array.isArray(data.monthly))throw Error('매출 집계 응답을 확인할 수 없습니다.');
    if(alive)setStats(data);
   }catch(e){if(alive)setError(e.message||'매출 통계를 조회하지 못했습니다.');}
   finally{inFlight=false;if(alive)setLoading(false);}
  };
  load();
  const timer=window.setInterval(load,60000);
  window.addEventListener('focus',load);
  return()=>{alive=false;window.clearInterval(timer);window.removeEventListener('focus',load);};
 },[db,version]);

 const months=[...(stats?.monthly||[])].reverse();
 const maxMonthly=Math.max(1,...months.map(row=>Math.abs(Number(row.net_revenue||0))));
 return <section className="panel settlement-revenue-dashboard" aria-label="에어비앤비 정산 매출 통계">
  <div className="settlement-revenue-heading">
   <div>
    <h2>에어비앤비 정산 매출</h2>
    <p className="muted">정산관리에서 확정한 청구액을 기준으로 자동 집계합니다. 충전금·초기 잔액·잔액 조정과 SK·개인고객 매출은 포함하지 않습니다.</p>
   </div>
   <button type="button" disabled={loading} onClick={()=>setVersion(n=>n+1)}>
    {loading?'조회 중…':'매출 새로고침'}
   </button>
  </div>
  {error&&<p className="settlement-revenue-error" role="alert">매출 통계 조회 오류: {error}{stats?' · 마지막으로 조회된 값이 표시됩니다.':''}</p>}
  {stats?<React.Fragment>
   <div className="settlement-revenue-metrics">
    <div><span>오늘 실매출</span><strong>{money(stats.today_net)}</strong></div>
    <div><span>이번 달 실매출</span><strong>{money(stats.month_net)}</strong></div>
    <div><span>지난달 실매출</span><strong>{money(stats.previous_month_net)}</strong></div>
    <div><span>누적 실매출</span><strong>{money(stats.total_net)}</strong></div>
   </div>
   <p className="settlement-revenue-note">
    누적 청구 {count(stats.charge_count)}건 · 청구 취소 {count(stats.refund_count)}건.
    기준일 {stats.as_of} · 청구 날짜(배송일) 기준 · 취소·환불은 실매출에서 차감
   </p>
   <h3>월별 매출 추이 · 최근 12개월</h3>
   <div className="scroll settlement-revenue-history">
    <table>
     <thead><tr><th scope="col">월</th><th scope="col">실매출</th><th scope="col">추이</th><th scope="col">청구</th><th scope="col">취소</th></tr></thead>
     <tbody>{months.map(m=><tr key={m.month}>
      <td>{m.month}</td>
      <td className="settlement-revenue-money">{money(m.net_revenue)}</td>
      <td className="settlement-revenue-bar-cell"><div className="settlement-revenue-bar-track">
       <div className={'settlement-revenue-bar'+(Number(m.net_revenue)<0?' is-negative':'')}
        style={{width:Math.max(0,Math.abs(Number(m.net_revenue||0))/maxMonthly*100)+'%'}}/>
      </div></td>
      <td>{count(m.charges)}건</td><td>{count(m.refunds)}건</td>
     </tr>)}</tbody>
    </table>
   </div>
   <small className="muted">이 통계는 별도 금액을 저장하거나 이중 청구하지 않습니다. 정산관리의 원장 기록이 유지되는 동안 지난 매출도 누적 통계에 남습니다.</small>
  </React.Fragment>:loading?<p role="status" className="muted">정산 매출 통계를 불러오는 중입니다…</p>:<p className="muted">정산관리의 매출 기록을 조회할 수 없습니다.</p>}
 </section>;
}
