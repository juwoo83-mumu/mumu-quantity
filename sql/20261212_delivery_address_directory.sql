-- Run only against the QUANTITY STAGING Supabase project first.
-- Keeps all existing entries intact; enforces canonical room IDs for NEW entries.
create table if not exists public.delivery_address_directory (
 id text primary key,
 source text not null check (source in ('dispatch','special')),
 alias text,
 building_address text not null,
 room_name text not null,
 display_address text not null,
 active boolean not null default true,
 synced_at timestamptz not null default now()
);
create index if not exists delivery_address_active_idx on public.delivery_address_directory(active,building_address);
alter table public.delivery_address_directory enable row level security;
revoke all on public.delivery_address_directory from public,anon,authenticated;
grant select on public.delivery_address_directory to authenticated;
drop policy if exists delivery_directory_read on public.delivery_address_directory;
create policy delivery_directory_read on public.delivery_address_directory
 for select to authenticated using ((select public.is_approved()));

create table if not exists public.delivery_address_sync_state (
 id integer primary key check(id=1),
 last_success_at timestamptz
);
alter table public.delivery_address_sync_state enable row level security;
revoke all on public.delivery_address_sync_state from public,anon,authenticated;

-- Six explicit exceptions; never add other addresses through the employee form.
insert into public.delivery_address_directory(id,source,alias,building_address,room_name,display_address,active,synced_at)
values
 ('special:1f','special','1f','서울 용산구 이태원로16길 45','1F','서울 용산구 이태원로16길 45 · 1F',true,now()),
 ('special:2f','special','2f','서울 용산구 이태원로16길 45','2F','서울 용산구 이태원로16길 45 · 2F',true,now()),
 ('special:3f','special','3f','서울 용산구 이태원로16길 45','3F','서울 용산구 이태원로16길 45 · 3F',true,now()),
 ('special:5f','special','5f','서울 용산구 보광로59길 36','5F','서울 용산구 보광로59길 36 · 5F',true,now()),
 ('special:6f','special','6f','서울 용산구 보광로59길 36','6F','서울 용산구 보광로59길 36 · 6F',true,now()),
 ('special:sk','special','sk','SK','SK','SK',true,now())
on conflict(id) do update set alias=excluded.alias,building_address=excluded.building_address,
 room_name=excluded.room_name,display_address=excluded.display_address,active=true;

-- Only the server-side service_role may call this atomic full-snapshot synchronizer.
create or replace function public.sync_delivery_address_directory(p_rooms jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare v_total integer;
begin
 if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms)=0 or jsonb_array_length(p_rooms)>5000 then
  raise exception '배송 주소록 응답이 비어 있거나 올바르지 않습니다';
 end if;
 if exists (
  select 1 from jsonb_array_elements(p_rooms) r
  where length(btrim(coalesce(r->>'id','')))<1 or length(btrim(coalesce(r->>'address','')))<2
 ) then raise exception '배송 주소록에 필수 정보가 없는 숙소가 있습니다'; end if;
 if (select count(distinct btrim(r->>'id')) from jsonb_array_elements(p_rooms) r)
    <> jsonb_array_length(p_rooms) then
  raise exception '배송 주소록에 중복 숙소 ID가 있습니다';
 end if;
 with imported as (
  select 'dispatch:'||btrim(r->>'id') as room_id,
         left(btrim(r->>'address'),500) as building,
         left(btrim(coalesce(r->>'name','')),300) as room,
         coalesce((r->>'active')::boolean,false) as is_active
  from jsonb_array_elements(p_rooms) as r
 ), labeled as (
  select *,
   count(*) over(partition by building,room) as duplicate_name_count
  from imported
 )
 insert into public.delivery_address_directory(id,source,alias,building_address,room_name,display_address,active,synced_at)
 select room_id,'dispatch',null,building,room,
   building||case when room<>'' then ' · '||room else '' end||
   case when duplicate_name_count>1 then ' · 숙소ID '||right(room_id,6) else '' end,
   is_active,now()
 from labeled
 on conflict (id) do update
 set building_address=excluded.building_address,
     room_name=excluded.room_name,display_address=excluded.display_address,
     active=excluded.active,synced_at=now();
 update public.delivery_address_directory d set active=false,synced_at=now()
 where d.source='dispatch' and not exists (
  select 1 from jsonb_array_elements(p_rooms) r where d.id='dispatch:'||btrim(r->>'id')
 );
 insert into public.delivery_address_sync_state(id,last_success_at) values(1,now())
 on conflict(id) do update set last_success_at=excluded.last_success_at;
 select count(*) into v_total from public.delivery_address_directory where source='dispatch' and active=true;
 return v_total;
