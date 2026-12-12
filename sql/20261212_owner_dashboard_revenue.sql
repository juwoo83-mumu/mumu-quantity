-- Owner-only, read-only dashboard statistics from posted Airbnb settlement transactions.
-- Service/delivery_date (not entry creation time) determines the reporting period.
-- Original charge: negative signed_amount -> positive service sales.
-- Refund: positive signed_amount -> subtract from service sales for the original service date.
-- Top-ups, opening balance, manual balance corrections, unselected prior work and
-- SK/private clients are never counted. All history stays in settlement_ledger.
create or replace function public.settlement_dashboard_revenue()
returns jsonb
language plpgsql
stable
security definer
set search_path='' as $func$
declare v_today date:=(now() at time zone 'Asia/Seoul')::date;
declare v_month date:=date_trunc('month',v_today::timestamp)::date;
declare v_today_net bigint:=0;
declare v_month_net bigint:=0;
declare v_prev_month_net bigint:=0;
declare v_total_net bigint:=0;
declare v_charge_count bigint:=0;
declare v_refund_count bigint:=0;
declare v_monthly jsonb:='[]'::jsonb;
begin
 if not public.is_owner() then
  raise exception '대표자 전용 매출 통계입니다';
 end if;
 select
  coalesce(sum(-l.signed_amount) filter(where l.delivery_date=v_today),0),
  coalesce(sum(-l.signed_amount) filter(where l.delivery_date>=v_month and l.delivery_date<(v_month+interval '1 month')::date),0),
  coalesce(sum(-l.signed_amount) filter(where l.delivery_date>=(v_month-interval '1 month')::date and l.delivery_date<v_month),0),
  coalesce(sum(-l.signed_amount),0),
  count(*) filter(where l.entry_type='charge'),
  count(*) filter(where l.entry_type='refund')
 into v_today_net,v_month_net,v_prev_month_net,v_total_net,v_charge_count,v_refund_count
 from public.settlement_ledger l
 where l.entry_type in ('charge','refund')
   and l.revenue_category='airbnb';

 select coalesce(jsonb_agg(
  jsonb_build_object('month',to_char(m.month_start,'YYYY-MM'),
    'net_revenue',m.net_revenue,'charges',m.charges,'refunds',m.refunds)
  order by m.month_start),'[]'::jsonb)
 into v_monthly
 from (
  select g.month_start::date as month_start,
   coalesce(sum(-l.signed_amount),0)::bigint as net_revenue,
   count(l.id) filter(where l.entry_type='charge') as charges,
   count(l.id) filter(where l.entry_type='refund') as refunds
  from generate_series(
    (v_month-interval '11 months')::timestamp,v_month::timestamp,interval '1 month'
   ) as g(month_start)
  left join public.settlement_ledger l
    on l.delivery_date>=g.month_start::date
   and l.delivery_date<(g.month_start+interval '1 month')::date
   and l.entry_type in ('charge','refund')
   and l.revenue_category='airbnb'
  group by g.month_start
 ) m;

 return jsonb_build_object(
  'as_of',v_today,
  'today_net',v_today_net,
  'month_net',v_month_net,
  'previous_month_net',v_prev_month_net,
  'total_net',v_total_net,
  'charge_count',v_charge_count,
  'refund_count',v_refund_count,
  'monthly',v_monthly
 );
end;
$func$;
revoke execute on function public.settlement_dashboard_revenue() from public,anon;
grant execute on function public.settlement_dashboard_revenue() to authenticated;
