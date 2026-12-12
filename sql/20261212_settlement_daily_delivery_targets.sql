-- Read-only snapshot of rooms from the dispatch daily delivery list.
-- Never modifies existing balances, entries, or charges.
create table if not exists public.settlement_delivery_targets (
 delivery_date date not null,
 room_id text not null references public.delivery_address_directory(id),
 source text not null default 'today-list',
 synced_at timestamptz not null default now(),
 primary key(delivery_date,room_id)
);
create index if not exists settlement_targets_by_day on public.settlement_delivery_targets(delivery_date);
alter table public.settlement_delivery_targets enable row level security;
revoke all on public.settlement_delivery_targets from public,anon,authenticated;
grant select on public.settlement_delivery_targets to authenticated;
grant select,insert,update,delete on public.settlement_delivery_targets to service_role;
drop policy if exists owner_read_settlement_delivery_targets on public.settlement_delivery_targets;
create policy owner_read_settlement_delivery_targets on public.settlement_delivery_targets
 for select to authenticated using ((select public.is_owner()));
-- Synchronize current delivery list transactionally, without touching invoices.
-- Preserve already charged rooms to keep invoice review available.
create or replace function public.sync_settlement_delivery_targets(
 p_day date,p_room_ids text[],p_source text default 'today-list'
)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare affected integer;
begin
 if p_day is null or p_day>(now() at time zone 'Asia/Seoul')::date or
    p_day<(now() at time zone 'Asia/Seoul')::date-30
 then raise exception '정산 배송리스트 날짜가 유효하지 않습니다';end if;
 if p_room_ids is null or cardinality(p_room_ids)>5000
 then raise exception '정산 배송리스트 건수를 확인해 주세요';end if;
 if exists(select 1 from unnest(p_room_ids) as x
      where x is null or length(btrim(x))<2)
 then raise exception '숙소 ID를 확인해 주세요';end if;
 if exists(select 1 from unnest(p_room_ids) as x
       where not exists(select 1 from public.delivery_address_directory d where d.id=x))
 then raise exception '수량관리 주소록에 없는 배송 숙소 ID가 있습니다';end if;
 delete from public.settlement_delivery_targets t where t.delivery_date=p_day
   and not (t.room_id=any(p_room_ids))
   and not exists(select 1 from public.settlement_ledger l
       where l.delivery_date=p_day and l.source_room_id=t.room_id and l.entry_type='charge');
 insert into public.settlement_delivery_targets(delivery_date,room_id,source,synced_at)
 select p_day,x,left(coalesce(p_source,'today-list'),40),now()
 from (select distinct unnest(p_room_ids) as x) ids
 on conflict(delivery_date,room_id)
 do update set source=excluded.source,synced_at=excluded.synced_at;
 get diagnostics affected=row_count;
 return affected;
end;
$fn$;
revoke all on function public.sync_settlement_delivery_targets(date,text[],text) from public,anon,authenticated;
grant execute on function public.sync_settlement_delivery_targets(date,text[],text) to service_role;

