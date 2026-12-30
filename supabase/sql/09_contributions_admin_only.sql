-- 09 — Đóng quỹ: chỉ Admin của đội và SuperAdmin được thêm, sửa, xóa. Cả đội vẫn xem được.
--
-- Trước file này mọi thành viên trong đội đều ghi được vào ba bảng đóng quỹ. App mới đã ẩn
-- các nút đó với cầu thủ, còn app cũ vẫn hiện nhưng bấm vào không có tác dụng: chạy file này
-- xong thì merge code ngay.
--
-- Chỉ đổi quyền, không đụng tới dữ liệu. Chạy sau file 05, và chạy lại mỗi khi chạy lại
-- file 04 (file đó tạo lại quyền cũ). Chạy lại nhiều lần cũng không sao.
-- Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
begin
  -- RLS đang tắt thì các quyền bên dưới không có tác dụng gì.
  if to_regprocedure('private.is_admin()') is null
     or exists (select 1 from pg_class
                where oid in ('public.contributions'::regclass, 'public.contribution_players'::regclass,
                              'public.contribution_transactions'::regclass)
                  and not relrowsecurity) then
    raise exception 'Chưa chạy file 04 và 05, hoặc RLS đang tắt. Đã hủy.';
  end if;
end;
$$;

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

create policy fcm_contributions_view on public.contributions for select to authenticated
  using ((select private.is_super_admin()) or team_id = (select private.my_team_id()));
create policy fcm_contributions_manage on public.contributions for all to authenticated
  using ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())))
  with check ((select private.is_super_admin()) or ((select private.is_admin()) and team_id = (select private.my_team_id())));

-- Bảng con không có team_id. Câu truy vấn con bên dưới cũng bị RLS của bảng cha lọc,
-- nên "nằm trong danh sách mình thấy" nghĩa là "thuộc đội mình".
create policy fcm_contribution_players_view on public.contribution_players for select to authenticated
  using (contribution_id in (select id from public.contributions));
create policy fcm_contribution_players_manage on public.contribution_players for all to authenticated
  using ((select private.is_admin()) and contribution_id in (select id from public.contributions))
  with check ((select private.is_admin()) and contribution_id in (select id from public.contributions));

-- Ở bảng này, contribution_id trỏ tới contribution_players chứ không phải contributions.
create policy fcm_contribution_transactions_view on public.contribution_transactions for select to authenticated
  using (contribution_id in (select id from public.contribution_players));
create policy fcm_contribution_transactions_manage on public.contribution_transactions for all to authenticated
  using ((select private.is_admin()) and contribution_id in (select id from public.contribution_players))
  with check ((select private.is_admin()) and contribution_id in (select id from public.contribution_players));

notify pgrst, 'reload schema';

commit;
