-- 12 — Khoản chi, số quỹ còn lại, export và import quỹ.
--
-- Chỉ thêm bảng và hàm mới, không đổi dữ liệu đang có. App cũ vẫn chạy bình thường sau file
-- này, còn app mới cần nó để mở trang Đóng quỹ: chạy file này TRƯỚC khi merge code.
--
-- Chạy sau file 11, và chạy lại mỗi khi chạy lại file 04 (file đó xóa quyền xem và ghi khoản
-- chi) hoặc 05 (file đó thu hồi quyền trên mọi bảng và hàm). Chạy lại nhiều lần không sao.
-- Xem supabase/README.md. Xem nhật ký:
--   select * from private.expense_logs order by changed_at desc;

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regprocedure('public.get_image_folder(text, uuid)') is null
     or to_regprocedure('private.set_contribution_paid()') is null
     or not (select relrowsecurity from pg_class where oid = 'public.contribution_transactions'::regclass) then
    raise exception 'Chưa chạy file 04, 05, 09, 10 và 11, hoặc RLS đang tắt. Đã hủy.';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. Khoản chi, trừ vào quỹ chung của đội. Cả đội xem, Admin của đội và SuperAdmin ghi.
-- ---------------------------------------------------------------
create table if not exists public.expenses (
  id           uuid primary key default gen_random_uuid(),
  team_id      uuid not null references public.teams (id) on delete cascade,
  description  text not null check (btrim(description) <> ''),
  amount       numeric not null check (amount = trunc(amount) and amount between 1 and 999999999999),
  method       text not null check (method in ('cash', 'bank_transfer', 'other')),
  spent_at     date not null,
  note         text,
  -- File trong bucket "payment-proofs". Trống: không có ảnh hóa đơn.
  receipt_path text,
  created_at   timestamptz not null default now()
);
create index if not exists expenses_team_id_idx on public.expenses (team_id);
create unique index if not exists expenses_receipt_path_key on public.expenses (receipt_path);

alter table public.expenses enable row level security;
revoke all on public.expenses from public, anon, authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant all on public.expenses to service_role;

drop policy if exists fcm_expenses_view on public.expenses;
create policy fcm_expenses_view on public.expenses for select to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()));
drop policy if exists fcm_expenses_manage on public.expenses;
create policy fcm_expenses_manage on public.expenses for all to authenticated
  using ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())))
  with check ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())));

-- Người không phải Admin gọi thẳng API thì bị báo lỗi (403). Riêng RLS chỉ trả về 0 dòng.
create or replace function private.reject_expense_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not private.is_admin() then
    raise exception 'Bạn không có quyền sửa hoặc xóa khoản chi' using errcode = '42501';
  end if;
  return null;
end;
$$;

drop trigger if exists expenses_reject_change on public.expenses;
create trigger expenses_reject_change before update or delete on public.expenses
  for each statement execute function private.reject_expense_change();

-- ---------------------------------------------------------------
-- 2. Nhật ký sửa, xóa khoản chi. Ở schema private nên không đọc hay sửa được qua API.
-- ---------------------------------------------------------------
create table if not exists private.expense_logs (
  id              uuid primary key default gen_random_uuid(),
  changed_at      timestamptz not null default now(),
  action          text not null check (action in ('update', 'delete')),
  changed_by      uuid,          -- trống: sửa thẳng trong Supabase, không qua app
  changed_by_name text,
  team_id         uuid not null references public.teams (id) on delete cascade,
  expense_id      uuid not null,
  old_data        jsonb not null,
  new_data        jsonb          -- trống khi xóa
);
create index if not exists expense_logs_team_id_idx on private.expense_logs (team_id);
alter table private.expense_logs enable row level security;
revoke all on private.expense_logs from public, anon, authenticated;

create or replace function private.log_expense_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return null;
  end if;

  -- Đọc từ teams: khi cả đội đang bị xóa thì không còn dòng nào ở đây, và cũng không được ghi
  -- nhật ký, vì dòng đó sẽ trỏ tới một đội không còn tồn tại.
  insert into private.expense_logs (action, changed_by, changed_by_name, team_id, expense_id, old_data, new_data)
  select lower(tg_op), auth.uid(), (select username from public.login where id = auth.uid()),
         t.id, old.id, to_jsonb(old), case when tg_op = 'UPDATE' then to_jsonb(new) end
  from public.teams t
  where t.id = old.team_id;
  return null;