create or replace function public.settlement_confirm_charge(
 p_room_id text,p_day date,p_entry_ids uuid[] default '{}'::uuid[],
 p_duvet integer default 0,p_small integer default 0,p_large integer default 0,p_note text default ''
)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare key text;id uuid;v_duvet int;v_small int;v_large int;
declare qty int;total bigint;source_count int;typed_count int;
declare cat text;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if p_day is null or p_day>(now() at time zone 'Asia/Seoul')::date then raise exception '정산 날짜를 확인해 주세요';end if;
 -- Same-day charges can be posted only from 13:00 KST; unrelated to dispatch completion.
 if p_day=(now() at time zone 'Asia/Seoul')::date
   and (now() at time zone 'Asia/Seoul')::time<time '13:00'
 then raise exception '당일 정산은 오후 1시부터 확정할 수 있습니다';end if;
 -- Only today's stored delivery-list rooms are eligible, independent of quantity and driver completion.
 if not exists (select 1 from public.settlement_delivery_targets t
                where t.delivery_date=p_day and t.room_id=p_room_id)
 then raise exception '정산대상은 해당 날짜 배송리스트에 포함된 숙소만 가능합니다';end if;
 if array_length(p_entry_ids,1)>100 then raise exception '작업 기록을 너무 많이 선택했습니다';end if;
 key:=public.settlement_account_for_room(p_room_id);
 select revenue_category into cat from public.settlement_accounts
 where account_key=key and opening_balance is not null for update;
 if not found then raise exception '이 고객의 초기 잔액부터 등록해 주세요';end if;
 if cat='unclassified' then raise exception '청구 전에 에어비앤비·SK·개인·기타 중 수익 분류를 선택해 주세요';end if;
 if exists(select 1 from public.settlement_ledger where source_room_id=p_room_id and delivery_date=p_day and entry_type='charge')
 then raise exception '해당 숙소의 정산일 청구가 이미 확정되었습니다';end if;
 source_count:=coalesce(array_length(p_entry_ids,1),0);
 if source_count>0 then
  if (select count(distinct x) from unnest(p_entry_ids) x)<>source_count then raise exception '중복 작업 내역을 선택했습니다';end if;
  if exists(select 1 from public.settlement_charge_entries where entry_id=any(p_entry_ids)) then raise exception '이미 청구에 사용된 수량 기록입니다';end if;
  -- Linked IDs match automatically. Legacy unlinked IDs require explicit review notes.
  -- The original entry address stays unchanged; charge_entries records each billed source.
  select count(*),coalesce(sum(duvet),0),coalesce(sum(small),0),coalesce(sum(large),0)
   into typed_count,v_duvet,v_small,v_large from public.entries
   where id=any(p_entry_ids)
     and (delivery_address_id=p_room_id or
          (delivery_address_id is null and length(btrim(coalesce(p_note,'')))>=4))
     and created_at>=((p_day-60)::timestamp at time zone 'Asia/Seoul')
     and created_at<((p_day+1)::timestamp at time zone 'Asia/Seoul');
  if typed_count<>source_count then
   raise exception '선택한 기록의 숙소 ID·확인 사유 또는 정산일 기준 최근 60일을 확인해 주세요';
  end if;
 else
  if p_duvet is null or p_small is null or p_large is null or p_duvet<0 or p_small<0 or p_large<0
    or p_duvet>100000 or p_small>100000 or p_large>100000 then raise exception '청구 수량을 확인해 주세요';end if;
  if length(btrim(coalesce(p_note,'')))<4 then raise exception '수량을 직접 입력할 때는 확인 사유를 작성해 주세요';end if;
  v_duvet:=p_duvet;v_small:=p_small;v_large:=p_large;
 end if;
 if v_duvet+v_small+v_large<1 then raise exception '청구 수량이 0개입니다';end if;
 total:=(case when v_duvet=0 then 0 when v_duvet=1 then 12000
    else 15000+((v_duvet-2)/2)*7000+((v_duvet-2)%2)*3000 end)
    +v_small*700+v_large*900+case when v_duvet=0 then 4000 else 0 end;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,delivery_date,source_room_id,
 duvet,small,large,note,revenue_category,created_by)
 values(key,'charge',-total,p_day,p_room_id,v_duvet,v_small,v_large,
 left(btrim(coalesce(p_note,'')),500),cat,auth.uid()) returning settlement_ledger.id into id;
 if source_count>0 then
  insert into public.settlement_charge_entries(entry_id,charge_id)
  select entry_id,id from unnest(p_entry_ids) entry_id;
 end if;
 return id;
end;
$fn$;

revoke execute on function public.settlement_confirm_charge(text,date,uuid[],integer,integer,integer,text) from public,anon;
grant execute on function public.settlement_confirm_charge(text,date,uuid[],integer,integer,integer,text) to authenticated;
