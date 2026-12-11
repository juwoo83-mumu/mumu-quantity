import React,{useEffect,useState} from 'react';

const STATES=['신규','연락중','견적안내','연락완료','계약완료','보류','종료'];
const formatDate=x=>x?new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—';
// 인계 메시지는 외부 저장소로 전송하지 않으며 사용자가 복사 버튼을 누른 경우에만 클립보드에 담습니다.
function handoffText(item){
 return ['[무무베딩 신규 계약 고객 인계]','고객명: '+(item.contact_name||'미입력'),
  '연락처: '+(item.phone||'미입력'),'숙소 주소: '+(item.property_location||'미입력'),
  '운영 숙소 수: '+(item.property_count||'미입력'),'침구 수량: '+(item.bedding_sets||'미확인'),
  '최초 문의: '+(item.message||'없음'),'상담 메모: '+(item.admin_note||'없음'),
  '확인 필요: 실제 숙소별 주소·호수 / 캘린더 연결 / 수거 장소·출입 절차 / 첫 배송일',
  '주의: 위 확인 필요 항목은 자동으로 등록되거나 확인된 정보가 아닙니다.'].join('\n');
}

export default function CustomerInquiries({db,onCountChange}){
 const [items,setItems]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('전체'),[selected,setSelected]=useState(null);
 const [status,setStatus]=useState('신규'),[memo,setMemo]=useState(''),[contacted,setContacted]=useState(false),[saving,setSaving]=useState(false);
 const [copyNotice,setCopyNotice]=useState('');
 async function refresh(){
  setLoading(true);setError('');
  const {data,error:e}=await db.from('customer_inquiries')
   .select('id,created_at,contact_name,phone,property_location,property_count,bedding_sets,message,status,admin_note,contacted_at')
   .order('created_at',{ascending:false}).limit(500);
  if(e)setError('조회에 실패했습니다: '+e.message);else {setItems(data||[]);onCountChange?.();}
  setLoading(false);
 }
 useEffect(()=>{refresh()},[]);
 function open(item){setSelected(item);setStatus(item.status||'신규');setMemo(item.admin_note||'');setContacted(Boolean(item.contacted_at));setCopyNotice('');}
 async function copyHandoff(item){
  try{
   if(!navigator.clipboard?.writeText)throw new Error('이 브라우저에서 클립보드 복사를 사용할 수 없습니다.');
   await navigator.clipboard.writeText(handoffText(item));
   setCopyNotice('고객 인계 정보를 복사했습니다. 접근 권한이 제한된 운영 문서에만 붙여넣으세요.');
  }catch(e){setCopyNotice('복사 실패: '+e.message);}
 }
 async function save(){
  if(!selected||saving)return;
  setSaving(true);setError('');
  const update={status,admin_note:memo,contacted_at:contacted?(selected.contacted_at||new Date().toISOString()):null};
  const {error:e}=await db.from('customer_inquiries').update(update).eq('id',selected.id);
  if(e)setError('저장에 실패했습니다: '+e.message);
  else {setSelected(null);await refresh();}
  setSaving(false);
 }
 const statuses=[...new Set([...STATES,...items.map(x=>x.status).filter(Boolean)])];
 const visible=items.filter(x=>(filter==='전체'||filter===x.status)&&[x.contact_name,x.phone,x.property_location,x.message].some(t=>String(t||'').toLowerCase().includes(search.toLowerCase().trim())));
 return <section className="panel">
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
   <h2>신규 고객 문의</h2><button type="button" onClick={refresh} disabled={loading}>새로고침</button>
  </div>
  <p>홈페이지에서 접수된 고객 문의입니다. 사업주 전용 메뉴입니다.</p>
  {error&&<div className="notice" role="alert">{error}</div>}
  <div style={{display:'flex',gap:10,flexWrap:'wrap',margin:'12px 0'}}>
   <input aria-label="문의 검색" placeholder="고객명 · 연락처 · 숙소주소 검색" value={search} onChange={e=>setSearch(e.target.value)} style={{flex:'2 1 210px',minWidth:160}}/>
   <select aria-label="상담 상태 필터" value={filter} onChange={e=>setFilter(e.target.value)}><option>전체</option>{statuses.map(x=><option key={x}>{x}</option>)}</select>
  </div>
  <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'10px 0'}}>
   <button type="button" onClick={()=>setFilter('신규')}>신규 접수 {items.filter(x=>x.status==='신규').length}건</button>
   <button type="button" onClick={()=>setFilter('계약완료')}>계약 완료·인계 대상 {items.filter(x=>x.status==='계약완료').length}건</button>
   <button type="button" onClick={()=>setFilter('전체')}>전체 {items.length}건</button>
  </div>
  <p>총 {items.length}건 · 검색 결과 {visible.length}건 (최신 500건까지)</p>
  <div className="scroll"><table><thead><tr><th>접수일</th><th>고객명</th><th>연락처</th><th>숙소주소</th><th>상태</th><th>상세</th></tr></thead>
   <tbody>{visible.map(x=><tr key={x.id}><td>{formatDate(x.created_at)}</td><td>{x.contact_name}</td><td>{x.phone}</td><td>{x.property_location}</td><td>{x.status}</td><td><button type="button" onClick={()=>open(x)}>보기</button></td></tr>)}</tbody></table></div>
  {!loading&&!visible.length&&<p>표시할 문의가 없습니다.</p>}
  {selected&&<div role="dialog" aria-modal="true" aria-label="고객 문의 상세" style={{position:'fixed',inset:0,zIndex:5000,overflowY:'auto',background:'rgba(15,23,42,.7)',padding:16}}>
   <section className="panel" style={{maxWidth:680,margin:'5vh auto',background:'white',color:'#172b4d',padding:24,borderRadius:12}}>
    <h2>{selected.contact_name}님 문의</h2>
    <p>접수: {formatDate(selected.created_at)}</p><p>전화: {selected.phone}</p><p>숙소주소: {selected.property_location}</p>
    <p>숙소 수: {selected.property_count}</p><p>침구 수량: {selected.bedding_sets||'—'}</p>
    <p style={{whiteSpace:'pre-wrap'}}>문의: {selected.message||'—'}</p>
    {selected.status==='계약완료'&&<div style={{border:'1px solid #cbd5e1',borderRadius:10,padding:14,margin:'14px 0'}}>
      <h3>신규 숙소 등록 인계</h3>
      <p>계약 완료 고객의 기존 접수 정보를 복사합니다. 숙소별 정확한 주소, 캘린더 연동, 출입 절차, 첫 배송일은 별도 확인이 필요합니다.</p>
      <button type="button" onClick={()=>copyHandoff(selected)}>운영 인계 정보 복사</button>
      {copyNotice&&<p role="status">{copyNotice}</p>}
     </div>}
    <label>상담 상태 <select value={status} onChange={e=>setStatus(e.target.value)}>{statuses.map(x=><option key={x}>{x}</option>)}</select></label>
    <label style={{display:'block',marginTop:14}}>상담 메모<textarea value={memo} onChange={e=>setMemo(e.target.value)} style={{width:'100%',minHeight:110,boxSizing:'border-box'}}/></label>
    <label style={{display:'flex',gap:8,margin:'12px 0'}}><input type="checkbox" checked={contacted} onChange={e=>setContacted(e.target.checked)}/> 연락 완료 기록</label>
    <div style={{display:'flex',gap:10,justifyContent:'flex-end'}}><button type="button" onClick={()=>setSelected(null)}>취소</button><button type="button" onClick={save} disabled={saving}>{saving?'저장 중':'변경 저장'}</button></div>
   </section></div>}
 </section>;
}
