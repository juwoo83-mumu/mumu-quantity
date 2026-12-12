-- Shared room-level prepaid balance, room-specific recurring discount,
-- and once-only invoiced extra fee. Never migrate/mix historical balances silently.
create table if not exists public.settlement_shared_room_accounts(
 room_id text primary key references public.delivery_address_directory(id),
 primary_room_id text not null references public.delivery_address_directory(id),
 updated_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now(),
 constraint shared_rooms_not_self check(room_id<>primary_room_id)
);
create index if not exists settlement_shared_rooms_anchor_idx on public.settlement_shared_room_accounts(primary_room_id);
alter table public.settlement_shared_room_accounts enable row level security;
revoke all on public.settlement_shared_room_accounts from public,anon,authenticated;
grant select on public.settlement_shared_room_accounts to authenticated;
grant all on public.settlement_shared_room_accounts to service_role;
drop policy if exists owner_read_shared_settlement_rooms on public.settlement_shared_room_accounts;
create policy owner_read_shared_settlement_rooms on public.settlement_shared_room_accounts for select to authenticated
 using ((select public.is_owner()));

create table if not exists public.settlement_room_pricing(
 room_id text primary key references public.delivery_address_directory(id),
 recurring_discount bigint not null default 0 check(recurring_discount between 0 and 100000),
 updated_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now()
);
alter table public.settlement_room_pricing enable row level security;
revoke all on public.settlement_room_pricing from public,anon,authenticated;
grant select on public.settlement_room_pricing to authenticated;
grant all on public.settlement_room_pricing to service_role;
drop policy if exists owner_read_settlement_room_pricing on public.settlement_room_pricing;
create policy owner_read_settlement_room_pricing on public.settlement_room_pricing for select to authenticated
 using ((select public.is_owner()));

alter table public.settlement_ledger
 add column if not exists extra_amount bigint not null default 0;
alter table public.settlement_ledger
 add column if not exists discount_amount bigint not null default 0;
alter table public.settlement_ledger
 add column if not exists extra_note text not null default '';

-- A room shares its chosen lead room's account; the room IDs and charge rows remain separate.
create or replace function public.settlement_account_for_room(p_room_id text)
returns text language plpgsql stable set search_path='' as $fn$
declare v_room public.delivery_address_directory%rowtype;
declare v_separate boolean;
declare v_host text;
declare v_primary text;
begin
 select * into v_room from public.delivery_address_directory
 where id=p_room_id and active and source='dispatch';
 if not found then raise exception '에어비앤비 배송 숙소별칭 목록에 없는 숙소입니다';end if;
 select l.primary_room_id into v_primary from public.settlement_shared_room_accounts l where l.room_id=p_room_id;
 if v_primary is not null then
   return 'room:'||v_primary;
 end if;
 select separate_balance into v_separate from public.settlement_room_modes where room_id=p_room_id;
 select host_id into v_host from public.settlement_host_map where room_id=p_room_id;
 if coalesce(v_separate,false) or coalesce(btrim(v_host),'')='' then
  return 'room:'||p_room_id;
 end if;
 return 'host:'||v_host;
end;
$fn$;

-- Protect existing group links from changes in the legacy scope selector.
create or replace function public.settlement_set_room_scope(p_room_id text,p_separate boolean)
returns text language plpgsql security definer set search_path='' as $fn$
declare v_room public.delivery_address_directory%rowtype;
declare v_old_key text;
declare v_new_key text;
declare v_host text;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다';end if;
 if exists(select 1 from public.settlement_shared_room_accounts where room_id=p_room_id)
 then raise exception '연결된 숙소입니다. 먼저 공동 정산 연결을 해제해 주세요';end if;
 if p_separate is false and exists(select 1 from public.settlement_shared_room_accounts where primary_room_id=p_room_id)
 then raise exception '다른 숙소와 잔액을 공유 중입니다. 연결된 숙소를 먼저 해제해 주세요';end if;
 select * into v_room from public.delivery_address_directory where id=p_room_id and active and source='dispatch';
 if not found then raise exception '등록된 숙소를 선택해 주세요';end if;
 v_old_key:=public.settlement_account_for_room(p_room_id);
 select host_id into v_host from public.settlement_host_map where room_id=p_room_id;
 v_new_key:=case when p_separate or coalesce(v_host,'')='' then 'room:'||p_room_id else 'host:'||v_host end;
 if v_old_key<>v_new_key and exists(
   select 1 from public.settlement_ledger where source_room_id=p_room_id and entry_type in ('charge','refund')
 ) then raise exception '이미 정산된 숙소입니다. 잔액 이관을 먼저 처리해야 계정을 분리·통합할 수 있습니다';end if;
 insert into public.settlement_room_modes(room_id,separate_balance,updated_by)
 values(p_room_id,p_separate,auth.uid())
 on conflict(room_id) do update set separate_balance=excluded.separate_balance,
  updated_by=excluded.updated_by,updated_at=now();
 return v_new_key;
