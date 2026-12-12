import {isoDaysBefore,isoDaysAfter} from './settlementDates.js';

// Owner-only quantity/settlement readers. No mutation or charge RPCs live here.
export const WORK_COLUMNS='id,address,duvet,small,large,created_at,delivery_address_id';
// Read legacy work records in pages: PostgREST deployments can cap results at 1,000 rows.
export async function loadLegacyRows(db,day){
 const collected=[];
 for(let offset=0;offset<5000;offset+=1000){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at,delivery_address_id')
   .is('delivery_address_id',null)
   .gte('created_at',isoDaysBefore(day,60)+'T00:00:00+09:00')
   .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00')
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+999);
  if(error)throw error;
  collected.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return collected;
}

// Laundry is entered between deliveries, often before the selected delivery day.
export async function loadLinkedWorkRows(db,day){
 const rows=[];
 for(let offset=0;offset<10000;offset+=1000){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at,delivery_address_id')
   .not('delivery_address_id','is',null)
   .gte('created_at',isoDaysBefore(day,60)+'T00:00:00+09:00')
   .lt('created_at',isoDaysAfter(day,1)+'T00:00:00+09:00')
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
export async function loadChargeWorkLocks(db){
 const rows=[];
 for(let offset=0;offset<20000;offset+=1000){
  const {data,error}=await db.from('settlement_charge_entries')
   .select('entry_id').order('entry_id').range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
// Owner-only links are paged to avoid silently omitting old completed records.
export async function loadPriorCompleted(db){
 const rows=[];
 for(let offset=0;offset<20000;offset+=1000){
  const {data,error}=await db.from('settlement_prior_completed_entries')
   .select('entry_id,room_id,charge_id').order('entry_id').range(offset,offset+999);
  if(error)throw error;
  rows.push(...(data||[]));
  if(!data||data.length<1000)break;
 }
 return rows;
}
export async function loadWorkByIds(db,ids){
 const rows=[];
 for(let i=0;i<ids.length;i+=100){
  const {data,error}=await db.from('entries')
   .select('id,address,duvet,small,large,created_at')
   .in('id',ids.slice(i,i+100));
  if(error)throw error;
  rows.push(...(data||[]));
 }
 return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at));
}

