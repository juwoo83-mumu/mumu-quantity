-- Settlement is exclusively for Airbnb rooms on the dispatch daily delivery list.
-- SK hotel and private-customer revenue are managed outside this ledger workflow.
-- Preserve existing balances, legacy work records and prior ledger classifications.
-- No destructive schema changes or wholesale reclassification.
create or replace function public.settlement_account_for_room(p_room_id text)
returns text language plpgsql stable security invoker set search_path='' as $fn$
declare r public.delivery_address_directory%rowtype;
declare is_separate boolean;
declare host text;
begin
 select * into r from public.delivery_address_directory where id=p_room_id and active=true and source='dispatch';
 if not found then raise exception '에어비앤비 배송 숙소별칭 목록에 없는 숙소입니다'; end if;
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
 select * into r from public.delivery_address_directory where id=p_room_id and active and source='dispatch';
 if not found then raise exception '등록된 숙소를 선택해 주세요'; end if;
 key:=public.settlement_account_for_room(p_room_id);
 select m.host_id,m.host_name into host,host_label from public.settlement_host_map m where m.room_id=p_room_id;
 insert into public.settlement_accounts(account_key,account_label,host_id,room_id,revenue_category)
 values(key,case when left(key,5)='host:' then coalesce(nullif(host_label,''),r.room_name) else r.room_name end,
        host,case when left(key,5)='room:' then p_room_id else null end,
        'airbnb')
 on conflict(account_key) do nothing;
 select * into v from public.settlement_accounts where account_key=key for update;
 if v.opening_balance is not null then raise exception '초기 잔액은 이미 등록됐습니다. 추가 충전 또는 잔액 조정을 사용하세요'; end if;
 update public.settlement_accounts set opening_balance=p_balance,opened_at=now(),opened_by=auth.uid(),revenue_category='airbnb'
 where account_key=key;
 return key;
end;
$fn$;


create or replace function public.settlement_confirm_charge(
 p_room_id text,p_day date,p_entry_ids uuid[] default '{}'::uuid[],
 p_duvet integer default 0,p_small integer default 0,p_large integer default 0,p_note text default ''
)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare key text;id uuid;v_duvet int;v_small int;v_large int;
declare qty int;total bigint;source_count int;typed_count int;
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
 if v_duvet+v_small+v_large<1 then raise exception '청구 수량이 0개입니다';end if;
 total:=(case when v_duvet=0 then 0 when v_duvet=1 then 12000
    else 15000+((v_duvet-2)/2)*7000+((v_duvet-2)%2)*3000 end)
    +v_small*700+v_large*900+case when v_duvet=0 then 4000 else 0 end;
 insert into public.settlement_ledger(account_key,entry_type,signed_amount,delivery_date,source_room_id,
 duvet,small,large,note,revenue_category,created_by)
 values(key,'charge',-total,p_day,p_room_id,v_duvet,v_small,v_large,
 left(btrim(coalesce(p_note,'')),500),'airbnb',auth.uid()) returning settlement_ledger.id into id;
 if source_count>0 then
  insert into public.settlement_charge_entries(entry_id,charge_id)
  select entry_id,id from unnest(p_entry_ids) entry_id;
 end if;
 return id;
end;
$fn$;


-- Retire the category-editing RPC from the client API; keep its definition
-- only for historical compatibility. Categories are now assigned by billing.
revoke execute on function public.settlement_set_category(text,text) from public,anon,authenticated;