end;
$$;

drop trigger if exists expenses_log on public.expenses;
create trigger expenses_log after update or delete on public.expenses
  for each row execute function private.log_expense_change();

-- ---------------------------------------------------------------
-- 3. Ảnh hóa đơn, chung bucket và cách tải lên với ảnh chứng minh đóng quỹ (file 11).
-- ---------------------------------------------------------------
create or replace function private.check_receipt_path() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.receipt_path is not null
     and (split_part(new.receipt_path, '/', 1) is distinct from new.team_id::text
          or not exists (select 1 from storage.objects where bucket_id = 'payment-proofs' and name = new.receipt_path)) then
    raise exception 'Ảnh không còn tồn tại, vui lòng chọn lại ảnh' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists expenses_check_receipt_path on public.expenses;
create trigger expenses_check_receipt_path before insert or update of receipt_path, team_id on public.expenses
  for each row execute function private.check_receipt_path();

-- Thay cho bản ở file 11, vốn không biết khoản chi nên sẽ coi ảnh hóa đơn là ảnh thừa và xóa.
create or replace function public.get_unused_images(p_bucket text, p_prefix text) returns setof text
language sql stable set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = p_bucket
    and starts_with(o.name, p_prefix)
    and not exists (select 1 from public.players p where p.avatar_path = o.name)
    and not exists (select 1 from public.contribution_transactions t where t.proof_path = o.name)
    and not exists (select 1 from public.expenses e where e.receipt_path = o.name);
$$;

-- ---------------------------------------------------------------
-- 4. Số quỹ của đội, cộng thẳng từ từng lần đóng và từng khoản chi. Chạy bằng quyền của người
--    gọi: hỏi đội khác thì RLS không cho thấy dòng nào, kết quả là 0.
-- ---------------------------------------------------------------
create or replace function public.get_fund_summary(p_team_id uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('totalPaid', paid.total, 'totalSpent', spent.total, 'balance', paid.total - spent.total)
  from (
    select coalesce(sum(t.amount), 0) as total
    from public.contribution_transactions t
    join public.contribution_players cp on cp.id = t.contribution_id
    join public.contributions c on c.id = cp.contribution_id
    where c.team_id = p_team_id
  ) paid, (
    select coalesce(sum(e.amount), 0) as total from public.expenses e where e.team_id = p_team_id
  ) spent;
$$;

-- ---------------------------------------------------------------
-- 5. Export: toàn bộ dữ liệu quỹ của đội, đọc tại cùng một thời điểm. Ngày giờ theo giờ Việt
--    Nam. App dựng file CSV từ đây (src/utils/fundCsv.ts).
-- ---------------------------------------------------------------
create or replace function private.can_manage_fund(p_team_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.teams where id = p_team_id)
    and (private.is_super_admin() or (private.is_admin() and p_team_id = private.my_team_id())) is true;
$$;

create or replace function public.export_fund(p_team_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  c_date constant text := 'YYYY-MM-DD';
  c_time constant text := 'YYYY-MM-DD HH24:MI:SS';
  c_zone constant text := 'Asia/Ho_Chi_Minh';
begin
  if not private.can_manage_fund(p_team_id) then
    raise exception 'Bạn không có quyền export quỹ của đội này' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'teamId', p_team_id,
    'teamName', (select name from public.teams where id = p_team_id),
    'exportedAt', to_char(now() at time zone c_zone, c_time),
    'contributions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'defaultAmount', c.default_amount,
        'dueDate', to_char(c.due_date, c_date), 'description', c.description,
        'createdAt', to_char(c.created_at at time zone c_zone, c_time)))
      from public.contributions c
      where c.team_id = p_team_id), '[]'),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cp.id, 'contributionId', cp.contribution_id, 'playerId', cp.player_id,
        'name', p.name, 'jerseyNumber', p."jerseyNumber", 'position', p."position",
        'amountDue', cp.amount_due, 'amountPaid', cp.amount_paid, 'status', cp.status))
      from public.contribution_players cp
      join public.contributions c on c.id = cp.contribution_id
      join public.players p on p.id = cp.player_id
      where c.team_id = p_team_id), '[]'),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'contributionPlayerId', t.contribution_id, 'amount', t.amount, 'method', t.method,
        'paidAt', to_char(t.paid_at at time zone c_zone, c_date), 'note', t.note,
        'createdAt', to_char(t.created_at at time zone c_zone, c_time)))
      from public.contribution_transactions t
      join public.contribution_players cp on cp.id = t.contribution_id
      join public.contributions c on c.id = cp.contribution_id
      where c.team_id = p_team_id), '[]'),
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'description', e.description, 'amount', e.amount, 'method', e.method,
        'spentAt', to_char(e.spent_at, c_date), 'note', e.note,
        'createdAt', to_char(e.created_at at time zone c_zone, c_time)))
      from public.expenses e
      where e.team_id = p_team_id), '[]')
  );
