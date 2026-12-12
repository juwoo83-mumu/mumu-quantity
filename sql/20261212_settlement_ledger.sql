-- MuMu Bedding settlement ledger: additive; apply to staging before production.
-- Deposits are liabilities, not service sales. Never overwrite balances after initialization.
-- Host names stay in an owner-only relation, never in staff-readable address directory.
create table if not exists public.settlement_host_map (
 room_id text primary key references public.delivery_address_directory(id),
 host_id text not null,
 host_name text not null default '',
 updated_at timestamptz not null default now()
);
alter table public.settlement_host_map enable row level security;
revoke all on public.settlement_host_map from public,anon,authenticated;
grant select on public.settlement_host_map to authenticated;
grant select,insert,update on public.settlement_host_map to service_role;
drop policy if exists owner_read_settlement_hosts on public.settlement_host_map;
create policy owner_read_settlement_hosts on public.settlement_host_map
 for select to authenticated using ((select public.is_owner()));

create table if not exists public.settlement_room_modes (
 room_id text primary key references public.delivery_address_directory(id),
 separate_balance boolean not null default false,
 updated_by uuid references public.profiles(id),
 updated_at timestamptz not null default now()
);
create table if not exists public.settlement_accounts (
 account_key text primary key check (account_key ~ '^(host|room):[^ ]+$'),
 account_label text not null,
 host_id text,
 room_id text,
 opening_balance bigint,
 revenue_category text not null default 'unclassified' check (revenue_category in ('unclassified','airbnb','sk','personal','other')),
 opened_by uuid references public.profiles(id),
 opened_at timestamptz,
 created_at timestamptz not null default now(),
 constraint opened_complete check ((opening_balance is null and opened_at is null) or
 (opening_balance is not null and opened_at is not null))
);
create table if not exists public.settlement_completed_rooms (
 delivery_date date not null,
 room_id text not null references public.delivery_address_directory(id),
 completed boolean not null,
 source_stop_key text,
 synced_at timestamptz not null default now(),
 primary key(delivery_date,room_id)
);
create table if not exists public.settlement_ledger (
 id uuid primary key default gen_random_uuid(),
 account_key text not null references public.settlement_accounts(account_key),
 entry_type text not null check (entry_type in ('charge','topup','correction','refund')),
 signed_amount bigint not null check(signed_amount<>0),
 delivery_date date,
 source_room_id text references public.delivery_address_directory(id),
 duvet integer check(duvet>=0),
 small integer check(small>=0),
 large integer check(large>=0),
 note text not null default '',
 revenue_category text not null default 'unclassified' check(revenue_category in ('unclassified','airbnb','sk','personal','other')),
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 check (
  (entry_type='charge' and signed_amount<0 and delivery_date is not null and source_room_id is not null
    and duvet is not null and small is not null and large is not null)
  or (entry_type='topup' and signed_amount>0 and delivery_date is null)
  or (entry_type='correction' and delivery_date is null)
  or (entry_type='refund' and signed_amount>0 and delivery_date is not null and source_room_id is not null)
 )
);
alter table public.settlement_ledger add column if not exists reversal_of uuid references public.settlement_ledger(id);
create unique index if not exists settlement_single_refund on public.settlement_ledger(reversal_of)
 where entry_type='refund';
create unique index if not exists settlement_one_charge_per_room_day
 on public.settlement_ledger(delivery_date,source_room_id) where entry_type='charge';
create index if not exists settlement_ledger_account_date on public.settlement_ledger(account_key,created_at desc);
create table if not exists public.settlement_charge_entries (
 entry_id uuid primary key references public.entries(id),
 charge_id uuid not null references public.settlement_ledger(id)
);
create index if not exists settlement_charge_entries_charge_idx on public.settlement_charge_entries(charge_id);
-- All accounting data can be read only by an approved owner.
alter table public.settlement_room_modes enable row level security;
alter table public.settlement_accounts enable row level security;
alter table public.settlement_completed_rooms enable row level security;
alter table public.settlement_ledger enable row level security;
alter table public.settlement_charge_entries enable row level security;
revoke all on public.settlement_room_modes,public.settlement_accounts,
 public.settlement_completed_rooms,public.settlement_ledger,public.settlement_charge_entries
 from public,anon,authenticated;
