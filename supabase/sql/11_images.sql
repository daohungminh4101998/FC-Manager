-- 11 — Avatar cầu thủ và ảnh chứng minh đóng quỹ.
--
-- Thêm chỗ chứa ảnh (Supabase Storage), hai cột lưu đường dẫn ảnh, và quyền xem. App cũ vẫn
-- chạy bình thường sau file này, còn app mới cần nó để lưu kèm ảnh: chạy file này, deploy
-- Edge Function "images" và "accounts", rồi mới merge code.
--
-- Chạy sau file 08, và chạy lại mỗi khi chạy lại file 05 (file đó thu hồi quyền gọi mọi hàm)
-- hoặc nạp lại backup (backup không gồm quyền xem ảnh). Chạy lại nhiều lần không sao.
-- Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regprocedure('public.update_my_profile(text, integer, text, text)') is null
     or not (select relrowsecurity from pg_class where oid = 'public.contribution_transactions'::regclass) then
    raise exception 'Chưa chạy file 04, 05 và 08, hoặc RLS đang tắt. Đã hủy.';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. Chỉ lưu đường dẫn, dạng <đội>/<tài khoản tải lên>/<ngẫu nhiên>.jpg. Trống: không có ảnh.
--    Hai dòng không dùng chung một file, vì đổi ảnh là xóa file cũ.
-- ---------------------------------------------------------------
alter table public.players add column if not exists avatar_path text;
alter table public.contribution_transactions add column if not exists proof_path text;

create unique index if not exists players_avatar_path_key
  on public.players (avatar_path);
create unique index if not exists contribution_transactions_proof_path_key
  on public.contribution_transactions (proof_path);

-- ---------------------------------------------------------------
-- 2. Nơi chứa file. Avatar công khai: ai có link đều xem được, nhưng tên file ngẫu nhiên và
--    không liệt kê được. Ảnh chứng minh thì riêng tư.
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars',        'avatars',        true,  1048576, array['image/jpeg']),
  ('payment-proofs', 'payment-proofs', false, 1048576, array['image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Cả đội xem được ảnh chứng minh của đội mình, chỉ bằng phiên đăng nhập: không cho tạo link
-- chia sẻ, vì ai cầm link đó cũng mở được, kể cả sau khi rời đội.
-- Cố ý không có policy nào cho thêm, sửa, xóa: mọi file phải đi qua Edge Function "images",
-- nơi kiểm tra nội dung file.
drop policy if exists fcm_payment_proofs_view on storage.objects;
create policy fcm_payment_proofs_view on storage.objects for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and storage.allow_any_operation(array['object.get_authenticated', 'object.get_authenticated_info'])
    and ((select private.is_super_admin())
         or (storage.foldername(name))[1] = (select private.my_team_id())::text)
  );

-- ---------------------------------------------------------------
-- 3. Đường dẫn ghi vào bảng phải là file có thật, nằm trong thư mục của đúng đội đó. Thiếu
--    phần này, Admin gọi thẳng API có thể trỏ sang ảnh của đội khác.
-- ---------------------------------------------------------------
create or replace function private.check_image_path() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_bucket text;
  v_path   text;
  v_team   uuid;
begin
  if tg_table_name = 'players' then
    v_bucket := 'avatars';
    v_path   := new.avatar_path;
    v_team   := new.team_id;
  else
    v_bucket := 'payment-proofs';
    v_path   := new.proof_path;
    select c.team_id into v_team
    from public.contribution_players cp
    join public.contributions c on c.id = cp.contribution_id
    where cp.id = new.contribution_id;
  end if;

  if v_path is not null
     and (split_part(v_path, '/', 1) is distinct from v_team::text
          or not exists (select 1 from storage.objects where bucket_id = v_bucket and name = v_path)) then
    raise exception 'Ảnh không còn tồn tại, vui lòng chọn lại ảnh' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists players_check_image_path on public.players;
create trigger players_check_image_path
  before insert or update of avatar_path, team_id on public.players
  for each row execute function private.check_image_path();

drop trigger if exists contribution_transactions_check_image_path on public.contribution_transactions;
create trigger contribution_transactions_check_image_path
  before insert or update of proof_path, contribution_id on public.contribution_transactions
  for each row execute function private.check_image_path();

-- ---------------------------------------------------------------
-- 4. Hàm cho Edge Function "images".
-- ---------------------------------------------------------------

-- Thư mục mà người đang gọi được tải ảnh vào. Ảnh chứng minh: Admin của đội. Avatar: thêm cầu
-- thủ của đội. Tải lên chưa làm đổi avatar của ai: việc đó do quyền sửa bảng players quyết định.
create or replace function public.get_image_folder(p_bucket text, p_team_id uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_allowed boolean :=
    p_bucket in ('avatars', 'payment-proofs')
    and exists (select 1 from public.teams where id = p_team_id)
    and (private.is_super_admin()
         or (p_team_id = private.my_team_id()
             and (private.is_admin() or (p_bucket = 'avatars' and private.my_player_id() is not null))));
begin
  if v_allowed is not true then
    raise exception 'Bạn không có quyền tải ảnh này' using errcode = '42501';
  end if;
  return p_team_id || '/' || auth.uid();
end;
$$;

-- File không còn dòng nào dùng tới. Edge Function chỉ xóa những file hàm này trả về.
-- Đã có khoản chi thì giữ nguyên bản ở file 12: bản dưới đây không biết ảnh hóa đơn, nên ghi đè
-- là ảnh hóa đơn đang dùng bị xóa.
do $do$
begin
  if to_regclass('public.expenses') is not null
     and to_regprocedure('public.get_unused_images(text, text)') is not null then
    return;
  end if;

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
end;
$do$;

-- ---------------------------------------------------------------
-- 5. Cầu thủ lưu hồ sơ kèm avatar mới, hoặc xóa avatar (p_avatar_path trống). Hồ sơ và ảnh
--    cùng được lưu hoặc cùng không. Không đổi ảnh thì app gọi bản 4 tham số ở file 08.
-- ---------------------------------------------------------------
create or replace function public.update_my_profile(
  p_name text, p_jersey_number integer, p_position text, p_phone text, p_avatar_path text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.update_my_profile(p_name, p_jersey_number, p_position, p_phone);
  update public.players set avatar_path = p_avatar_path where id = private.my_player_id();
end;
$$;

revoke execute on function public.get_image_folder(text, uuid)                       from public, anon;
revoke execute on function public.get_unused_images(text, text)                      from public, anon, authenticated;
revoke execute on function public.update_my_profile(text, integer, text, text, text) from public, anon;
grant execute on function public.get_image_folder(text, uuid)                        to authenticated;
grant execute on function public.get_unused_images(text, text)                       to service_role;
grant execute on function public.update_my_profile(text, integer, text, text, text)  to authenticated;

notify pgrst, 'reload schema';

commit;
