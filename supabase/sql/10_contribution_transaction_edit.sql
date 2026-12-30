-- 10 — Sửa, xóa giao dịch đóng quỹ.
--
-- Từ file này database tự tính "Đã đóng" và trạng thái của từng người từ các giao dịch, ghi
-- nhật ký mỗi lần sửa, xóa, và báo lỗi khi người không phải Admin gọi thẳng API. App cũ vẫn
-- chạy bình thường sau file này, còn app mới cần nó để số liệu đúng sau khi sửa, xóa: chạy
-- file này TRƯỚC khi merge code.
--
-- Cuối file tính lại số liệu của mọi đợt thu đang có. Xem trước ai sẽ bị đổi số bằng câu
-- lệnh trong supabase/README.md.
--
-- Chạy sau file 05. Chạy lại nhiều lần không sao; chạy lại 04, 05 hay 09 thì không phải
-- chạy lại file này. Xem nhật ký:
--   select * from private.contribution_transaction_logs order by changed_at desc;

begin;

set local lock_timeout = '10s';

do $$
begin
  if to_regprocedure('private.is_admin()') is null
     or not (select relrowsecurity from pg_class where oid = 'public.contribution_transactions'::regclass) then
    raise exception 'Chưa chạy file 04 và 05, hoặc RLS đang tắt. Đã hủy.';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- 1. "Đã đóng" luôn bằng tổng các giao dịch, dù ai ghi gì vào cột này. Nhờ vậy app cũ, vốn
--    tự cộng thêm sau khi ghi giao dịch, không làm số tiền bị cộng hai lần.
--    Ở bảng contribution_transactions, contribution_id trỏ tới contribution_players.
-- ---------------------------------------------------------------
create or replace function private.set_contribution_paid() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_paid   numeric;
  v_before numeric := 0;
begin
  select coalesce(sum(amount), 0) into v_paid
  from public.contribution_transactions
  where contribution_id = new.id;

  if tg_op = 'UPDATE' then
    v_before := old.amount_paid;
  end if;

  -- Miễn giảm do người đặt tay, nên giữ nguyên cho tới khi có tiền vào hoặc ra.
  if new.status <> 'exempt' or v_paid <> v_before then
    new.status := case
      when v_paid >= new.amount_due then 'paid'
      when v_paid > 0 then 'partial'
      else 'unpaid'
    end;
  end if;
  new.amount_paid := v_paid;
  return new;
end;
$$;

drop trigger if exists contribution_players_set_paid on public.contribution_players;
create trigger contribution_players_set_paid before insert or update on public.contribution_players
  for each row execute function private.set_contribution_paid();

create or replace function private.sync_contribution_paid() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Chỉ cần chạm vào dòng, trigger ở trên tự tính. Lệnh này cũng khóa dòng đó, nên hai Admin
  -- thu tiền của cùng một người cùng lúc thì vẫn tính đủ cả hai lần.
  update public.contribution_players set amount_paid = amount_paid
  where id in (old.contribution_id, new.contribution_id);
  return null;
end;
$$;

drop trigger if exists contribution_transactions_sync_paid on public.contribution_transactions;
create trigger contribution_transactions_sync_paid
  after insert or delete or update of amount, contribution_id on public.contribution_transactions
  for each row execute function private.sync_contribution_paid();

-- ---------------------------------------------------------------
-- 2. Nhật ký sửa, xóa. Nằm ở schema private nên không đọc hay sửa được qua API. Tên được chép
--    lại, vì tài khoản, cầu thủ hay đợt thu có thể bị xóa sau đó.
-- ---------------------------------------------------------------
create table if not exists private.contribution_transaction_logs (
  id                uuid primary key default gen_random_uuid(),
  changed_at        timestamptz not null default now(),
  action            text not null check (action in ('update', 'delete')),
  changed_by        uuid,          -- trống: sửa thẳng trong Supabase, không qua app
  changed_by_name   text,
  team_id           uuid not null references public.teams (id) on delete cascade,
  contribution_name text not null,
  player_name       text not null,
  transaction_id    uuid not null,
  old_data          jsonb not null,
  new_data          jsonb          -- trống khi xóa
);
create index if not exists contribution_transaction_logs_team_id_idx
  on private.contribution_transaction_logs (team_id);
alter table private.contribution_transaction_logs enable row level security;
revoke all on private.contribution_transaction_logs from public, anon, authenticated;

create or replace function private.log_transaction_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return null;
  end if;

  insert into private.contribution_transaction_logs
    (action, changed_by, changed_by_name, team_id, contribution_name, player_name, transaction_id, old_data, new_data)
  select lower(tg_op), auth.uid(), (select username from public.login where id = auth.uid()),
         c.team_id, c.name, p.name, old.id, to_jsonb(old),
         case when tg_op = 'UPDATE' then to_jsonb(new) end
  from public.contribution_players cp
  join public.contributions c on c.id = cp.contribution_id
  join public.players p on p.id = cp.player_id
  where cp.id = old.contribution_id;
  return null;
end;
$$;

drop trigger if exists contribution_transactions_log on public.contribution_transactions;
create trigger contribution_transactions_log after update or delete on public.contribution_transactions
  for each row execute function private.log_transaction_change();

-- ---------------------------------------------------------------
-- 3. Người không phải Admin sửa, xóa giao dịch thì bị báo lỗi (API trả về 403).
--    RLS (file 09) vốn đã giữ nguyên dữ liệu, nhưng API lại báo thành công với 0 dòng.
--    Chỉ xét người gọi qua API: Edge Function chạy bằng vai trò khác.
-- ---------------------------------------------------------------
create or replace function private.reject_transaction_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not private.is_admin() then
    raise exception 'Bạn không có quyền sửa hoặc xóa giao dịch' using errcode = '42501';
  end if;
  return null;
end;
$$;

drop trigger if exists contribution_transactions_reject_change on public.contribution_transactions;
create trigger contribution_transactions_reject_change
  before update or delete on public.contribution_transactions
  for each statement execute function private.reject_transaction_change();

-- ---------------------------------------------------------------
-- 4. Tính lại số liệu đang có.
-- ---------------------------------------------------------------
update public.contribution_players set amount_paid = amount_paid;

notify pgrst, 'reload schema';

commit;
