-- A — Gỡ cấu trúc nhiều đội, GIỮ dữ liệu mới nhập của FC Anh Em.
--
-- Dùng được sau khi chạy 01, hoặc sau cả 01 và 02. Trước khi chạy, đưa app về
-- bản cũ (Vercel > Deployments > Instant Rollback). Xem supabase/README.md.
--
-- LƯU Ý: dữ liệu của các đội khác và các tài khoản Admin tạo thêm sẽ bị xóa khỏi
-- app (bản cũ chỉ hiểu một đội và một Admin). Tất cả được chụp lại trước trong
-- schema backup_before_rollback.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.teams') is null then
    raise exception 'Không có bảng teams: chưa chạy 01 hoặc đã quay lại rồi. Đã hủy.';
  end if;
end;
$$;

lock table
  public.teams, public.players, public.matches, public.contributions, public.login,
  public.attendance_records, public.match_performances, public.goalkeeper_stats,
  public.match_defenders, public.contribution_players, public.contribution_transactions
in access exclusive mode;

-- 1. Chụp lại hiện trạng trước khi xóa bất cứ thứ gì.
create schema backup_before_rollback;
revoke all on schema backup_before_rollback from public, anon, authenticated;

create table backup_before_rollback.teams                     as table public.teams;
create table backup_before_rollback.players                   as table public.players;
create table backup_before_rollback.matches                   as table public.matches;
create table backup_before_rollback.contributions             as table public.contributions;
create table backup_before_rollback.login                     as table public.login;
create table backup_before_rollback.attendance_records        as table public.attendance_records;
create table backup_before_rollback.match_performances        as table public.match_performances;
create table backup_before_rollback.goalkeeper_stats          as table public.goalkeeper_stats;
create table backup_before_rollback.match_defenders           as table public.match_defenders;
create table backup_before_rollback.contribution_players      as table public.contribution_players;
create table backup_before_rollback.contribution_transactions as table public.contribution_transactions;

-- 2. Bỏ ràng buộc của file 02 (nếu đã chạy).
alter table public.login drop constraint if exists login_team_role_consistency;
drop index if exists public.login_single_super_admin;

-- 3. Xóa các đội khác cùng dữ liệu của họ.
select public.delete_team(id)
from public.teams
where id <> '00000000-0000-4000-8000-000000000001';

-- 4. Super admin về lại Admin duy nhất. So sánh dạng text để file này chạy được
--    cả khi chưa có ai mang vai trò SuperAdmin.
do $$
begin
  if exists (select 1 from public.login where role::text = 'SuperAdmin') then
    delete from public.login where role = 'Admin';
    update public.login set role = 'Admin' where role::text = 'SuperAdmin';
  end if;
end;
$$;

-- 5. Gỡ cấu trúc.
drop function public.delete_team(uuid);
alter table public.players       drop column team_id;
alter table public.matches       drop column team_id;
alter table public.contributions drop column team_id;
alter table public.login         drop column team_id, drop column is_active;
drop table public.teams;

create unique index login_single_admin
  on public.login using btree (((role = 'Admin'::public.user_role)))
  where (role = 'Admin'::public.user_role);

-- 6. Hàm tạo trận hằng tuần: nạp lại đúng định nghĩa mà file 01 đã lưu.
do $$
declare
  goc text := (select definition from backup_multi_team.weekly_match_function);
begin
  if goc is null then
    drop function public.create_weekly_match();
  else
    execute goc;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
