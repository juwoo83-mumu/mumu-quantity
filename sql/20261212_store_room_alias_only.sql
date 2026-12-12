-- New work entries store only 숙소별칭; existing entries remain unchanged.
-- Delivery management stores the canonical room ID, alias and optional physical address.
create or replace function public.sync_delivery_address_directory(p_rooms jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare v_total integer;
begin
 if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms)=0 or jsonb_array_length(p_rooms)>5000 then
   raise exception '배송 숙소 별칭 목록이 비어 있거나 올바르지 않습니다';
 end if;
 if exists (
   select 1 from jsonb_array_elements(p_rooms) r
   where length(btrim(coalesce(r->>'id','')))<1
      or length(btrim(coalesce(r->>'name','')))<1
      or length(coalesce(r->>'address',''))>500
      or length(coalesce(r->>'name',''))>300
 ) then raise exception '배송 숙소 별칭 또는 ID가 없는 숙소가 있습니다'; end if;
 if (select count(distinct btrim(r->>'id')) from jsonb_array_elements(p_rooms) r)
    <> jsonb_array_length(p_rooms) then
   raise exception '배송 주소록에 중복된 숙소 ID가 있습니다';
 end if;
 with imported as (
   select 'dispatch:'||btrim(r->>'id') as room_id,
      left(btrim(coalesce(r->>'address','')),500) as building,
      left(btrim(r->>'name'),300) as room_alias,
      coalesce((r->>'active')::boolean,false) as is_active
   from jsonb_array_elements(p_rooms) r
 )
 insert into public.delivery_address_directory(
  id,source,alias,building_address,room_name,display_address,active,synced_at)
 select room_id,'dispatch',room_alias,building,room_alias,room_alias,is_active,now()
 from imported
 on conflict (id) do update set
  alias=excluded.alias,
  building_address=excluded.building_address,
  room_name=excluded.room_name,
  display_address=excluded.display_address,
  active=excluded.active,
  synced_at=now();
 update public.delivery_address_directory d set active=false,synced_at=now()
 where d.source='dispatch' and not exists(
   select 1 from jsonb_array_elements(p_rooms) r where d.id='dispatch:'||btrim(r->>'id')
 );
 insert into public.delivery_address_sync_state(id,last_success_at) values(1,now())
 on conflict(id) do update set last_success_at=excluded.last_success_at;
 select count(*) into v_total from public.delivery_address_directory
 where source='dispatch' and active=true;
 return v_total;
end;
$fn$;
revoke all on function public.sync_delivery_address_directory(jsonb) from public,anon,authenticated;
grant execute on function public.sync_delivery_address_directory(jsonb) to service_role;

-- Existing special shorthand aliases are stored as the shorthand itself.
update public.delivery_address_directory
 set display_address=alias
 where source='special' and alias is not null and btrim(alias)<>'';

-- With alias-only records, ambiguous names MUST NOT resolve arbitrarily on edit.
create or replace function public.enforce_delivery_address_directory()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare room public.delivery_address_directory%rowtype;
declare confusing_count integer;
declare key text;
begin
 if TG_OP='UPDATE' then
  if new.address is not distinct from old.address
     and new.delivery_address_id is not distinct from old.delivery_address_id then
   return new;
  end if;
  if new.address is distinct from old.address
     and new.delivery_address_id is not distinct from old.delivery_address_id then
   select count(*) into confusing_count from public.delivery_address_directory
    where display_address=new.address and active=true;
   if confusing_count<>1 then
     raise exception '동일 별칭 또는 등록되지 않은 숙소입니다. 고유 숙소를 선택해 주세요';
   end if;
   select * into room from public.delivery_address_directory
    where display_address=new.address and active=true;
   new.delivery_address_id=room.id;
  end if;
 end if;
 if new.delivery_address_id is null then
  raise exception '배송 숙소별칭 목록에서 숙소를 선택해 주세요';
 end if;
 select * into room from public.delivery_address_directory
  where id=new.delivery_address_id and active=true;
 if not found then raise exception '배송 숙소별칭 목록에 없는 숙소입니다'; end if;
 if room.source='dispatch' and room.synced_at<now()-interval '30 minutes' then
  raise exception '숙소별칭 목록 동기화가 오래되었습니다. 주소록을 새로고침해 주세요';
 end if;
 if TG_OP='INSERT' then
  key:=public.delivery_building_key(room.building_address,room.room_name);
  select count(*) into confusing_count from public.delivery_address_directory d
  where d.active=true and d.id<>room.id and
   (
     (key<>'' and public.delivery_building_key(d.building_address,d.room_name)=key)
     or (room.building_address='' and d.building_address='')
     or d.display_address=room.display_address
   );
  if (confusing_count>0 or room.building_address='') and not new.delivery_room_confirmed then
   raise exception '같은 건물·중복 별칭·배송주소 미등록 숙소는 재확인 후 등록해 주세요';
  end if;
 end if;
 new.address=room.display_address;
 return new;
end;
$fn$;
revoke all on function public.enforce_delivery_address_directory() from public,anon,authenticated;

comment on column public.entries.address is 'Original historical text retained; new entries store the lodging alias only. Stable identity is entries.delivery_address_id.';