end;
$fn$;

-- Connect a secondary room to the lead room's single prepaid balance.
-- An already-funded different account must NEVER be silently discarded/combined.
create or replace function public.settlement_link_shared_room(p_room_id text,p_primary_room_id text)
returns text language plpgsql security definer set search_path='' as $fn$
declare v_source_key text;
declare v_target_key text;
begin
 if not public.is_owner() then raise exception '대표자 전용 기능입니다';end if;
 if p_room_id is null or p_primary_room_id is null or p_room_id=p_primary_room_id
 then raise exception '서로 다른 숙소 두 곳을 선택해 주세요';end if;
 if not exists(select 1 from public.delivery_address_directory
    where id=p_room_id and source='dispatch' and active)
 or not exists(select 1 from public.delivery_address_directory
    where id=p_primary_room_id and source='dispatch' and active)
 then raise exception '활성화된 에어비앤비 숙소 두 곳만 연결할 수 있습니다';end if;
 if exists(select 1 from public.settlement_shared_room_accounts where room_id=p_primary_room_id)
 then raise exception '대표 숙소는 다른 그룹에 속할 수 없습니다. 연결된 그룹의 대표 숙소를 선택해 주세요';end if;
 if not coalesce((select separate_balance from public.settlement_room_modes
    where room_id=p_primary_room_id),false)
 then raise exception '대표 숙소에서 먼저 숙소별 잔액 관리를 선택해 주세요';end if;
 if exists(select 1 from public.settlement_shared_room_accounts where room_id=p_room_id)
 then raise exception '이미 연결된 숙소입니다. 기존 연결을 먼저 해제해 주세요';end if;
 if exists(select 1 from public.settlement_shared_room_accounts where primary_room_id=p_room_id)
 then raise exception '다른 그룹의 대표 숙소는 연결할 수 없습니다';end if;
 v_source_key:=public.settlement_account_for_room(p_room_id);
 v_target_key:='room:'||p_primary_room_id;
 if v_source_key=v_target_key then raise exception '이미 동일한 잔액을 사용합니다';end if;
 if exists(select 1 from public.settlement_ledger where source_room_id=p_room_id and entry_type in('charge','refund'))
 then raise exception '해당 숙소에 기존 청구 이력이 있어 자동 연결할 수 없습니다. 잔액 이관을 먼저 확인해 주세요';end if;
 if exists(select 1 from public.settlement_accounts where account_key=v_source_key and opening_balance is not null)
 then raise exception '이 숙소의 기존 잔액이 등록돼 있어 합산하지 않았습니다. 잔액 이관 확인 후 연결해 주세요';end if;
 insert into public.settlement_shared_room_accounts(room_id,primary_room_id,updated_by)
 values(p_room_id,p_primary_room_id,auth.uid());
 insert into public.settlement_room_modes(room_id,separate_balance,updated_by)
 values(p_room_id,true,auth.uid()) on conflict(room_id) do update
 set separate_balance=true,updated_by=excluded.updated_by,updated_at=now();
 return v_target_key;
end;
$fn$;

