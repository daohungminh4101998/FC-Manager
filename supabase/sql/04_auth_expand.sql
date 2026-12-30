-- 04 — Supabase Auth và RLS: chuẩn bị. CHẠY TRƯỚC KHI DEPLOY bản app mới.
--
-- Chỉ thêm, không khóa gì: app đang chạy vẫn dùng được bình thường. RLS được bật ở
-- file 05. Chạy lại nhiều lần không sao, nhưng chạy lại xong phải chạy lại cả file 09
-- (quyền đóng quỹ). Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.teams') is null
     or not exists (select 1 from public.login where role::text = 'SuperAdmin') then
    raise exception 'Chưa chạy xong đợt nhiều đội (01 và 02). Đã hủy.';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. Bảng login: mật khẩu chuyển sang Supabase Auth.
--    password_hash được giữ lại tới file 06 để còn đường quay về app cũ; tài khoản
--    tạo từ app mới không có giá trị ở cột này.
-- ---------------------------------------------------------------
alter table public.login add column if not exists must_change_password boolean not null default false;
do $$
begin
  -- Sau file 06 cột này không còn.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'login' and column_name = 'password_hash') then
    alter table public.login alter column password_hash drop not null;
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 2. Hàm cho policy, đặt ở schema private để không gọi được qua API.
--    Mỗi truy vấn đều đọc lại bảng login và teams, nên khóa tài khoản, khóa đội hay
--    đổi vai trò có hiệu lực ngay, không phải chờ token hết hạn.
-- ---------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- Tài khoản đang gọi, nếu được phép dùng app. Không trả dòng nào khi: chưa đăng nhập,
-- tài khoản hoặc đội bị khóa, hoặc còn dùng mật khẩu tạm.
create or replace function private.my_account()
returns table (role public.user_role, team_id uuid, player_id uuid)
language sql stable security definer set search_path = ''
as $$
  select l.role, l.team_id, l.player_id
  from public.login l
  left join public.teams t on t.id = l.team_id
  where l.id = auth.uid()
    and l.is_active
    and not l.must_change_password
    and (l.team_id is null or t.is_active);
$$;

create or replace function private.is_super_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.my_account() where role = 'SuperAdmin'); $$;

-- Admin của đội, hoặc SuperAdmin. Luôn đi kèm điều kiện về đội.
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.my_account() where role in ('SuperAdmin', 'Admin')); $$;

create or replace function private.my_team_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select team_id from private.my_account(); $$;

create or replace function private.my_player_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select player_id from private.my_account(); $$;

-- Đội ghi trên tài khoản, kể cả khi đang bị khóa. App cần đọc tên đội để báo
-- "Đội ... đã ngừng hoạt động" rồi đăng xuất.
create or replace function private.my_team_id_even_if_locked() returns uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.login where id = auth.uid(); $$;

revoke execute on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------
-- 3. Policy. Chưa có tác dụng cho tới khi file 05 bật RLS.
--    (select private.ham()) để Postgres chỉ tính một lần cho cả câu truy vấn.
-- ---------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and policyname like 'fcm\_%'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end;
$$;

-- teams: xem đội của mình; SuperAdmin tạo, đổi tên, khóa. Admin đổi mã mời qua
-- set_invite_code. Xóa vĩnh viễn đi qua Edge Function.
create policy fcm_teams_view on public.teams for select to authenticated
  using ((select private.is_super_admin()) or id = (select private.my_team_id_even_if_locked()));
create policy fcm_teams_insert on public.teams for insert to authenticated
  with check ((select private.is_super_admin()));
create policy fcm_teams_update on public.teams for update to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

-- login: xem dòng của mình; Admin xem tài khoản trong đội. Ghi thì chỉ có SuperAdmin
-- khóa/mở khóa Admin (file 05 giới hạn ở cột is_active), còn lại qua Edge Function.
create policy fcm_login_view on public.login for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_super_admin())
    or ((select private.is_admin()) and team_id = (select private.my_team_id()))
  );
create policy fcm_login_lock_admin on public.login for update to authenticated
  using ((select private.is_super_admin()) and role = 'Admin')
  with check ((select private.is_super_admin()) and role = 'Admin');

-- Cầu thủ, trận đấu: cả đội xem, Admin sửa.
create policy fcm_players_view on public.players for select to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()));
create policy fcm_players_manage on public.players for all to authenticated
  using ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())))
  with check ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())));

create policy fcm_matches_view on public.matches for select to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()));
create policy fcm_matches_manage on public.matches for all to authenticated
  using ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())))
  with check ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())));

