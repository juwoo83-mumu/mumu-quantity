-- Server-side read-only shipping snapshot to owner-only host map.
create or replace function public.sync_settlement_host_map(p_rooms jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare changed integer;
begin
 if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms)<1 or jsonb_array_length(p_rooms)>5000
 then raise exception '배송관리 숙소 목록이 유효하지 않습니다'; end if;
 if exists(select 1 from jsonb_array_elements(p_rooms) as r
   where length(btrim(coalesce(r->>'id','')))<1
   or length(btrim(coalesce(r->>'host_id','')))<1
   or length(coalesce(r->>'host_id',''))>250
   or length(coalesce(r->>'host_name',''))>300)
 then raise exception '호스트 연결 정보가 누락되거나 깁니다'; end if;
 if (select count(distinct r->>'id') from jsonb_array_elements(p_rooms) r) <> jsonb_array_length(p_rooms)
 then raise exception '중복된 숙소 ID가 있습니다'; end if;
 insert into public.settlement_host_map(room_id,host_id,host_name,updated_at)
 select 'dispatch:'||btrim(r->>'id'),btrim(r->>'host_id'),btrim(coalesce(r->>'host_name','')),now()
 from jsonb_array_elements(p_rooms) r
 where exists (select 1 from public.delivery_address_directory d where d.id='dispatch:'||btrim(r->>'id'))
 on conflict(room_id) do update set host_id=excluded.host_id,host_name=excluded.host_name,updated_at=now();
 get diagnostics changed=row_count;
 return changed;
end;
$fn$;
revoke all on function public.sync_settlement_host_map(jsonb) from public,anon,authenticated;
grant execute on function public.sync_settlement_host_map(jsonb) to service_role;
