-- D — Tạm tắt RLS, vẫn dùng app mới.
--
-- Dùng khi sau file 05 có màn hình thiếu dữ liệu hoặc không lưu được vì policy sai.
-- Người chưa đăng nhập vẫn không vào được gì, nhưng MỌI NGƯỜI ĐÃ ĐĂNG NHẬP đọc và sửa
-- được dữ liệu của mọi đội: chỉ để tạm. Sửa policy trong file 04 (đóng quỹ: file 09),
-- chạy lại 04, 05, 08, 09, 11 rồi 12 là RLS bật trở lại. Khoản chi (file 12) không bị mở ra.
-- Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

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

notify pgrst, 'reload schema';

commit;
