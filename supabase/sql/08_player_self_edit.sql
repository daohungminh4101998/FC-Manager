-- 08 — Cầu thủ tự sửa hồ sơ của mình.
--
-- Thêm hàm update_my_profile cho app, chặn trùng họ tên trong đội, và khóa tài khoản của
-- cầu thủ bị vô hiệu hóa. App cũ vẫn chạy bình thường sau file này, còn app mới cần hàm
-- này mới lưu được hồ sơ: chạy file này TRƯỚC khi merge code.
--
-- Chạy sau file 05, và chạy lại mỗi khi chạy lại file 05 (file đó thu hồi quyền gọi mọi
-- hàm). Chạy lại nhiều lần cũng không sao. Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regprocedure('private.my_account()') is null then
    raise exception 'Chưa chạy file 04 và 05. Đã hủy.';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. Cầu thủ đang hoạt động trong một đội không được trùng họ tên, ai nhập cũng vậy.
--    Bỏ qua hoa thường và khoảng trắng thừa; khác dấu là tên khác.
-- ---------------------------------------------------------------
do $$
declare
  ten text;
begin
  select string_agg(format('%s (đội %s)', trung.ten, t.name), ', ') into ten
  from (
    select p.team_id, string_agg(p.name, ' / ') as ten
    from public.players p
    where p.is_active
    group by p.team_id, lower(btrim(regexp_replace(normalize(p.name, NFC), '\s+', ' ', 'g')))
    having count(*) > 1
  ) trung
  join public.teams t on t.id = trung.team_id;
  if ten is not null then
    raise exception 'Có cầu thủ đang hoạt động trùng họ tên: %. Đổi tên ở trang Cầu thủ rồi chạy lại. Đã hủy.', ten;
  end if;
end;
$$;

create unique index if not exists players_active_name_key on public.players
  (team_id, lower(btrim(regexp_replace(normalize(name, NFC), '\s+', ' ', 'g'))))
  where is_active;

-- ---------------------------------------------------------------
-- 2. Cầu thủ bị vô hiệu hóa thì không đăng nhập được, kích hoạt lại thì đăng nhập được.
--    Dùng chính cột khóa tài khoản, nên RLS, app và Edge Function tự chặn theo.
-- ---------------------------------------------------------------
create or replace function private.sync_player_login() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.login set is_active = new.is_active where player_id = new.id;
  return null;
end;
$$;

drop trigger if exists players_sync_login on public.players;
create trigger players_sync_login after update of is_active on public.players
  for each row when (old.is_active is distinct from new.is_active)
  execute function private.sync_player_login();

update public.login l set is_active = false
from public.players p
where p.id = l.player_id and not p.is_active and l.is_active;

-- ---------------------------------------------------------------
-- 3. Người không phải Admin sửa thẳng bảng players thì bị báo lỗi (API trả về 403).
--    RLS vốn đã giữ nguyên dữ liệu, nhưng API lại báo thành công với 0 dòng.
--    Chỉ xét người gọi qua API: hàm security definer và Edge Function chạy bằng vai trò khác.
-- ---------------------------------------------------------------
create or replace function private.reject_player_update() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not private.is_admin() then
    raise exception 'Bạn không có quyền sửa thông tin cầu thủ' using errcode = '42501';
  end if;
  return null;
end;
$$;

drop trigger if exists players_reject_update on public.players;
create trigger players_reject_update before update on public.players
  for each statement execute function private.reject_player_update();

-- ---------------------------------------------------------------
-- 4. Hàm app gọi. "Của mình" lấy từ phiên đăng nhập, và chỉ có đúng 4 trường được sửa:
--    muốn cho sửa thêm trường nào thì phải thêm vào đây.
-- ---------------------------------------------------------------
create or replace function public.update_my_profile(
  p_name text, p_jersey_number integer, p_position text, p_phone text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_player uuid := private.my_player_id();
  v_name   text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  v_phone  text := coalesce(btrim(p_phone), '');
begin
  if v_player is null then
    raise exception 'Bạn không có quyền sửa hồ sơ này' using errcode = '42501';
  end if;

  if v_name is null or length(v_name) not between 1 and 100 then
    raise exception 'Họ tên phải có từ 1 đến 100 ký tự' using errcode = '22023';
  end if;
  if p_jersey_number is null or p_jersey_number not between 1 and 99 then
    raise exception 'Số áo phải từ 1 đến 99' using errcode = '22023';
  end if;
  if p_position is null or p_position not in ('GK', 'DEF', 'MID', 'FWD') then
    raise exception 'Vị trí không hợp lệ' using errcode = '22023';
  end if;
  if length(v_phone) > 20 then
    raise exception 'Số điện thoại tối đa 20 ký tự' using errcode = '22023';
  end if;

  update public.players
  set name = v_name, "jerseyNumber" = p_jersey_number, "position" = p_position, phone = v_phone
  where id = v_player;
end;
$$;

revoke execute on function public.update_my_profile(text, integer, text, text) from public, anon;
grant execute on function public.update_my_profile(text, integer, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