end;
$fn$;
revoke all on function public.sync_delivery_address_directory(jsonb) from public,anon,authenticated;
grant execute on function public.sync_delivery_address_directory(jsonb) to service_role;

alter table public.entries add column if not exists delivery_address_id text
 references public.delivery_address_directory(id);
alter table public.entries add column if not exists delivery_room_confirmed boolean not null default false;
create index if not exists entries_delivery_address_idx on public.entries(delivery_address_id);

-- Normalize building identity without treating units or room names as interchangeable.
-- A single road address may contain 3층/4층, 401호/501호, or 바람채/햇살채.
create or replace function public.delivery_building_key(p_address text,p_room_name text default '')
returns text language plpgsql immutable security invoker set search_path='' as $fn$
declare
 v text:=lower(btrim(coalesce(p_address,'')));
 title text:=lower(btrim(coalesce(p_room_name,'')));
 previous text;
begin
 v:=replace(replace(v,'서울특별시','서울'),'서울시','서울');
 if title ~ '^[가-힣a-z]{2,12}
-- Existing historical rows are not touched; quantity-only edits keep their old address.
create or replace function public.enforce_delivery_address_directory()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare room public.delivery_address_directory%rowtype;
declare sibling_count integer;
begin
 if TG_OP='UPDATE' then
  if new.address is not distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   return new;
  end if;
  if new.address is distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   select * into room from public.delivery_address_directory
   where display_address=new.address and active=true
   order by id limit 1;
   if not found then raise exception '주소 변경 시 배송 주소록의 숙소를 선택해 주세요'; end if;
   new.delivery_address_id=room.id;
  end if;
 end if;
 if new.delivery_address_id is null then
  raise exception '배송 주소록에 등록된 숙소를 선택해야 작업을 등록할 수 있습니다';
 end if;
 select * into room from public.delivery_address_directory
 where id=new.delivery_address_id and active=true;
 if not found then raise exception '배송 주소록에 없는 숙소는 등록할 수 없습니다'; end if;
 if room.source='dispatch' and room.synced_at < now()-interval '30 minutes' then
  raise exception '배송 주소록 동기화가 오래되었습니다. 주소록을 새로고침해 주세요';
 end if;
 if TG_OP='INSERT' then
  select count(*) into sibling_count from public.delivery_address_directory d
  where d.active=true and public.delivery_building_key(d.building_address,d.room_name)
          =public.delivery_building_key(room.building_address,room.room_name);
  if sibling_count>1 and not new.delivery_room_confirmed then
    raise exception '동일 건물에 여러 숙소가 있습니다. 호실 재확인 후 등록해 주세요';
  end if;
 end if;
 new.address=room.display_address;
 return new;
end;
$fn$;
revoke all on function public.enforce_delivery_address_directory() from public,anon,authenticated;
drop trigger if exists validate_delivery_entry_insert on public.entries;
create trigger validate_delivery_entry_insert before insert on public.entries
for each row execute function public.enforce_delivery_address_directory();
drop trigger if exists validate_delivery_entry_update on public.entries;
create trigger validate_delivery_entry_update before update of address,delivery_address_id on public.entries
for each row execute function public.enforce_delivery_address_directory();

