-- C1 — Chuẩn bị trước khi nạp lại một file backups/backup-*-editor.sql.
--
-- Chỉ dùng khi A và B không cứu được. Xem supabase/README.md.
-- Gỡ những thứ khiến file backup không nạp được. Không xóa bản sao lưu nào.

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

-- File backup tạo trước đợt nhiều đội không biết các đối tượng này nên không tự xóa.
-- Với file backup tạo sau đợt này, chính nó sẽ tạo lại chúng.
drop function if exists public.delete_team(uuid);
drop table if exists public.teams cascade;

commit;
