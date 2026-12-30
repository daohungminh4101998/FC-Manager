-- G — Bỏ phần cầu thủ tự sửa hồ sơ, ngược lại với file 08.
--
-- Thường không cần tới: quay lại code là đủ, app cũ vẫn chạy với các phần này. Chỉ chạy khi
-- muốn bỏ hẳn, và phải quay lại code TRƯỚC, vì app mới cần hàm này để lưu hồ sơ.
-- Những gì cầu thủ đã sửa được giữ nguyên. Cầu thủ đã bị vô hiệu hóa đăng nhập lại được,
-- như trước file 08.

begin;

set local lock_timeout = '10s';

drop function if exists public.update_my_profile(text, integer, text, text);

drop trigger if exists players_reject_update on public.players;
drop trigger if exists players_sync_login on public.players;
drop function if exists private.reject_player_update();
drop function if exists private.sync_player_login();

drop index if exists public.players_active_name_key;

update public.login l set is_active = true
from public.players p
where p.id = l.player_id and not p.is_active and not l.is_active;

notify pgrst, 'reload schema';

commit;