end;
$$;

-- ---------------------------------------------------------------
-- 6. Import: khôi phục quỹ từ file đã export. Chỉ chạy khi đội không còn đợt thu và khoản chi
--    nào, nên không ghi đè hay xóa gì. Cả hàm là một transaction: ghi hết hoặc không ghi gì.
--
--    p_data cùng dạng với kết quả của export_fund, mỗi dòng thêm "line" là số dòng trong file.
--    App đã kiểm tra dạng của file; ở đây kiểm tra những gì chỉ database biết. Có lỗi thì trả
--    về danh sách lỗi và không ghi. p_dry_run: chỉ xem trước.
-- ---------------------------------------------------------------
create or replace function public.import_fund(p_team_id uuid, p_data jsonb, p_dry_run boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c_zone constant text := 'Asia/Ho_Chi_Minh';
  v_errors      jsonb;
  v_new_players jsonb;
  v_result      jsonb;
begin
  if not private.can_manage_fund(p_team_id) then
    raise exception 'Bạn không có quyền import quỹ cho đội này' using errcode = '42501';
  end if;
  if (p_data->>'teamId')::uuid is distinct from p_team_id then
    raise exception 'File này là của đội khác' using errcode = '22023';
  end if;

  -- Thêm đợt thu hay khoản chi đều phải khóa chung dòng này (khóa ngoại team_id), nên từ đây
  -- tới hết transaction không ai khác thêm được gì vào quỹ của đội, kể cả một lần import khác.
  if p_dry_run is not true then
    perform 1 from public.teams where id = p_team_id for update;
  end if;
  if exists (select 1 from public.contributions where team_id = p_team_id)
     or exists (select 1 from public.expenses where team_id = p_team_id) then
    raise exception 'Chỉ import được khi quỹ trống: đội đang có đợt thu hoặc khoản chi' using errcode = '22023';
  end if;

  -- Cầu thủ có trong file nhưng không còn trong app: sẽ được tạo lại.
  select coalesce(jsonb_agg(x order by x->>'name', x->>'playerId'), '[]') into v_new_players
  from (
    select distinct on (f->>'playerId') f as x
    from jsonb_array_elements(p_data->'players') f
    where not exists (select 1 from public.players p where p.id = (f->>'playerId')::uuid)
    order by f->>'playerId', (f->>'line')::int
  ) missing;

  select coalesce(jsonb_agg(jsonb_build_object('line', e.line, 'message', e.message) order by e.line, e.message), '[]')
  into v_errors
  from (
    select (f->>'line')::int as line, 'Mã đợt này đã được dùng ở đội khác' as message
    from jsonb_array_elements(p_data->'contributions') f
    join public.contributions c on c.id = (f->>'id')::uuid
    union all
    select (f->>'line')::int, 'Mã người đóng này đã được dùng ở đội khác'
    from jsonb_array_elements(p_data->'players') f
    join public.contribution_players cp on cp.id = (f->>'id')::uuid
    union all
    select (f->>'line')::int, 'Mã cầu thủ này là của đội khác'
    from jsonb_array_elements(p_data->'players') f
    join public.players p on p.id = (f->>'playerId')::uuid and p.team_id <> p_team_id
    union all
    select (f->>'line')::int, 'Mã giao dịch này đã được dùng ở đội khác'
    from jsonb_array_elements(p_data->'payments') f
    join public.contribution_transactions t on t.id = (f->>'id')::uuid
    union all
    select (f->>'line')::int, 'Mã khoản chi này đã được dùng ở đội khác'
    from jsonb_array_elements(p_data->'expenses') f
    join public.expenses e on e.id = (f->>'id')::uuid
    union all
    select (f->>'line')::int, 'Cầu thủ này không còn trong đội, cần đủ tên, số áo và vị trí để tạo lại'
    from jsonb_array_elements(v_new_players) f
    where coalesce(btrim(f->>'name'), '') = ''
       or coalesce(btrim(f->>'position'), '') = ''
       or f->>'jerseyNumber' is null
  ) e;

  select jsonb_build_object(
    'errors', v_errors,
    'contributionCount', jsonb_array_length(p_data->'contributions'),
    'playerCount', jsonb_array_length(p_data->'players'),
    'paymentCount', jsonb_array_length(p_data->'payments'),
    'expenseCount', jsonb_array_length(p_data->'expenses'),
    'newPlayers', (select coalesce(jsonb_agg(f->>'name'), '[]') from jsonb_array_elements(v_new_players) f),
    'totalPaid', paid.total,
    'totalSpent', spent.total,
    'balance', paid.total - spent.total)
  into v_result
  from (select coalesce(sum((f->>'amount')::numeric), 0) as total from jsonb_array_elements(p_data->'payments') f) paid,
       (select coalesce(sum((f->>'amount')::numeric), 0) as total from jsonb_array_elements(p_data->'expenses') f) spent;

  if p_dry_run is not false or v_errors <> '[]' then
    return v_result;
  end if;

  -- Vô hiệu hóa: người này đã bị xóa khỏi đội, tạo lại chỉ để tiền của họ có chỗ gắn vào.
  insert into public.players (id, name, "jerseyNumber", "position", is_active, team_id)
  select (f->>'playerId')::uuid, f->>'name', (f->>'jerseyNumber')::int, f->>'position', false, p_team_id
  from jsonb_array_elements(v_new_players) f;

  insert into public.contributions (id, team_id, name, default_amount, due_date, description, created_at)
  select (f->>'id')::uuid, p_team_id, f->>'name', (f->>'defaultAmount')::numeric, (f->>'dueDate')::date,
         f->>'description', (f->>'createdAt')::timestamp at time zone c_zone
  from jsonb_array_elements(p_data->'contributions') f;

  -- "Đã đóng" và trạng thái do trigger ở file 10 tính lại từ các giao dịch bên dưới.
  insert into public.contribution_players (id, contribution_id, player_id, amount_due)
  select (f->>'id')::uuid, (f->>'contributionId')::uuid, (f->>'playerId')::uuid, (f->>'amountDue')::numeric
  from jsonb_array_elements(p_data->'players') f;

  -- 0 giờ UTC, giống ngày thu do app ghi.
  insert into public.contribution_transactions (id, contribution_id, amount, method, paid_at, note, created_at)
  select (f->>'id')::uuid, (f->>'contributionPlayerId')::uuid, (f->>'amount')::numeric, f->>'method',
         (f->>'paidAt')::timestamp at time zone 'UTC', f->>'note', (f->>'createdAt')::timestamp at time zone c_zone
  from jsonb_array_elements(p_data->'payments') f;

  -- Đặt sau cùng: trigger ở file 10 bỏ "miễn giảm" mỗi khi có tiền vào.
  update public.contribution_players set status = 'exempt'
  where id in (select (f->>'id')::uuid from jsonb_array_elements(p_data->'players') f where f->>'status' = 'exempt');

  insert into public.expenses (id, team_id, description, amount, method, spent_at, note, created_at)
  select (f->>'id')::uuid, p_team_id, f->>'description', (f->>'amount')::numeric, f->>'method',
         (f->>'spentAt')::date, f->>'note', (f->>'createdAt')::timestamp at time zone c_zone
  from jsonb_array_elements(p_data->'expenses') f;

  return v_result;
end;
$$;

revoke execute on function private.reject_expense_change(), private.log_expense_change(),
  private.check_receipt_path(), private.can_manage_fund(uuid) from public;
grant execute on function private.reject_expense_change(), private.log_expense_change(),
  private.check_receipt_path(), private.can_manage_fund(uuid) to authenticated, service_role;

revoke execute on function public.get_unused_images(text, text)       from public, anon, authenticated;
revoke execute on function public.get_fund_summary(uuid)              from public, anon;
revoke execute on function public.export_fund(uuid)                   from public, anon;
revoke execute on function public.import_fund(uuid, jsonb, boolean)   from public, anon;
grant execute on function public.get_unused_images(text, text)        to service_role;
grant execute on function public.get_fund_summary(uuid)               to authenticated;
grant execute on function public.export_fund(uuid)                    to authenticated;
grant execute on function public.import_fund(uuid, jsonb, boolean)    to authenticated;

notify pgrst, 'reload schema';

commit;
