-- 02 — Nhiều đội bóng: hoàn tất. CHẠY NGAY SAU KHI DEPLOY bản app mới.
--
-- Sau file này app bản cũ KHÔNG dùng được nữa (không thêm được dữ liệu vì
-- thiếu team_id). Muốn quay lại: xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regclass('public.teams') is null then
    raise exception 'Chưa chạy file 01. Đã hủy.';
  end if;
  if (select count(*) from public.login where username = 'admin' and role = 'Admin') <> 1 then
    raise exception 'Không tìm thấy tài khoản "admin" có vai trò Admin. Đã hủy.';
  end if;
end;
$$;

-- 1. Tài khoản admin hiện có thành super admin, không thuộc đội nào.
update public.login
set role = 'SuperAdmin', team_id = null, updated_at = now()
where username = 'admin' and role = 'Admin';

-- 2. Đúng một super admin; chỉ super admin được phép không thuộc đội nào.
create unique index login_single_super_admin
  on public.login ((role = 'SuperAdmin'::public.user_role))
  where role = 'SuperAdmin'::public.user_role;

alter table public.login add constraint login_team_role_consistency
  check ((role = 'SuperAdmin'::public.user_role) = (team_id is null));

-- 3. Bỏ default tạm: từ giờ mọi dữ liệu mới phải ghi rõ thuộc đội nào.
alter table public.players       alter column team_id drop default, alter column team_id set not null;
alter table public.matches       alter column team_id drop default, alter column team_id set not null;
alter table public.contributions alter column team_id drop default, alter column team_id set not null;
alter table public.login         alter column team_id drop default;

notify pgrst, 'reload schema';

commit;

-- ---------------------------------------------------------------
-- SAU KHI CHẠY XONG: đổi mật khẩu super admin. Bỏ dấu -- ở dòng dưới, điền mật
-- khẩu mới rồi chạy RIÊNG dòng đó. Đừng lưu mật khẩu thật vào file này, vì repo
-- đang công khai.
-- ---------------------------------------------------------------
-- update public.login set password_hash = 'ĐIỀN_MẬT_KHẨU_MỚI', updated_at = now() where role = 'SuperAdmin';
