-- C1 — Chuẩn bị trước khi nạp lại một file backup. Xem supabase/README.md.
--
-- Gỡ những thứ khiến file backup không nạp được. Không xóa bản sao lưu nào, nhưng app
-- ngừng hoạt động từ lúc này cho tới khi nạp xong backup và chạy lại file 04, 05, 07 tới 12.

begin;

-- Các bảng sao lưu đang dùng kiểu enum của schema public, làm lệnh DROP TYPE trong
-- file backup bị từ chối. Chuyển các cột đó sang text (giá trị giữ nguyên).
do $$
declare
  c record;
begin
  for c in
    select table_schema, table_name, column_name
    from information_schema.columns
    where table_schema in ('backup_multi_team', 'backup_before_rollback')
      and udt_schema = 'public'
      and data_type = 'USER-DEFINED'
  loop
    execute format('alter table %I.%I alter column %I type text',
                   c.table_schema, c.table_name, c.column_name);
  end loop;
end;
$$;

-- Khóa quyền truy cập trước khi gỡ policy, để dữ liệu không hở ra trong lúc chờ.
revoke all on all tables in schema public from anon, authenticated;

-- File backup cũ không biết các đối tượng này nên không tự xóa. File backup mới sẽ tự
-- tạo lại chúng.
do $$
declare
  p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end;
$$;
drop schema if exists private cascade;
drop function if exists public.import_fund(uuid, jsonb, boolean);
drop function if exists public.export_fund(uuid);
drop function if exists public.get_fund_summary(uuid);
drop function if exists public.update_my_profile(text, integer, text, text, text);
drop function if exists public.update_my_profile(text, integer, text, text);
drop function if exists public.get_image_folder(text, uuid);
drop function if exists public.get_unused_images(text, text);
drop function if exists public.set_invite_code(uuid, text);
drop function if exists public.check_in(uuid, text);
drop function if exists public.get_registration_info(text);
drop function if exists public.delete_team(uuid);
drop table if exists public.expenses;
drop table if exists public.teams cascade;

commit;
