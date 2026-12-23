-- C2 — Chạy sau khi nạp xong file backups/backup-*-editor.sql.
--
-- File backup không lưu quyền truy cập (--no-privileges), nên thiếu bước này app có
-- thể báo "permission denied".

begin;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables    in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;