-- Đóng quỹ: ở bước này mọi thành viên của đội đều ghi được. File 09 siết lại, chỉ còn Admin.
create policy fcm_contributions_member on public.contributions for all to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()))
  with check ((select private.is_super_admin()) or team_id = (select private.my_team_id()));

-- Bảng con không có team_id. Câu truy vấn con bên dưới cũng bị RLS của bảng cha lọc,
-- nên "nằm trong danh sách mình thấy" nghĩa là "thuộc đội mình".
create policy fcm_contribution_players_member on public.contribution_players for all to authenticated
  using (contribution_id in (select id from public.contributions))
  with check (contribution_id in (select id from public.contributions));
create policy fcm_contribution_transactions_member on public.contribution_transactions for all to authenticated
  using (contribution_id in (select id from public.contribution_players))
  with check (contribution_id in (select id from public.contribution_players));

do $$
declare
  t text;
begin
  -- Cầu thủ tự điểm danh qua hàm check_in, không ghi thẳng vào bảng.
  foreach t in array array['attendance_records', 'match_performances', 'goalkeeper_stats', 'match_defenders'] loop
    execute format(
      'create policy fcm_%1$s_view on public.%1$I for select to authenticated
         using (match_id in (select id from public.matches))', t);
    execute format(
      'create policy fcm_%1$s_manage on public.%1$I for all to authenticated
         using ((select private.is_admin()) and match_id in (select id from public.matches))
         with check ((select private.is_admin()) and match_id in (select id from public.matches))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------
-- 4. Hàm app gọi qua API.
-- ---------------------------------------------------------------

-- Trang đăng ký, khi chưa đăng nhập. Mã sai và đội bị khóa cho cùng kết quả null.
create or replace function public.get_registration_info(p_code text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'team', jsonb_build_object('id', t.id, 'name', t.name),
    'players', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', p.id, 'name', p.name, 'jerseyNumber', p."jerseyNumber")
        order by p.created_at desc)
      from public.players p
      where p.team_id = t.id
        and p.is_active
        and not exists (select 1 from public.login l where l.player_id = p.id)
    ), '[]'::jsonb)
  )
  from public.teams t
  where t.invite_code = upper(btrim(p_code)) and t.is_active;
$$;

-- Cầu thủ tự điểm danh. Giống hệt kết quả trước đây (ai chưa có dòng thì được ghi là
-- vắng) nhưng không đụng tới dòng đã có của người khác. Trả về giờ lưu.
create or replace function public.check_in(p_match_id uuid, p_status text) returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_team   uuid := private.my_team_id();
  v_player uuid := private.my_player_id();
begin
  if v_player is null
     or not exists (select 1 from public.matches where id = p_match_id and team_id = v_team) then
    raise exception 'Bạn không có quyền điểm danh trận này' using errcode = '42501';
  end if;

  insert into public.attendance_records (match_id, player_id, status)
  select p_match_id, p.id, p_status
  from public.players p
  where p.id = v_player
    and (p.is_active or exists (
      select 1 from public.attendance_records a where a.match_id = p_match_id and a.player_id = v_player))
  on conflict (match_id, player_id) do update set status = excluded.status, created_at = now();

  insert into public.attendance_records (match_id, player_id, status)
  select p_match_id, p.id, 'absent'
  from public.players p
  where p.team_id = v_team and p.is_active
  on conflict (match_id, player_id) do nothing;

  return now();
end;
$$;

-- Đổi mã mời: Admin của đội được đổi mã nhưng không được sửa cột khác của teams.
create or replace function public.set_invite_code(p_team_id uuid, p_code text) returns public.teams
language plpgsql security definer set search_path = ''
as $$
declare
  v_team public.teams;
begin
  if not (private.is_super_admin() or (private.is_admin() and p_team_id = private.my_team_id())) then
    raise exception 'Bạn không có quyền đổi mã mời của đội này' using errcode = '42501';
  end if;

  update public.teams set invite_code = p_code where id = p_team_id returning * into v_team;
  return v_team;
end;
$$;

revoke execute on function public.get_registration_info(text)  from public;
revoke execute on function public.check_in(uuid, text)         from public, anon;
revoke execute on function public.set_invite_code(uuid, text)  from public, anon;
grant execute on function public.get_registration_info(text)   to anon, authenticated, service_role;
grant execute on function public.check_in(uuid, text)          to authenticated;
grant execute on function public.set_invite_code(uuid, text)   to authenticated;

notify pgrst, 'reload schema';

commit;
