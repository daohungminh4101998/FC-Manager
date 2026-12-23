-- 05 — Supabase Auth và RLS: khóa database. CHẠY SAU KHI bản app mới đã deploy và
-- đăng nhập thử được.
--
-- Sau file này app bản cũ KHÔNG dùng được nữa. Muốn quay lại: rollback/E_back_to_old_app.sql.
-- Chạy lại nhiều lần không sao. Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

-- ---------------------------------------------------------------
-- 1. Kiểm tra trước khi khóa.
-- ---------------------------------------------------------------
do $$
declare
  so int;
  ten text;
begin
  if to_regprocedure('private.my_account()') is null then
    raise exception 'Chưa chạy file 04. Đã hủy.';
  end if;

  select count(*) into so
  from public.login l
  where not exists (select 1 from auth.users u where u.id = l.id);
  if so > 0 then
    raise exception 'Còn % tài khoản chưa chuyển sang Supabase Auth. Chạy scripts/migrate-accounts.mjs trước. Đã hủy.', so;
  end if;

  -- Lịch pg_cron chạy bằng tài khoản bị RLS chặn sẽ âm thầm không thấy dữ liệu.
  if to_regclass('cron.job') is not null then
    execute $q$
      select string_agg(distinct j.username::text, ', ')
      from cron.job j
      join pg_roles r on r.rolname = j.username::name
      where not r.rolbypassrls and not r.rolsuper
        and not pg_has_role(r.oid, (select relowner from pg_class where oid = 'public.matches'::regclass), 'usage')
    $q$ into ten;
    if ten is not null then
      raise exception 'Có lịch pg_cron chạy bằng tài khoản % và sẽ bị RLS chặn. Đã hủy.', ten;
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 2. Mỗi tài khoản gắn chặt với một người dùng Supabase Auth cùng id.
-- ---------------------------------------------------------------
alter table public.login drop constraint if exists login_auth_user_fkey;
alter table public.login add constraint login_auth_user_fkey
  foreign key (id) references auth.users (id) on delete cascade;

-- ---------------------------------------------------------------
-- 3. Bật RLS, và chỉ cấp đúng những quyền app cần.
-- ---------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'teams', 'login', 'players', 'matches', 'attendance_records', 'match_performances',
    'goalkeeper_stats', 'match_defenders', 'contributions', 'contribution_players',
    'contribution_transactions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

revoke all on all tables    in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select, insert, update, delete on
  public.players, public.matches, public.attendance_records, public.match_performances,
  public.goalkeeper_stats, public.match_defenders, public.contributions,
  public.contribution_players, public.contribution_transactions
to authenticated;

grant select, insert on public.teams to authenticated;
grant update (name, invite_code, is_active) on public.teams to authenticated;

-- Mọi cột trừ password_hash: không ai đọc được mật khẩu cũ qua API.
grant select (id, username, role, created_at, updated_at, player_id, team_id, is_active, must_change_password)
  on public.login to authenticated;
grant update (is_active) on public.login to authenticated;

grant execute on function public.get_registration_info(text) to anon, authenticated;
grant execute on function public.check_in(uuid, text)        to authenticated;
grant execute on function public.set_invite_code(uuid, text) to authenticated;

-- Edge Function "accounts" dùng vai trò này.
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

-- Bảng và hàm tạo sau này cũng không tự mở cho người ngoài.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------
-- 4. Tự kiểm tra.
-- ---------------------------------------------------------------
do $$
declare
  ten text;
  lich record;
begin
  select string_agg(relname, ', ') into ten
  from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity;
  if ten is not null then
    raise exception 'Bảng chưa bật RLS: %. Đã hủy.', ten;
  end if;

  select string_agg(c.relname, ', ') into ten
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
    and has_any_column_privilege('anon', c.oid, 'select, insert, update, references');
  if ten is not null then
    raise exception 'Người chưa đăng nhập vẫn có quyền trên: %. Đã hủy.', ten;
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into ten
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and has_function_privilege('anon', p.oid, 'execute')
    and p.oid <> 'public.get_registration_info(text)'::regprocedure;
  if ten is not null then
    raise exception 'Người chưa đăng nhập vẫn gọi được: %. Đã hủy.', ten;
  end if;

  -- Sau file 06 cột này không còn, câu truy vấn không trả dòng nào.
  if exists (select 1 from pg_attribute a
             where a.attrelid = 'public.login'::regclass and a.attname = 'password_hash' and not a.attisdropped
               and has_column_privilege('authenticated', a.attrelid, a.attnum, 'select')) then
    raise exception 'Cột password_hash vẫn đọc được qua API. Đã hủy.';
  end if;

  if to_regclass('cron.job') is not null then
    for lich in
      execute $q$select distinct username::text as ten from cron.job where command ilike '%create_weekly_match%'$q$
    loop
      if not has_function_privilege(lich.ten, 'public.create_weekly_match()', 'execute') then
        raise exception 'Lịch tạo trận chạy bằng tài khoản % sẽ mất quyền. Đã hủy.', lich.ten;
      end if;
    end loop;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
