-- Cancellation must undo BOTH effects of a confirmed charge:
-- (1) the money movement in settlement_ledger, and
-- (2) all completed-work locks created for that charge (selected + prior auto-completed).
-- Keep an immutable owner-only snapshot before releasing the work locks so that
-- the original charge's provenance remains auditable. Never delete the ledger.

create table if not exists public.settlement_refund_restored_work (
 original_charge_id uuid not null references public.settlement_ledger(id),
 refund_id uuid not null references public.settlement_ledger(id),
 entry_id uuid not null references public.entries(id),
 completion_kind text not null check (completion_kind in ('selected','auto_prior')),
 room_id text references public.delivery_address_directory(id),
 original_completed_at timestamptz,
 restored_at timestamptz not null default now(),
 restored_by uuid not null references public.profiles(id),
 primary key(original_charge_id,entry_id,completion_kind)
);
create index if not exists settlement_refund_restored_work_refund_idx
 on public.settlement_refund_restored_work(refund_id);
alter table public.settlement_refund_restored_work enable row level security;
revoke all on public.settlement_refund_restored_work from public,anon,authenticated;
grant select on public.settlement_refund_restored_work to authenticated;
grant all on public.settlement_refund_restored_work to service_role;
drop policy if exists owner_read_refund_restored_work on public.settlement_refund_restored_work;
create policy owner_read_refund_restored_work
 on public.settlement_refund_restored_work for select to authenticated
 using ((select public.is_owner()));

-- This can repair a previously refunded charge, and is invoked atomically
-- by the refund RPC for every future cancellation.
create or replace function public.settlement_restore_refunded_work(p_charge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $fn$
declare v_refund_id uuid;
declare v_charge public.settlement_ledger%rowtype;
declare v_selected_count integer:=0;
declare v_prior_count integer:=0;
declare v_audited_count integer:=0;
begin
 if not public.is_owner() then raise exception '대표자 전용 작업 복구입니다';end if;

 select l.* into v_charge from public.settlement_ledger l
  where l.id=p_charge_id and l.entry_type='charge' for update;
 if not found then raise exception '정산 청구를 찾지 못했습니다';end if;

 select l.id into v_refund_id from public.settlement_ledger l
  where l.entry_type='refund' and l.reversal_of=p_charge_id;
 if v_refund_id is null then
   raise exception '환불된 청구에 대해서만 작업내역을 복구할 수 있습니다';
 end if;

 -- The old completed entries never increase this invoice; archive both
 -- original selected entries and auto-cleared prior entries separately.
 insert into public.settlement_refund_restored_work(
  original_charge_id,refund_id,entry_id,completion_kind,room_id,original_completed_at,restored_by)
 select p_charge_id,v_refund_id,c.entry_id,'selected',v_charge.source_room_id,
  v_charge.created_at,auth.uid()
 from public.settlement_charge_entries c where c.charge_id=p_charge_id
 on conflict(original_charge_id,entry_id,completion_kind) do nothing;

 insert into public.settlement_refund_restored_work(
  original_charge_id,refund_id,entry_id,completion_kind,room_id,original_completed_at,restored_by)
 select p_charge_id,v_refund_id,c.entry_id,'auto_prior',c.room_id,
  c.completed_at,auth.uid()
 from public.settlement_prior_completed_entries c where c.charge_id=p_charge_id
 on conflict(original_charge_id,entry_id,completion_kind) do nothing;

 -- Releases *only* work links belonging to this cancelled charge. Both
 -- deletes are within the same transaction as the refund + audit insertion.
 delete from public.settlement_charge_entries c where c.charge_id=p_charge_id;
 get diagnostics v_selected_count=row_count;
 delete from public.settlement_prior_completed_entries c where c.charge_id=p_charge_id;
 get diagnostics v_prior_count=row_count;

 select count(*) into v_audited_count
 from public.settlement_refund_restored_work r
 where r.original_charge_id=p_charge_id;
 return jsonb_build_object('charge_id',p_charge_id,'refund_id',v_refund_id,
   'selected_restored',v_selected_count,'prior_restored',v_prior_count,
   'total_archived',v_audited_count);
end;
$fn$;

-- Original signature preserved; clients need no new RPC arguments.
create or replace function public.settlement_refund_charge(p_charge_id uuid,p_note text)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare original public.settlement_ledger%rowtype;
declare new_id uuid;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if length(btrim(coalesce(p_note,'')))<4 then raise exception '청구 취소 사유를 4글자 이상 입력해 주세요';end if;
 select * into original from public.settlement_ledger
 where id=p_charge_id and entry_type='charge' for update;
 if not found then raise exception '확정 청구를 찾을 수 없습니다';end if;
 if exists(select 1 from public.settlement_ledger where entry_type='refund' and reversal_of=p_charge_id)
 then raise exception '이미 환불·청구 취소한 건입니다';end if;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,delivery_date,source_room_id,
  note,revenue_category,created_by,reversal_of)
 values(original.account_key,'refund',-original.signed_amount,original.delivery_date,original.source_room_id,
  left(btrim(p_note),500),original.revenue_category,auth.uid(),original.id)
 returning settlement_ledger.id into new_id;
 -- If the history restoration fails, the refund is rolled back as well.
 perform public.settlement_restore_refunded_work(p_charge_id);
 return new_id;
end;
$fn$;

revoke execute on function public.settlement_restore_refunded_work(uuid) from public,anon;
grant execute on function public.settlement_restore_refunded_work(uuid) to authenticated;
