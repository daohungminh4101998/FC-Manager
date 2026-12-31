-- K — Bỏ khoản chi, export và import quỹ, ngược lại với file 12.
--
-- Thường không cần tới: quay lại code là đủ, app cũ không dùng tới các phần này. Chỉ chạy khi
-- muốn bỏ hẳn, và phải quay lại code TRƯỚC, vì trang Đóng quỹ của app mới cần các phần này.
--
-- MẤT TOÀN BỘ KHOẢN CHI. Đợt thu và giao dịch đóng quỹ không bị đụng tới. Bảng nhật ký được
-- giữ lại để tra cứu. Muốn xóa luôn: drop table private.expense_logs;
--
-- Ảnh hóa đơn thành ảnh thừa, tự mất khi người đã tải chúng tải ảnh khác. Muốn xóa ngay thì
-- xem danh sách bằng select * from public.get_unused_images('payment-proofs', ''); rồi xóa
-- trong Supabase > Storage.

begin;

set local lock_timeout = '10s';

drop function if exists public.import_fund(uuid, jsonb, boolean);
drop function if exists public.export_fund(uuid);
drop function if exists public.get_fund_summary(uuid);

-- Giống hệt bản trong file 11.
create or replace function public.get_unused_images(p_bucket text, p_prefix text) returns setof text
language sql stable set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = p_bucket
    and starts_with(o.name, p_prefix)
    and not exists (select 1 from public.players p where p.avatar_path = o.name)
    and not exists (select 1 from public.contribution_transactions t where t.proof_path = o.name);
$$;

drop table if exists public.expenses;

drop function if exists private.can_manage_fund(uuid);
drop function if exists private.check_receipt_path();
drop function if exists private.log_expense_change();
drop function if exists private.reject_expense_change();

notify pgrst, 'reload schema';

commit;
