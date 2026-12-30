-- 07 — Loại trận: thêm cột match_type cho bảng matches.
--
-- 'Normal' là trận Thường, 'Internal' là trận Nội bộ (đội tự chia nhau đá, không có kết quả).
-- Mọi trận đang có thành 'Normal', nên thống kê cũ giữ nguyên. App cũ vẫn chạy bình thường
-- sau file này, còn app mới cần có cột này mới thêm được trận: chạy file này TRƯỚC khi
-- merge code. Không phụ thuộc file 06. Chạy lại nhiều lần cũng không sao.
-- Xem supabase/README.md.

begin;

set local lock_timeout = '10s';

alter table public.matches add column if not exists match_type text not null default 'Normal';

alter table public.matches drop constraint if exists matches_match_type_check;
alter table public.matches add constraint matches_match_type_check
  check (match_type in ('Normal', 'Internal'));

-- Thống kê thắng/hòa/thua đếm mọi trận có result. Ràng buộc này giữ trận nội bộ nằm ngoài.
alter table public.matches drop constraint if exists matches_internal_no_result;
alter table public.matches add constraint matches_internal_no_result
  check (match_type <> 'Internal' or result is null);

notify pgrst, 'reload schema';

commit;