grant select on public.settlement_room_modes,public.settlement_accounts,
 public.settlement_completed_rooms,public.settlement_ledger,public.settlement_charge_entries
 to authenticated;
grant select,insert,update on public.settlement_completed_rooms to service_role;
drop policy if exists owner_read_room_modes on public.settlement_room_modes;
create policy owner_read_room_modes on public.settlement_room_modes for select to authenticated using ((select public.is_owner()));
drop policy if exists owner_read_accounts on public.settlement_accounts;
create policy owner_read_accounts on public.settlement_accounts for select to authenticated using ((select public.is_owner()));
drop policy if exists owner_read_completed on public.settlement_completed_rooms;
create policy owner_read_completed on public.settlement_completed_rooms for select to authenticated using ((select public.is_owner()));
drop policy if exists owner_read_ledger on public.settlement_ledger;
create policy owner_read_ledger on public.settlement_ledger for select to authenticated using ((select public.is_owner()));
drop policy if exists owner_read_charge_entries on public.settlement_charge_entries;
create policy owner_read_charge_entries on public.settlement_charge_entries for select to authenticated using ((select public.is_owner()));

create or replace view public.settlement_balances
with (security_invoker=true) as
 select a.account_key,a.account_label,a.host_id,a.room_id,a.opening_balance,
   a.revenue_category,a.created_at,a.opened_at,
   case when a.opening_balance is null then null
        else a.opening_balance+coalesce(sum(l.signed_amount),0) end as balance,
   count(l.id) as transaction_count
 from public.settlement_accounts a left join public.settlement_ledger l on l.account_key=a.account_key
 group by a.account_key;
grant select on public.settlement_balances to authenticated;

-- Return the *current* account key. Storing room ID separately preserves identity even for duplicate aliases.
create or replace function public.settlement_account_for_room(p_room_id text)
returns text language plpgsql stable security invoker set search_path='' as $fn$
declare r public.delivery_address_directory%rowtype;
declare is_separate boolean;
declare host text;
begin
 select * into r from public.delivery_address_directory where id=p_room_id and active=true;
 if not found then raise exception '배송 숙소별칭 목록에 없는 숙소입니다'; end if;
 select separate_balance into is_separate from public.settlement_room_modes where room_id=p_room_id;
 select host_id into host from public.settlement_host_map where room_id=p_room_id;
 if coalesce(is_separate,false) or coalesce(btrim(host),'')='' then
  return 'room:'||p_room_id;
 end if;
 return 'host:'||host;
end;
$fn$;
revoke all on function public.settlement_account_for_room(text) from public,anon;
grant execute on function public.settlement_account_for_room(text) to authenticated,service_role;

create or replace function public.settlement_set_room_scope(p_room_id text,p_separate boolean)
returns text language plpgsql security definer set search_path='' as $fn$
declare r public.delivery_address_directory%rowtype;
declare old_key text;
declare new_key text;
declare host text;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 select * into r from public.delivery_address_directory where id=p_room_id and active;
 if not found then raise exception '등록된 숙소를 선택해 주세요'; end if;
 old_key:=public.settlement_account_for_room(p_room_id);
 select host_id into host from public.settlement_host_map where room_id=p_room_id;
 new_key:=case when p_separate or coalesce(host,'')='' then 'room:'||p_room_id else 'host:'||host end;
 if old_key<>new_key and exists(
  select 1 from public.settlement_ledger where source_room_id=p_room_id and entry_type in ('charge','refund')
 ) then raise exception '이미 정산된 숙소입니다. 잔액 이관을 먼저 처리해야 계정을 분리·통합할 수 있습니다'; end if;
 insert into public.settlement_room_modes(room_id,separate_balance,updated_by)
 values(p_room_id,p_separate,auth.uid()) on conflict(room_id) do update
 set separate_balance=excluded.separate_balance,updated_by=excluded.updated_by,updated_at=now();
 return new_key;
end;
$fn$;

