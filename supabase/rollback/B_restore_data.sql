-- B — Đưa dữ liệu về đúng từng dòng như trước khi chạy 01.
--
-- Chỉ dùng khi dữ liệu bị sai hoặc mất, và phải chạy A_revert_structure.sql trước.
-- MỌI THỨ nhập sau thời điểm chạy 01 sẽ mất khỏi app (vẫn còn trong schema
-- backup_before_rollback do file A tạo). Mật khẩu cũng trở về như trước 01.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regnamespace('backup_multi_team') is null then
    raise exception 'Không có bản sao lưu backup_multi_team. Đã hủy.';
  end if;
  if to_regclass('public.teams') is not null then
    raise exception 'Cần chạy A_revert_structure.sql trước. Đã hủy.';
  end if;
end;
$$;

truncate
  public.contribution_transactions, public.contribution_players, public.contributions,
  public.match_defenders, public.goalkeeper_stats, public.match_performances,
  public.attendance_records, public.login, public.matches, public.players;

-- Thứ tự theo khóa ngoại: bảng cha trước, bảng con sau.
insert into public.players                   select * from backup_multi_team.players;
insert into public.matches                   select * from backup_multi_team.matches;
insert into public.login                     select * from backup_multi_team.login;
insert into public.attendance_records        select * from backup_multi_team.attendance_records;
insert into public.match_performances        select * from backup_multi_team.match_performances;
insert into public.goalkeeper_stats          select * from backup_multi_team.goalkeeper_stats;
insert into public.match_defenders           select * from backup_multi_team.match_defenders;
insert into public.contributions             select * from backup_multi_team.contributions;
insert into public.contribution_players      select * from backup_multi_team.contribution_players;
insert into public.contribution_transactions select * from backup_multi_team.contribution_transactions;

commit;
