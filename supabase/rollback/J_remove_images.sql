-- J — Bỏ avatar và ảnh chứng minh đóng quỹ, ngược lại với file 11.
--
-- Thường không cần tới: quay lại code là đủ, app cũ không dùng tới các phần này. Chỉ chạy khi
-- muốn bỏ hẳn, và phải quay lại code TRƯỚC, vì app mới cần các phần này để lưu kèm ảnh.
--
-- Mất hẳn đường dẫn ảnh đang có, nên không nối lại ảnh cũ được. File ảnh vẫn còn, vì SQL không
-- xóa được file: vào Supabase > Storage, xóa hai bucket "avatars" và "payment-proofs".

begin;

set local lock_timeout = '10s';

drop policy if exists fcm_payment_proofs_view on storage.objects;

drop trigger if exists players_check_image_path on public.players;
drop trigger if exists contribution_transactions_check_image_path on public.contribution_transactions;
drop function if exists private.check_image_path();

drop function if exists public.update_my_profile(text, integer, text, text, text);
drop function if exists public.get_image_folder(text, uuid);
drop function if exists public.get_unused_images(text, text);

alter table public.players drop column if exists avatar_path;
alter table public.contribution_transactions drop column if exists proof_path;

notify pgrst, 'reload schema';

commit;