create or replace function public.settlement_initialize(p_room_id text,p_balance bigint)
returns text language plpgsql security definer set search_path='' as $fn$
declare r public.delivery_address_directory%rowtype;
declare key text;
declare v public.settlement_accounts%rowtype;
declare host text;
declare host_label text;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if p_balance is null or abs(p_balance)>100000000000 then raise exception '초기 잔액 금액을 확인해 주세요'; end if;
 select * into r from public.delivery_address_directory where id=p_room_id and active;
 if not found then raise exception '등록된 숙소를 선택해 주세요'; end if;
 key:=public.settlement_account_for_room(p_room_id);
 select m.host_id,m.host_name into host,host_label from public.settlement_host_map m where m.room_id=p_room_id;
 insert into public.settlement_accounts(account_key,account_label,host_id,room_id,revenue_category)
 values(key,case when left(key,5)='host:' then coalesce(nullif(host_label,''),r.room_name) else r.room_name end,
        host,case when left(key,5)='room:' then p_room_id else null end,
        case when lower(r.room_name)='sk' then 'sk' else 'unclassified' end)
 on conflict(account_key) do nothing;
 select * into v from public.settlement_accounts where account_key=key for update;
 if v.opening_balance is not null then raise exception '초기 잔액은 이미 등록됐습니다. 추가 충전 또는 잔액 조정을 사용하세요'; end if;
 update public.settlement_accounts set opening_balance=p_balance,opened_at=now(),opened_by=auth.uid()
 where account_key=key;
 return key;
end;
$fn$;

create or replace function public.settlement_add_funds(p_room_id text,p_amount bigint,p_note text default '')
returns uuid language plpgsql security definer set search_path='' as $fn$
declare key text;id uuid;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if p_amount is null or p_amount<=0 or p_amount>100000000000 then raise exception '충전금은 0원보다 커야 합니다'; end if;
 key:=public.settlement_account_for_room(p_room_id);
 perform 1 from public.settlement_accounts where account_key=key and opening_balance is not null for update;
 if not found then raise exception '먼저 초기 잔액을 등록해 주세요'; end if;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,note,created_by)
 values(key,'topup',p_amount,left(btrim(coalesce(p_note,'')),500),auth.uid()) returning settlement_ledger.id into id;
 return id;
end;
$fn$;

create or replace function public.settlement_adjust(p_room_id text,p_signed_amount bigint,p_note text)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare key text;id uuid;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if p_signed_amount is null or p_signed_amount=0 or abs(p_signed_amount)>100000000000
    or length(btrim(coalesce(p_note,'')))<4 then raise exception '조정 금액과 사유를 입력해 주세요'; end if;
 key:=public.settlement_account_for_room(p_room_id);
 perform 1 from public.settlement_accounts where account_key=key and opening_balance is not null for update;
 if not found then raise exception '초기 잔액을 먼저 등록해 주세요'; end if;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,note,created_by)
 values(key,'correction',p_signed_amount,left(btrim(p_note),500),auth.uid()) returning settlement_ledger.id into id;
 return id;
