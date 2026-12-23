-- 06 — Dọn dẹp sau khi Supabase Auth chạy ổn (khoảng 1 tuần sau file 05).
--
-- KHÔNG QUAY LẠI ĐƯỢC: sau file này không về app cũ được nữa. Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
declare
  ten text;
begin
  select string_agg(relname, ', ') into ten
  from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity;
  if ten is not null then
    raise exception 'Bảng chưa bật RLS: %. Chạy file 05 trước. Đã hủy.', ten;
  end if;
end;
$$;

-- Mật khẩu cũ dạng chữ thường, và bản sao của nó trong schema sao lưu.
alter table public.login drop column if exists password_hash;
drop schema if exists backup_multi_team cascade;

notify pgrst, 'reload schema';

commit;
