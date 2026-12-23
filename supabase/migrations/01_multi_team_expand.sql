-- 01 — Nhiều đội bóng: mở rộng cấu trúc. CHẠY TRƯỚC KHI DEPLOY bản app mới.
--
-- Chạy cả file trong Supabase > SQL Editor. Mọi thứ nằm trong một transaction:
-- có lỗi ở bất kỳ bước nào thì database giữ nguyên như chưa chạy.
-- App bản cũ vẫn hoạt động bình thường sau file này (team_id có default tạm).
-- Muốn quay lại: xem supabase/README.md.

begin;

set local lock_timeout = '10s';

-- Chặn ghi trong lúc chạy để bản sao lưu khớp đúng dữ liệu lúc chuyển đổi.
lock table
  public.players, public.matches, public.contributions, public.login,
  public.attendance_records, public.match_performances, public.goalkeeper_stats,
  public.match_defenders, public.contribution_players, public.contribution_transactions
in share row exclusive mode;

-- ---------------------------------------------------------------
-- 1. Sao lưu 10 bảng. Schema này không được API của Supabase mở ra ngoài.
--    Nếu schema đã tồn tại (đã chạy 01 trước đó) thì lệnh báo lỗi và dừng,
--    để không ghi đè bản sao lưu cũ.
-- ---------------------------------------------------------------
create schema backup_multi_team;
revoke all on schema backup_multi_team from public, anon, authenticated;

create table backup_multi_team.players                   as table public.players;
create table backup_multi_team.matches                   as table public.matches;
create table backup_multi_team.contributions             as table public.contributions;
create table backup_multi_team.login                     as table public.login;
create table backup_multi_team.attendance_records        as table public.attendance_records;
create table backup_multi_team.match_performances        as table public.match_performances;
create table backup_multi_team.goalkeeper_stats          as table public.goalkeeper_stats;
create table backup_multi_team.match_defenders           as table public.match_defenders;
create table backup_multi_team.contribution_players      as table public.contribution_players;
create table backup_multi_team.contribution_transactions as table public.contribution_transactions;

-- Định nghĩa đang chạy của hàm sắp sửa ở bước 7, để khôi phục đúng nguyên bản.
create table backup_multi_team.weekly_match_function as
  select pg_get_functiondef(to_regprocedure('public.create_weekly_match()')) as definition;

-- ---------------------------------------------------------------
-- 2. Vai trò mới. Giá trị này chỉ dùng được sau khi commit, nên việc nâng
--    tài khoản admin lên SuperAdmin nằm ở file 02.
-- ---------------------------------------------------------------
alter type public.user_role add value if not exists 'SuperAdmin';

-- ---------------------------------------------------------------
-- 3. Bảng đội + đội đầu tiên.
--    UUID cố định này cũng được dùng trong src/data/clubHistory.ts (introTeamId).
-- ---------------------------------------------------------------
create table public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  invite_code text not null check (invite_code = upper(invite_code)),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint teams_invite_code_key unique (invite_code)
);
create unique index teams_name_key on public.teams (lower(btrim(name)));

alter table public.teams disable row level security;
grant select, insert, update, delete on public.teams to anon, authenticated, service_role;

insert into public.teams (id, name, invite_code)
values (
  '00000000-0000-4000-8000-000000000001',
  'FC Anh Em',
  upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
);

-- ---------------------------------------------------------------
-- 4. Gắn dữ liệu hiện có vào FC Anh Em. Default tạm giúp app bản cũ vẫn
--    thêm được dữ liệu; file 02 sẽ bỏ default này.
-- ---------------------------------------------------------------
alter table public.players
  add column team_id uuid default '00000000-0000-4000-8000-000000000001' references public.teams (id);
alter table public.matches
  add column team_id uuid default '00000000-0000-4000-8000-000000000001' references public.teams (id);
alter table public.contributions
  add column team_id uuid default '00000000-0000-4000-8000-000000000001' references public.teams (id);
alter table public.login
  add column team_id uuid default '00000000-0000-4000-8000-000000000001' references public.teams (id);

create index idx_players_team_id       on public.players (team_id);
create index idx_matches_team_id       on public.matches (team_id);
create index idx_contributions_team_id on public.contributions (team_id);
create index idx_login_team_id         on public.login (team_id);

-- ---------------------------------------------------------------
-- 5. Tài khoản: khóa/mở khóa, và cho phép nhiều Admin.
-- ---------------------------------------------------------------
alter table public.login add column is_active boolean not null default true;
drop index public.login_single_admin;

-- ---------------------------------------------------------------
-- 6. Xóa vĩnh viễn một đội cùng toàn bộ dữ liệu, tất cả hoặc không gì cả.
--    Thứ tự theo khóa ngoại: contribution_transactions không cascade nên đi
--    trước; contributions và matches cascade sang các bảng con của chúng.
-- ---------------------------------------------------------------
create function public.delete_team(p_team_id uuid) returns void
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from teams where id = p_team_id) then
    raise exception 'Không tìm thấy đội %', p_team_id;
  end if;

  delete from contribution_transactions t
  using contribution_players cp, contributions c
  where t.contribution_id = cp.id
    and cp.contribution_id = c.id
    and c.team_id = p_team_id;

  delete from contributions where team_id = p_team_id;
  delete from matches       where team_id = p_team_id;
  delete from login         where team_id = p_team_id;
  delete from players       where team_id = p_team_id;
  delete from teams         where id = p_team_id;
end;
$$;
grant execute on function public.delete_team(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------
-- 7. Trận tự tạo hằng tuần: chỉ cho FC Anh Em, và chỉ xét trùng ngày trong
--    đội này. Lịch chạy (cron) không đổi.
-- ---------------------------------------------------------------
create or replace function public.create_weekly_match() returns void
language plpgsql
as $$
declare
  ngay date := (now() at time zone 'Asia/Ho_Chi_Minh')::date + 0;
  doi  uuid := '00000000-0000-4000-8000-000000000001';
begin
  -- đội đã bị khóa hoặc xóa thì không tạo trận
  if not exists (select 1 from public.teams where id = doi and is_active) then
    return;
  end if;

  -- chống tạo trùng: đội đã có trận ngày đó thì bỏ qua
  if exists (select 1 from public.matches where match_date = ngay and team_id = doi) then
    return;
  end if;

  insert into public.matches (opponent, match_date, venue, note, team_id)
  values ('Không rõ', ngay, 'Chưa xác định', '', doi);
end;
$$;

-- ---------------------------------------------------------------
-- 8. Tự kiểm tra: số dòng phải khớp bản sao lưu, không dòng nào thiếu đội.
-- ---------------------------------------------------------------
do $$
declare
  t text;
  truoc bigint;
  sau bigint;
begin
  foreach t in array array[
    'players', 'matches', 'contributions', 'login', 'attendance_records',
    'match_performances', 'goalkeeper_stats', 'match_defenders',
    'contribution_players', 'contribution_transactions'
  ] loop
    execute format('select count(*) from backup_multi_team.%I', t) into truoc;
    execute format('select count(*) from public.%I', t) into sau;
    if truoc <> sau then
      raise exception 'Bảng %: trước % dòng, sau % dòng. Đã hủy.', t, truoc, sau;
    end if;
  end loop;

  foreach t in array array['players', 'matches', 'contributions', 'login'] loop
    execute format('select count(*) from public.%I where team_id is null', t) into sau;
    if sau > 0 then
      raise exception 'Bảng % còn % dòng chưa có đội. Đã hủy.', t, sau;
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';

commit;
