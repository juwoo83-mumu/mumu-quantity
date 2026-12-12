-- Owner-only receipt endpoint. Returns the posted charge and current account balance.
-- No billing, balance changes or client-side guesses.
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
 select a.opening_balance into v_opening from public.settlement_accounts a
 where a.account_key=v_charge.account_key;
 if v_opening is null then raise exception '초기 잔액을 확인할 수 없습니다'; end if;
 select v_opening::numeric + coalesce(sum(l.signed_amount),0)
 into v_balance from public.settlement_ledger l where l.account_key=v_charge.account_key;
 return jsonb_build_object(
  'charge_id',v_charge.id,'duvet',v_charge.duvet,
  'small',v_charge.small,'large',v_charge.large,
  'balance',v_balance,'signed_amount',v_charge.signed_amount
 );
end;
$fn$;
revoke execute on function public.settlement_get_receipt(text,date) from public,anon;
grant execute on function public.settlement_get_receipt(text,date) to authenticated;
