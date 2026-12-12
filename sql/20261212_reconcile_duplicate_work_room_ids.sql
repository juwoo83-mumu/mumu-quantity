-- The quantity app may still hold an old dispatch room ID after that
-- identical room was re-created under a newer dispatch ID (e.g. 401 / 401호).
-- Owner-initiated, auditable re-association to a room on the selected day list.
-- Work counts, amounts, ledger transactions and other lodging IDs are untouched.

create table if not exists public.settlement_work_room_relinks(
 id uuid primary key default gen_random_uuid(),
 entry_id uuid not null references public.entries(id),
 original_room_id text not null,
 corrected_room_id text not null references public.delivery_address_directory(id),
 delivery_date date not null,
 owner_id uuid not null,
 created_at timestamptz not null default now(),
 constraint settlement_relink_changed_room check(original_room_id<>corrected_room_id)
);
create index if not exists settlement_work_room_relinks_entry_idx
 on public.settlement_work_room_relinks(entry_id,created_at desc);
alter table public.settlement_work_room_relinks enable row level security;
revoke all on public.settlement_work_room_relinks from public,anon,authenticated;
grant select on public.settlement_work_room_relinks to authenticated;
grant all on public.settlement_work_room_relinks to service_role;
drop policy if exists owner_read_settlement_work_room_relinks on public.settlement_work_room_relinks;
create policy owner_read_settlement_work_room_relinks on public.settlement_work_room_relinks
 for select to authenticated using((select public.is_owner()));

create or replace function public.settlement_relink_work_entry(
 p_entry_id uuid,p_room_id text,p_day date
)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare v_entry public.entries%rowtype;
declare v_old public.delivery_address_directory%rowtype;
declare v_target public.delivery_address_directory%rowtype;
declare v_old_host text;
declare v_target_host text;
declare v_old_key text;
declare v_target_key text;
declare v_old_building text;
declare v_target_building text;
begin
 if not public.is_owner() then raise exception '대표자만 숙소 연결을 수정할 수 있습니다';end if;
 if p_entry_id is null or p_room_id is null or p_day is null then raise exception '작업내역과 정산일을 확인해 주세요';end if;
 if p_day>(now() at time zone 'Asia/Seoul')::date
 then raise exception '미래 날짜로 작업내역을 이동할 수 없습니다';end if;

 select * into v_entry from public.entries e where e.id=p_entry_id for update;
 if not found then raise exception '해당 작업내역을 찾지 못했습니다';end if;
 if v_entry.delivery_address_id is null or v_entry.delivery_address_id=p_room_id
 then raise exception '기존 숙소 연결 또는 변경할 숙소를 확인해 주세요';end if;
 if (v_entry.created_at at time zone 'Asia/Seoul')::date<>p_day
 then raise exception '작업내역 날짜와 정산 배송일이 다릅니다';end if;
 if exists(select 1 from public.settlement_charge_entries c where c.entry_id=p_entry_id)
 or exists(select 1 from public.settlement_prior_completed_entries c where c.entry_id=p_entry_id)
 then raise exception '이미 청구 또는 정산완료 처리된 작업내역은 이동할 수 없습니다';end if;
 if exists(select 1 from public.settlement_ledger l
  where l.entry_type='charge' and l.delivery_date=p_day
   and l.source_room_id in(v_entry.delivery_address_id,p_room_id))
 then raise exception '이미 확정된 청구가 있는 숙소이므로 숙소 연결을 변경할 수 없습니다';end if;
 if not exists(select 1 from public.settlement_delivery_targets t
  where t.room_id=p_room_id and t.delivery_date=p_day)
 then raise exception '변경할 숙소가 해당 날짜 배송리스트에 없습니다';end if;

 select * into v_old from public.delivery_address_directory d
 where d.id=v_entry.delivery_address_id and d.active and d.source='dispatch';
 select * into v_target from public.delivery_address_directory d
 where d.id=p_room_id and d.active and d.source='dispatch';
 if v_old.id is null or v_target.id is null
 then raise exception '현재 숙소와 변경할 숙소가 모두 활성화돼 있어야 합니다';end if;
 select m.host_name into v_old_host from public.settlement_host_map m where m.room_id=v_old.id;
 select m.host_name into v_target_host from public.settlement_host_map m where m.room_id=v_target.id;
 if coalesce(public.settlement_address_key(v_old_host),'')='' or
    public.settlement_address_key(v_old_host)<>public.settlement_address_key(v_target_host)
 then raise exception '호스트 이름이 일치하지 않습니다. 숙소를 자동 연결하지 않았습니다';end if;

 v_old_key:=regexp_replace(public.settlement_address_key(coalesce(nullif(v_old.alias,''),v_old.room_name)),'호$','');
 v_target_key:=regexp_replace(public.settlement_address_key(coalesce(nullif(v_target.alias,''),v_target.room_name)),'호$','');
 v_old_building:=regexp_replace(public.settlement_address_key(v_old.building_address),'^서울(시|특별시)','서울');
 v_target_building:=regexp_replace(public.settlement_address_key(v_target.building_address),'^서울(시|특별시)','서울');
 if length(v_old_key)<6 or v_old_key<>v_target_key
   or length(v_old_building)<8 or v_old_building<>v_target_building
 then raise exception '주소·호실이 서로 달라 자동 연결하지 않았습니다';end if;

 update public.entries set delivery_address_id=p_room_id where id=p_entry_id;
 insert into public.settlement_work_room_relinks(entry_id,original_room_id,corrected_room_id,delivery_date,owner_id)
 values(p_entry_id,v_old.id,v_target.id,p_day,auth.uid());
 return true;
end;
$fn$;
revoke execute on function public.settlement_relink_work_entry(uuid,text,date) from public,anon;
grant execute on function public.settlement_relink_work_entry(uuid,text,date) to authenticated;
