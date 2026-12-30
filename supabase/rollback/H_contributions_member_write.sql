-- H — Cho mọi thành viên trong đội thêm, sửa, xóa đóng quỹ trở lại, ngược lại với file 09.
--
-- Chạy khi Admin không ghi được đóng quỹ sau file 09, hoặc khi quay lại code cũ và muốn cầu
-- thủ dùng lại được các nút đó. Không cần quay lại code trước: app mới chạy được với cả
-- hai kiểu quyền, chỉ là vẫn ẩn nút với cầu thủ.
-- Chỉ đổi quyền, không đụng tới dữ liệu. Muốn khóa lại thì chạy lại file 09.
-- Sau file 10, sửa và xóa giao dịch vẫn chỉ dành cho Admin, dù có chạy file này.

begin;

set local lock_timeout = '10s';

do $$
declare
  p record;
begin
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and policyname like 'fcm\_%'
      and tablename in ('contributions', 'contribution_players', 'contribution_transactions')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end;
$$;

-- Giống hệt phần đóng quỹ trong file 04.
create policy fcm_contributions_member on public.contributions for all to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()))
  with check ((select private.is_super_admin()) or team_id = (select private.my_team_id()));
create policy fcm_contribution_players_member on public.contribution_players for all to authenticated
  using (contribution_id in (select id from public.contributions))
  with check (contribution_id in (select id from public.contributions));
create policy fcm_contribution_transactions_member on public.contribution_transactions for all to authenticated
  using (contribution_id in (select id from public.contribution_players))
  with check (contribution_id in (select id from public.contribution_players));

notify pgrst, 'reload schema';

commit;
