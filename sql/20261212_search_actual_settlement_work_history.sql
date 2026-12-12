-- Search the actual work-entry history independently of daily dispatch snapshots.
-- Read-only and owner-only. Normalizes spaces, punctuation and case like room search.
create or replace function public.settlement_search_work_entries(
 p_query text, p_limit integer default 120
)
returns table(
 id uuid,
 address text,
 duvet integer,
 small integer,
 large integer,
 created_at timestamptz,
 delivery_address_id text
)
language plpgsql
stable
security definer
set search_path=''
as $fn$
declare v_query text;
begin
 if not public.is_owner() then
  raise exception '대표자 전용 작업내역 검색입니다';
 end if;
 v_query:=public.settlement_address_key(p_query);
 if length(v_query)<2 then return; end if;
 return query
 select e.id,e.address,e.duvet,e.small,e.large,e.created_at,e.delivery_address_id
 from public.entries e
 where public.settlement_address_key(e.address) like '%'||v_query||'%'
 order by e.created_at desc,e.id desc
 limit least(greatest(coalesce(p_limit,120),1),200);
end;
$fn$;

revoke execute on function public.settlement_search_work_entries(text,integer)
 from public,anon;
grant execute on function public.settlement_search_work_entries(text,integer)
 to authenticated;