end;
$fn$;
-- Used exclusively by the private server after authenticating and confirming dispatch completion.
create or replace function public.settlement_sync_completed(p_day date,p_room_ids text[],p_stop_keys jsonb default '{}'::jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare v_room_id text;
begin
 if p_day is null or p_day> (now() at time zone 'Asia/Seoul')::date+1 or p_day< (now() at time zone 'Asia/Seoul')::date-60 then raise exception '조회 날짜를 확인해 주세요';end if;
 if array_length(p_room_ids,1)>1000 then raise exception '완료 숙소 목록이 너무 깁니다';end if;
 update public.settlement_completed_rooms set completed=false,synced_at=now()
 where delivery_date=p_day;
 foreach v_room_id in array coalesce(p_room_ids,array[]::text[]) loop
  if not exists(select 1 from public.delivery_address_directory where id=v_room_id and active) then continue; end if;
  insert into public.settlement_completed_rooms(delivery_date,room_id,completed,source_stop_key,synced_at)
  values(p_day,v_room_id,true,left(coalesce(p_stop_keys->>v_room_id,''),200),now()) on conflict(delivery_date,room_id)
  do update set completed=true,source_stop_key=excluded.source_stop_key,synced_at=now();
 end loop;
 return (select count(*) from public.settlement_completed_rooms where delivery_date=p_day and completed);
end;
$fn$;
revoke all on function public.settlement_sync_completed(date,text[],jsonb) from public,anon,authenticated;
grant execute on function public.settlement_sync_completed(date,text[],jsonb) to service_role;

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
 if p_day is null or p_day>(now() at time zone 'Asia/Seoul')::date then raise exception '배송완료 날짜를 확인해 주세요';end if;
 if not exists(select 1 from public.settlement_completed_rooms
   where delivery_date=p_day and room_id=p_room_id and completed and synced_at>now()-interval '30 minutes')
 then raise exception '배송완료가 확인되지 않았습니다. 배송완료 목록을 새로고침해 주세요'; end if;
 if array_length(p_entry_ids,1)>100 then raise exception '작업 기록을 너무 많이 선택했습니다';end if;
 key:=public.settlement_account_for_room(p_room_id);
 select revenue_category into cat from public.settlement_accounts
 where account_key=key and opening_balance is not null for update;
 if not found then raise exception '이 고객의 초기 잔액부터 등록해 주세요';end if;
 if cat='unclassified' then raise exception '청구 전에 에어비앤비·SK·개인·기타 중 수익 분류를 선택해 주세요';end if;
 if exists(select 1 from public.settlement_ledger where source_room_id=p_room_id and delivery_date=p_day and entry_type='charge')
 then raise exception '해당 숙소의 배송일 청구가 이미 확정되었습니다';end if;
 source_count:=coalesce(array_length(p_entry_ids,1),0);
 if source_count>0 then
  if (select count(distinct x) from unnest(p_entry_ids) x)<>source_count then raise exception '중복 작업 내역을 선택했습니다';end if;
  if exists(select 1 from public.settlement_charge_entries where entry_id=any(p_entry_ids)) then raise exception '이미 청구에 사용된 수량 기록입니다';end if;
  select count(*),coalesce(sum(duvet),0),coalesce(sum(small),0),coalesce(sum(large),0)
   into typed_count,v_duvet,v_small,v_large from public.entries
   where id=any(p_entry_ids) and delivery_address_id=p_room_id;
  if typed_count<>source_count then raise exception '선택한 수량 기록의 숙소 ID가 일치하지 않습니다';end if;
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
 return new_id;
end;
$fn$;

-- Category setting is owner-only, with no deletion of old data.
create or replace function public.settlement_set_category(p_room_id text,p_category text)
returns text language plpgsql security definer set search_path='' as $fn$
declare key text;
begin
 if not public.is_owner() then raise exception '사업주 전용 기능입니다'; end if;
 if p_category not in ('airbnb','sk','personal','other') then raise exception '수익 분류를 확인해 주세요';end if;
 key:=public.settlement_account_for_room(p_room_id);
 update public.settlement_accounts set revenue_category=p_category where account_key=key;
 if not found then raise exception '초기 잔액 등록 후 분류를 변경할 수 있습니다';end if;
 return key;
end;
$fn$;
-- Definer functions perform explicit owner checks and have fixed search paths.
revoke execute on function public.settlement_set_room_scope(text,boolean),
 public.settlement_initialize(text,bigint), public.settlement_add_funds(text,bigint,text),
 public.settlement_adjust(text,bigint,text), public.settlement_confirm_charge(text,date,uuid[],integer,integer,integer,text),
 public.settlement_set_category(text,text),public.settlement_refund_charge(uuid,text) from public,anon;
grant execute on function public.settlement_set_room_scope(text,boolean),
 public.settlement_initialize(text,bigint), public.settlement_add_funds(text,bigint,text),
 public.settlement_adjust(text,bigint,text), public.settlement_confirm_charge(text,date,uuid[],integer,integer,integer,text),
 public.settlement_set_category(text,text),public.settlement_refund_charge(uuid,text) to authenticated;