comment on table public.delivery_address_directory is 'Read-only mirrored delivery rooms plus explicit special aliases.';
comment on column public.entries.delivery_address_id is 'Stable delivery room ID; historical entries may be NULL.';

   and char_length(v)>char_length(title)
   and right(v,char_length(title))=title
   and substring(v from char_length(v)-char_length(title) for 1) ~ '[[:space:],·#]'
 then
   v:=rtrim(left(v,char_length(v)-char_length(title)),' ,·#');
 end if;
 loop
  previous:=v;
  v:=regexp_replace(v,'([[:space:],·#]+((지하|b)[[:space:]]*[0-9]{1,4}[[:space:]]*(층|호)|[0-9]{1,4}[[:space:]]*(층|호)|[0-9]{1,2}[[:space:]]*f))[[:space:]]*
-- Existing historical rows are not touched; quantity-only edits keep their old address.
create or replace function public.enforce_delivery_address_directory()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare room public.delivery_address_directory%rowtype;
declare sibling_count integer;
begin
 if TG_OP='UPDATE' then
  if new.address is not distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   return new;
  end if;
  if new.address is distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   select * into room from public.delivery_address_directory
   where display_address=new.address and active=true
   order by id limit 1;
   if not found then raise exception '주소 변경 시 배송 주소록의 숙소를 선택해 주세요'; end if;
   new.delivery_address_id=room.id;
  end if;
 end if;
 if new.delivery_address_id is null then
  raise exception '배송 주소록에 등록된 숙소를 선택해야 작업을 등록할 수 있습니다';
 end if;
 select * into room from public.delivery_address_directory
 where id=new.delivery_address_id and active=true;
 if not found then raise exception '배송 주소록에 없는 숙소는 등록할 수 없습니다'; end if;
 if room.source='dispatch' and room.synced_at < now()-interval '30 minutes' then
  raise exception '배송 주소록 동기화가 오래되었습니다. 주소록을 새로고침해 주세요';
 end if;
 if TG_OP='INSERT' then
  select count(*) into sibling_count from public.delivery_address_directory d
  where d.active=true and regexp_replace(replace(replace(lower(d.building_address),'서울특별시','서울'),'서울시','서울'),'[^가-힣a-z0-9]','','g')
          =regexp_replace(replace(replace(lower(room.building_address),'서울특별시','서울'),'서울시','서울'),'[^가-힣a-z0-9]','','g');
  if sibling_count>1 and not new.delivery_room_confirmed then
    raise exception '동일 건물에 여러 숙소가 있습니다. 호실 재확인 후 등록해 주세요';
  end if;
 end if;
 new.address=room.display_address;
 return new;
end;
$fn$;
revoke all on function public.enforce_delivery_address_directory() from public,anon,authenticated;
drop trigger if exists validate_delivery_entry_insert on public.entries;
create trigger validate_delivery_entry_insert before insert on public.entries
for each row execute function public.enforce_delivery_address_directory();
drop trigger if exists validate_delivery_entry_update on public.entries;
create trigger validate_delivery_entry_update before update of address,delivery_address_id on public.entries
for each row execute function public.enforce_delivery_address_directory();

comment on table public.delivery_address_directory is 'Read-only mirrored delivery rooms plus explicit special aliases.';
comment on column public.entries.delivery_address_id is 'Stable delivery room ID; historical entries may be NULL.';
,'','i');
  exit when v=previous;
 end loop;
 return regexp_replace(v,'[^가-힣a-z0-9]','','g');
end;
$fn$;
revoke all on function public.delivery_building_key(text,text) from public,anon,authenticated;
grant execute on function public.delivery_building_key(text,text) to authenticated;

-- Enforce at the DB layer: browser-side validation cannot be bypassed with direct inserts.
-- Existing historical rows are not touched; quantity-only edits keep their old address.
create or replace function public.enforce_delivery_address_directory()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare room public.delivery_address_directory%rowtype;
declare sibling_count integer;
begin
 if TG_OP='UPDATE' then
  if new.address is not distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   return new;
  end if;
  if new.address is distinct from old.address and
     new.delivery_address_id is not distinct from old.delivery_address_id then
   select * into room from public.delivery_address_directory
   where display_address=new.address and active=true
   order by id limit 1;
   if not found then raise exception '주소 변경 시 배송 주소록의 숙소를 선택해 주세요'; end if;
   new.delivery_address_id=room.id;
  end if;
 end if;
 if new.delivery_address_id is null then
  raise exception '배송 주소록에 등록된 숙소를 선택해야 작업을 등록할 수 있습니다';
 end if;
 select * into room from public.delivery_address_directory
 where id=new.delivery_address_id and active=true;
 if not found then raise exception '배송 주소록에 없는 숙소는 등록할 수 없습니다'; end if;
 if room.source='dispatch' and room.synced_at < now()-interval '30 minutes' then
  raise exception '배송 주소록 동기화가 오래되었습니다. 주소록을 새로고침해 주세요';
 end if;
 if TG_OP='INSERT' then
  select count(*) into sibling_count from public.delivery_address_directory d
  where d.active=true and regexp_replace(replace(replace(lower(d.building_address),'서울특별시','서울'),'서울시','서울'),'[^가-힣a-z0-9]','','g')
          =regexp_replace(replace(replace(lower(room.building_address),'서울특별시','서울'),'서울시','서울'),'[^가-힣a-z0-9]','','g');
  if sibling_count>1 and not new.delivery_room_confirmed then
    raise exception '동일 건물에 여러 숙소가 있습니다. 호실 재확인 후 등록해 주세요';
  end if;
 end if;
 new.address=room.display_address;
 return new;
end;
$fn$;
revoke all on function public.enforce_delivery_address_directory() from public,anon,authenticated;
drop trigger if exists validate_delivery_entry_insert on public.entries;
create trigger validate_delivery_entry_insert before insert on public.entries
for each row execute function public.enforce_delivery_address_directory();
drop trigger if exists validate_delivery_entry_update on public.entries;
create trigger validate_delivery_entry_update before update of address,delivery_address_id on public.entries
for each row execute function public.enforce_delivery_address_directory();

comment on table public.delivery_address_directory is 'Read-only mirrored delivery rooms plus explicit special aliases.';
comment on column public.entries.delivery_address_id is 'Stable delivery room ID; historical entries may be NULL.';
