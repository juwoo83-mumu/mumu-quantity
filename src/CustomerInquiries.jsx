import React,{useEffect,useState} from 'react';

const STATES=['신규','연락중','견적안내','연락완료','계약완료','보류','종료'];
const formatDate=x=>x?new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—';

export default function CustomerInquiries({db,onCountChange}){
 const [items,setItems]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('전체'),[selected,setSelected]=useState(null);
 const [status,setStatus]=useState('신규'),[memo,setMemo]=useState(''),[contacted,setContacted]=useState(false),[saving,setSaving]=useState(false);
 async function refresh(){
  setLoading(true);setError('');
  const {data,error:e}=await db.from('customer_inquiries')
   .select('id,created_at,contact_name,phone,property_location,property_count,bedding_sets,message,status,admin_note,contacted_at')
   .order('created_at',{ascending:false}).limit(500);
  if(e)setError('조회에 실패했습니다: '+e.message);else {setItems(data||[]);onCountChange?.((data||[]).filter(x=>x.status==='신규').length);}
  setLoading(false);
 }
 useEffect(()=>{refresh()},[]);
 function open(item){setSelected(item);setStatus(item.status||'신규');setMemo(item.admin_note||'');setContacted(Boolean(item.contacted_at));}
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
    <label>상담 상태 <select value={status} onChange={e=>setStatus(e.target.value)}>{statuses.map(x=><option key={x}>{x}</option>)}</select></label>
    <label style={{display:'block',marginTop:14}}>상담 메모<textarea value={memo} onChange={e=>setMemo(e.target.value)} style={{width:'100%',minHeight:110,boxSizing:'border-box'}}/></label>
    <label style={{display:'flex',gap:8,margin:'12px 0'}}><input type="checkbox" checked={contacted} onChange={e=>setContacted(e.target.checked)}/> 연락 완료 기록</label>
    <div style={{display:'flex',gap:10,justifyContent:'flex-end'}}><button type="button" onClick={()=>setSelected(null)}>취소</button><button type="button" onClick={save} disabled={saving}>{saving?'저장 중':'변경 저장'}</button></div>
   </section></div>}
 </section>;
}
