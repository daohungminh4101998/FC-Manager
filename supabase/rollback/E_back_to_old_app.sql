-- E — Quay về hẳn app cũ (đăng nhập bằng cột password_hash). Xem supabase/README.md.
--
-- MỞ LẠI CÁC LỖ HỔNG CŨ: ai có địa chỉ app cũng đọc và sửa được toàn bộ dữ liệu, kể cả
-- mật khẩu. Chỉ dùng khi app mới hỏng nặng và script D không đủ. Chạy xong thì revert
-- code ngay.
--
-- Không mất dữ liệu nhập từ app mới. Mọi người dùng lại mật khẩu cũ (trước file 05).
-- Muốn đi tiếp: chạy lại scripts/migrate-accounts.mjs, deploy app mới, rồi file 05.

begin;

set local lock_timeout = '10s';

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'login' and column_name = 'password_hash') then
    raise exception 'Đã chạy file 06, mật khẩu cũ không còn nên không về app cũ được nữa. Đã hủy.';
  end if;
end;
$$;

-- App cũ tạo tài khoản thẳng vào bảng login, không có người dùng Supabase Auth.
alter table public.login drop constraint if exists login_auth_user_fkey;

do $$
declare
  t text;
begin
  foreach t in array array[
    'teams', 'login', 'players', 'matches', 'attendance_records', 'match_performances',
    'goalkeeper_stats', 'match_defenders', 'contributions', 'contribution_players',
    'contribution_transactions'
  ] loop
    execute format('alter table public.%I disable row level security', t);
  end loop;
end;
$$;

-- App cũ truy cập bằng vai trò anon. Riêng delete_team không mở lại: nút "Xóa vĩnh viễn"
-- của app cũ sẽ báo lỗi, đổi lại người lạ không xóa được cả đội.
grant usage on schema public to anon, authenticated;
grant all on all tables    in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
alter default privileges in schema public grant all on tables    to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- Tài khoản tạo từ app mới chưa có mật khẩu cho app cũ. Xem danh sách:
--   select username, role from public.login where password_hash is null;
-- Đặt cho từng người (không lưu mật khẩu vào file):
--   update public.login set password_hash = '<mật khẩu>' where username = '<tên đăng nhập>';
