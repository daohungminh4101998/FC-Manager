-- I — Bỏ phần tự tính số liệu và nhật ký giao dịch quỹ, ngược lại với file 10.
--
-- Thường không cần tới: quay lại code là đủ, app cũ vẫn chạy với các phần này. Chỉ chạy khi
-- muốn bỏ hẳn, và phải quay lại code TRƯỚC: app mới thu tiền, sửa hay xóa giao dịch mà không
-- có phần này thì "Đã đóng" sẽ không được tính lại.
--
-- Không đụng tới giao dịch và số liệu đang có. Bảng nhật ký được giữ lại để tra cứu, chỉ là
-- không ghi thêm nữa. Muốn xóa luôn: drop table private.contribution_transaction_logs;

begin;

set local lock_timeout = '10s';

drop trigger if exists contribution_transactions_reject_change on public.contribution_transactions;
drop trigger if exists contribution_transactions_log on public.contribution_transactions;
drop trigger if exists contribution_transactions_sync_paid on public.contribution_transactions;
drop trigger if exists contribution_players_set_paid on public.contribution_players;

drop function if exists private.reject_transaction_change();
drop function if exists private.log_transaction_change();
drop function if exists private.sync_contribution_paid();
drop function if exists private.set_contribution_paid();

notify pgrst, 'reload schema';

commit;
