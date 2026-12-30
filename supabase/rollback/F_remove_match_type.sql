-- F — Bỏ loại trận, ngược lại với file 07.
--
-- Thường không cần tới: quay lại code là đủ, app cũ không dùng cột này. Chỉ chạy khi muốn bỏ
-- hẳn cột, và phải quay lại code TRƯỚC, vì app mới cần cột này để thêm trận.
-- Trận nội bộ không bị xóa: chúng thành trận thường chưa có kết quả, đối thủ tên
-- "Trận nội bộ". Chạy lại file 07 thì chúng KHÔNG tự thành trận nội bộ trở lại.

begin;

set local lock_timeout = '10s';

alter table public.matches drop constraint if exists matches_internal_no_result;
alter table public.matches drop constraint if exists matches_match_type_check;
alter table public.matches drop column if exists match_type;

notify pgrst, 'reload schema';

commit;