create or replace function public.settlement_unlink_shared_room(p_room_id text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare v_lead text;
begin
 if not public.is_owner() then raise exception '대표자 전용 기능입니다';end if;
 select primary_room_id into v_lead from public.settlement_shared_room_accounts where room_id=p_room_id for update;
 if v_lead is null then raise exception '공동 정산에 연결된 숙소가 아닙니다';end if;
 if exists(select 1 from public.settlement_ledger
     where source_room_id=p_room_id and entry_type in('charge','refund'))
 then raise exception '연결 후 청구 이력이 있는 숙소는 잔액을 정리한 후 분리해야 합니다';end if;
 delete from public.settlement_shared_room_accounts where room_id=p_room_id;
 return true;
end;
$fn$;

create or replace function public.settlement_set_recurring_discount(p_room_id text,p_discount bigint)
returns bigint language plpgsql security definer set search_path='' as $fn$
begin
 if not public.is_owner() then raise exception '대표자 전용 기능입니다';end if;
 if p_discount is null or p_discount<0 or p_discount>100000
 then raise exception '상시 할인은 0~100,000원으로 설정해 주세요';end if;
 if not exists(select 1 from public.delivery_address_directory
   where id=p_room_id and source='dispatch' and active)
 then raise exception '활성화된 숙소를 선택해 주세요';end if;
 insert into public.settlement_room_pricing(room_id,recurring_discount,updated_by)
 values(p_room_id,p_discount,auth.uid()) on conflict(room_id) do update
 set recurring_discount=excluded.recurring_discount,updated_by=excluded.updated_by,updated_at=now();
 return p_discount;
end;
$fn$;

-- Only the adjusted RPC accepts one-off fees, retaining the old RPC for compatibility.
create or replace function public.settlement_confirm_charge_adjusted(
 p_room_id text,p_day date,p_entry_ids uuid[] default '{}'::uuid[],
 p_duvet integer default 0,p_small integer default 0,p_large integer default 0,p_note text default '',p_extra_amount bigint default 0,p_extra_note text default ''
)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare key text;v_charge_id uuid;v_duvet int;v_small int;v_large int;
declare qty int;total bigint;source_count int;typed_count int;v_discount bigint:=0;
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
 -- This screen bills dispatch-linked Airbnb rooms only; category input is not required.
 perform 1 from public.settlement_accounts
 where account_key=key and opening_balance is not null for update;
 if not found then raise exception '이 고객의 초기 잔액부터 등록해 주세요';end if;
 -- Mark an older unclassified account as Airbnb without changing opening balance.
 update public.settlement_accounts set revenue_category='airbnb'
 where account_key=key and revenue_category is distinct from 'airbnb';
 if exists(select 1 from public.settlement_ledger where source_room_id=p_room_id and delivery_date=p_day and entry_type='charge')
 then raise exception '해당 숙소의 정산일 청구가 이미 확정되었습니다';end if;
 source_count:=coalesce(array_length(p_entry_ids,1),0);
 if source_count>0 then
  if (select count(distinct x) from unnest(p_entry_ids) x)<>source_count then raise exception '중복 작업 내역을 선택했습니다';end if;
  if exists(select 1 from public.settlement_charge_entries where entry_id=any(p_entry_ids)) then raise exception '이미 청구에 사용된 수량 기록입니다';end if;
  if exists(select 1 from public.settlement_prior_completed_entries where entry_id=any(p_entry_ids))
   then raise exception '이미 정산완료 처리된 과거 작업내역입니다';end if;
  -- The owner explicitly selected these entry IDs; an unlinked legacy address does not need an extra reason.
  -- All selected entry IDs (including older dates) are marked settled atomically via charge_entries.
  select count(*),coalesce(sum(duvet),0),coalesce(sum(small),0),coalesce(sum(large),0)
   into typed_count,v_duvet,v_small,v_large from public.entries
   where id=any(p_entry_ids)
     and (delivery_address_id=p_room_id or delivery_address_id is null)
     and created_at>=((p_day-60)::timestamp at time zone 'Asia/Seoul')
     and created_at<((p_day+1)::timestamp at time zone 'Asia/Seoul');
  if typed_count<>source_count then
   raise exception '선택한 기록의 숙소 ID 또는 정산일 기준 최근 60일을 확인해 주세요';
  end if;
 else
  if p_duvet is null or p_small is null or p_large is null or p_duvet<0 or p_small<0 or p_large<0
    or p_duvet>100000 or p_small>100000 or p_large>100000 then raise exception '청구 수량을 확인해 주세요';end if;
  -- Directly entered counts need no extra verification note from the owner.
  v_duvet:=p_duvet;v_small:=p_small;v_large:=p_large;
 end if;
 if p_extra_amount is null or p_extra_amount<0 or p_extra_amount>100000000 then raise exception '추가금은 0~1억원 사이로 입력해 주세요';end if;
 if p_extra_amount>0 and length(btrim(coalesce(p_extra_note,'')))<2 then raise exception '추가금 사유를 2글자 이상 입력해 주세요'; end if;
 if v_duvet+v_small+v_large<1 and p_extra_amount=0 then raise exception '청구 수량이나 추가금이 필요합니다';end if;
 total:=(case when v_duvet=0 then 0 when v_duvet=1 then 12000
    else 15000+((v_duvet-2)/2)*7000+((v_duvet-2)%2)*3000 end)
    +v_small*700+v_large*900+case when v_duvet=0 and v_small+v_large>0 then 4000 else 0 end;
 select coalesce((select p.recurring_discount from public.settlement_room_pricing p where p.room_id=p_room_id),0) into v_discount;
 total:=total+p_extra_amount-v_discount;
 if total<=0 then raise exception '할인액이 청구 예정 금액 이상입니다. 해당 숙소 할인 설정을 확인해 주세요';end if;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,delivery_date,source_room_id,
 duvet,small,large,note,revenue_category,created_by,extra_amount,discount_amount,extra_note)
 values(key,'charge',-total,p_day,p_room_id,v_duvet,v_small,v_large,
 left(btrim(coalesce(p_note,'')),500),'airbnb',auth.uid(),p_extra_amount,v_discount,left(btrim(coalesce(p_extra_note,'')),300)) returning settlement_ledger.id into v_charge_id;
 if source_count>0 then
  insert into public.settlement_charge_entries(entry_id,charge_id)
  select entry_id,v_charge_id from unnest(p_entry_ids) entry_id;
 end if;
 -- When today's work is selected, retire prior unbilled records of the SAME
 -- lodging. These older quantities are NOT added to this charge amount.
 if exists(
  select 1 from public.entries e where e.id=any(p_entry_ids)
    and e.created_at>=(p_day::timestamp at time zone 'Asia/Seoul')
    and e.created_at<((p_day+1)::timestamp at time zone 'Asia/Seoul')
 ) then
  with room_keys as (
   select d.id,public.settlement_address_key(k.raw) as address_key
   from public.delivery_address_directory d
    cross join lateral (values(d.alias),(d.room_name),(d.display_address)) k(raw)
   where d.source='dispatch' and d.active
  ), unique_keys as (
   select rk.address_key,min(rk.id) as room_id from room_keys rk
   where length(address_key)>=4
   group by rk.address_key having count(distinct rk.id)=1
  )
  insert into public.settlement_prior_completed_entries(entry_id,room_id,charge_id,completed_by)
  select e.id,p_room_id,v_charge_id,auth.uid()
  from public.entries e
  where e.created_at<(p_day::timestamp at time zone 'Asia/Seoul')
   and not (e.id=any(coalesce(p_entry_ids,'{}'::uuid[])))
   and (e.delivery_address_id=p_room_id or (
      e.delivery_address_id is null and exists(
        select 1 from unique_keys k
        where k.room_id=p_room_id and k.address_key=public.settlement_address_key(e.address)
      )))
   and not exists(select 1 from public.settlement_charge_entries c where c.entry_id=e.id)
   and not exists(select 1 from public.settlement_prior_completed_entries c where c.entry_id=e.id)
  on conflict(entry_id) do nothing;
 end if;
 return v_charge_id;
