# Database: triển khai và quay lại

Các file SQL được chạy tay: mở Supabase > SQL Editor, dán **cả file**, bấm Run. Mỗi file nằm trong một transaction, có lỗi thì database giữ nguyên.

Supabase có thể hiện cảnh báo trước khi chạy. Cảnh báo lệnh xóa ("destructive") thì cứ xác nhận. Cảnh báo bảng mới chưa bật RLS thì chọn **chạy mà không bật RLS**: app không dùng RLS, bật lên là app không đọc được bảng `teams` và không thấy đội nào. Lỡ bật thì chạy `alter table public.teams disable row level security;`.

## Triển khai nhiều đội bóng

Làm đúng thứ tự. Đẩy code lên `main` là Vercel tự deploy, nên **file `01` phải chạy trước khi merge**.

1. **Sao lưu.** GitHub > Actions > "Supabase Auto Backup" > Run workflow, đợi có file mới trong `backups/`. Đánh dấu bản code đang chạy:
   ```bash
   git fetch origin && git tag pre-multi-team origin/main && git push origin pre-multi-team
   ```
2. **Chạy `migrations/01_multi_team_expand.sql`**, rồi chạy câu kiểm tra. Cột `rls` phải là `false`, `thieu_doi` phải là `0`:
   ```sql
   select t.name, t.invite_code,
     (select relrowsecurity from pg_class where oid = 'public.teams'::regclass) as rls,
     (select count(*) from players where team_id = t.id) as cau_thu,
     (select count(*) from matches where team_id = t.id) as tran_dau,
     (select count(*) from login   where team_id = t.id) as tai_khoan,
     (select count(*) from players where team_id is null) + (select count(*) from matches where team_id is null) as thieu_doi
   from teams t;
   ```
   Mở app đang chạy, kiểm tra vẫn bình thường.
3. **Merge vào `main`**, đợi Vercel deploy xong. Đăng nhập bằng `admin`: thấy đội FC Anh Em với đủ dữ liệu.
4. **Chạy `migrations/02_multi_team_finalize.sql`.** Kiểm tra: `select username, role, team_id from login where role in ('SuperAdmin', 'Admin');` phải ra đúng một dòng `admin | SuperAdmin | NULL`. Tải lại app: `admin` vào trang Quản lý đội.
5. **Đổi mật khẩu super admin** bằng dòng lệnh ở cuối file `02` (chạy riêng dòng đó, không lưu mật khẩu vào file).
6. **Tạo tài khoản admin riêng cho FC Anh Em** trong trang Quản lý đội.

Từ bước 3, ai chưa đăng nhập sẽ không xem được dữ liệu nữa. Cầu thủ chưa có tài khoản cần mã mời của đội (trang Cầu thủ) để đăng ký.

## Quay lại bản cũ

| Lỗi xảy ra khi | Cách làm |
|---|---|
| Đang chạy `01` hoặc `02` | Không cần làm gì, transaction đã tự hủy |
| Sau `01`, chưa merge | Chạy `A` |
| Đã deploy, chưa chạy `02` | Quay lại code là đủ. Chạy thêm `A` nếu muốn gỡ hẳn |
| Sau `02` | Quay lại code, chạy `A` **ngay sau đó**, rồi đăng xuất và đăng nhập lại `admin` |
| Dữ liệu bị sai hoặc mất | Như trên, chạy thêm `B` |
| `A` hoặc `B` không chạy được | Nạp lại file backup, xem bên dưới |

**Quay lại code:** mở pull request đã merge trên GitHub > **Revert** > merge pull request vừa tạo; Vercel sẽ deploy lại bản cũ. Muốn nhanh hơn thì bấm Vercel > Deployments > Instant Rollback trước, rồi vẫn phải Revert trên GitHub. Lưu ý workflow sao lưu commit vào `main` mỗi ngày nên "bản deploy liền trước" có thể đã là bản nhiều đội: chọn đúng bản trước lúc merge.

**Các script trong `rollback/`**

- `A_revert_structure.sql`: gỡ cấu trúc nhiều đội, **giữ** dữ liệu mới của FC Anh Em. Xóa các đội khác và các admin tạo thêm khỏi app; tất cả được chụp lại trước trong schema `backup_before_rollback`.
- `B_restore_data.sql`: chạy sau `A`. Đưa dữ liệu về đúng như trước `01`, **bỏ** mọi thứ nhập sau đó (kể cả mật khẩu đã đổi).

Sau `A`, thứ duy nhất còn sót là giá trị `SuperAdmin` trong enum `user_role` (Postgres không cho xóa). App cũ không bị ảnh hưởng.

**Nạp lại file backup (cách cuối cùng)**

1. Chạy `rollback/C1_before_dump_restore.sql`.
2. Mở file `backups/backup-<ngày>-editor.sql` tạo ở bước sao lưu, **xóa 3 dòng** bắt đầu bằng `DROP SCHEMA IF EXISTS public`, `CREATE SCHEMA public`, `COMMENT ON SCHEMA public`, rồi chạy phần còn lại.
3. Chạy `rollback/C2_after_dump_restore.sql` để cấp lại quyền. Thiếu bước này app sẽ báo "permission denied".

## Dọn dẹp

Khi bản mới đã chạy ổn ít nhất 2 tuần, có thể xóa bản sao lưu trong database. Sau lệnh này không dùng được `A` và `B` nữa:

```sql
drop schema backup_multi_team cascade;
```

Muốn chạy lại `01` sau khi đã quay lại, đổi tên hai schema sao lưu cũ trước:

```sql
alter schema backup_multi_team rename to backup_multi_team_1;
alter schema backup_before_rollback rename to backup_before_rollback_1;
```