end;
$fn$;

-- Reliable receipt uses saved per-charge discounts/extras, not today's mutable pricing.
create or replace function public.settlement_get_receipt(p_room_id text,p_day date)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_charge public.settlement_ledger%rowtype;
declare v_opening bigint;
declare v_balance numeric;
begin
 if not public.is_owner() then raise exception '대표자 전용 기능입니다'; end if;
 if nullif(btrim(coalesce(p_room_id,'')),'') is null or p_day is null
 then raise exception '정산 숙소와 날짜를 확인해 주세요'; end if;
 select l.* into v_charge
 from public.settlement_ledger l
 where l.source_room_id=p_room_id and l.delivery_date=p_day and l.entry_type='charge'
 order by l.created_at desc limit 1;
 if not found then return null; end if;
 if exists(select 1 from public.settlement_ledger x where x.entry_type='refund' and x.reversal_of=v_charge.id)
 then return null; end if;
 select a.opening_balance into v_opening from public.settlement_accounts a where a.account_key=v_charge.account_key;
 if v_opening is null then raise exception '초기 잔액을 확인할 수 없습니다';end if;
 select v_opening::numeric+coalesce(sum(l.signed_amount),0) into v_balance
 from public.settlement_ledger l where l.account_key=v_charge.account_key;
 return jsonb_build_object('charge_id',v_charge.id,'duvet',v_charge.duvet,
  'small',v_charge.small,'large',v_charge.large,'balance',v_balance,
  'signed_amount',v_charge.signed_amount,'extra_amount',v_charge.extra_amount,
  'discount_amount',v_charge.discount_amount,'extra_note',v_charge.extra_note);
end;
$fn$;
revoke execute on function public.settlement_link_shared_room(text,text) from public,anon;
revoke execute on function public.settlement_unlink_shared_room(text) from public,anon;
revoke execute on function public.settlement_set_recurring_discount(text,bigint) from public,anon;
revoke execute on function public.settlement_confirm_charge_adjusted(text,date,uuid[],integer,integer,integer,text,bigint,text) from public,anon;
grant execute on function public.settlement_link_shared_room(text,text) to authenticated;
grant execute on function public.settlement_unlink_shared_room(text) to authenticated;
grant execute on function public.settlement_set_recurring_discount(text,bigint) to authenticated;
grant execute on function public.settlement_confirm_charge_adjusted(text,date,uuid[],integer,integer,integer,text,bigint,text) to authenticated;
