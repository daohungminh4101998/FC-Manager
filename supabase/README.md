# Database: triển khai và quay lại

Các file SQL được chạy tay: mở Supabase > SQL Editor, dán **cả file**, bấm Run. Mỗi file nằm trong một transaction, có lỗi thì database giữ nguyên. Supabase cảnh báo lệnh xóa ("destructive") thì cứ xác nhận.

- `sql/`: chạy theo thứ tự số. `01`, `02` (nhiều đội bóng) đã chạy xong, chỉ còn trong lịch sử git. Không có file `03`.
- **Không đặt file SQL trong `supabase/migrations/`.** Supabase đang nối với repo này trên GitHub và tự chạy mọi file trong thư mục đó lên production khi có merge vào `main`.
- `functions/accounts/`: Edge Function đăng ký, đổi và đặt lại mật khẩu, tạo và xóa Admin, xóa vĩnh viễn đội.
- `functions/images/`: Edge Function tải ảnh lên và xóa ảnh không dùng nữa.
- `rollback/`: các script quay lại.
- `config.jsonc`: chỉ để chạy trên máy và deploy function. **Không chạy `supabase config push`**: lệnh đó ghi đè cài đặt của production.

## File backup

Repo công khai nên workflow "Supabase Auto Backup" chỉ commit bản đã mã hóa: `backups/backup-<ngày>.sql.cms`. Mã hóa bằng chứng chỉ công khai `backups/backup-public-cert.pem`; chỉ người giữ khóa riêng mới mở được. **Mất khóa riêng là mất toàn bộ backup**, nên khóa và passphrase phải được lưu ở ít nhất hai nơi, không bao giờ commit.

Chỉ người giữ khóa riêng mới cần giải mã. Thành viên khác vẫn pull code và làm việc bình thường, không cần khóa.

### Giải mã trên macOS, Linux

Khóa riêng mặc định ở `~/fc-backup-private.pem`. Để ở chỗ khác thì khai báo một lần rồi mở Terminal mới:

```bash
echo 'export FC_BACKUP_KEY="$HOME/<đường dẫn>/fc-backup-private.pem"' >> ~/.zshrc
```

Giải mã bản mới nhất, nhập passphrase khi được hỏi:

```bash
git pull origin main
bash scripts/decrypt-backup.sh "$(ls backups/*.sql.cms | tail -1)" ~/fc-backup-test
```

Script tạo hai file, bản `.sql` và bản `-editor.sql` để dán vào SQL Editor. Hai file này **chưa mã hóa**, dùng xong thì xóa:

```bash
rm -r ~/fc-backup-test
```

### Giải mã trên Windows

1. Cài [Git for Windows](https://gitforwindows.org), đã kèm sẵn Git Bash và openssl.
2. Mở **Git Bash** (không dùng CMD hay PowerShell) trong thư mục repo, chỉ đường dẫn tới khóa riêng:
   ```bash
   export FC_BACKUP_KEY="/c/Users/<tên>/fc-backup-private.pem"
   ```
3. Chạy các lệnh giải mã và xóa y như phần macOS, Linux ở trên.

| Lỗi trên Windows | Cách làm |
|---|---|
| `set: pipefail: invalid option name` hoặc `$'\r': command not found` | Script được tải về trước khi repo có `.gitattributes`. Tải lại: `rm scripts/decrypt-backup.sh && git checkout -- scripts/decrypt-backup.sh` |
| Đứng im, không hỏi passphrase | Thêm `winpty` vào đầu lệnh: `winpty bash scripts/decrypt-backup.sh ...` |

### Tạo khóa mới

Chỉ làm khi khóa bị lộ, trên macOS hoặc Linux. Các bản backup cũ vẫn cần khóa cũ để mở.

```bash
openssl req -x509 -newkey rsa:4096 -days 36500 -subj "/CN=fc-manager-backup" \
  -keyout ~/fc-backup-private.pem -out backups/backup-public-cert.pem
```

## Nếu backup mã hóa gặp lỗi

| Lỗi xảy ra khi | Cách làm |
|---|---|
| Workflow backup báo lỗi | Không có gì bị lộ hay mất, chỉ thiếu bản backup hôm đó. Sửa rồi chạy lại. **Không revert `backup.yml`**: bản cũ sẽ lại đưa mật khẩu lên repo công khai |
| Cần lại một file backup `.sql` cũ đã xóa khỏi `backups/` | Chạy lệnh bên dưới |

```bash
# Lấy từ lịch sử git, lưu ra ngoài repo
F=backups/backup-<ngày>.sql
git show "$(git log -1 --diff-filter=D --format=%h -- "$F")^:$F" > ~/"$(basename "$F")"
```

## Chuyển sang Supabase Auth và RLS

Chọn một buổi tối không có trận. Tới hết bước 6, app cũ vẫn chạy bình thường. Đẩy code lên `main` là Vercel tự deploy, nên **không merge trước bước 6**.

1. **Sao lưu.** GitHub > Actions > "Supabase Auto Backup" > Run workflow, rồi giải mã thử file mới.
2. **Chạy `sql/04_auth_expand.sql`.**
3. **Cài đặt Supabase > Authentication > Sign In / Providers:**
   - Tắt "Allow new users to sign up". Tài khoản chỉ được tạo qua mã mời hoặc bởi SuperAdmin.
   - Provider Email: **để bật**, "Minimum password length" là 6, không yêu cầu thêm loại ký tự.
4. **Deploy Edge Function** từ thư mục repo, ở nhánh có code mới. `<ref>` là phần `xxxx` trong `https://xxxx.supabase.co`:
   ```bash
   npx supabase login
   npx supabase functions deploy accounts --project-ref <ref> --no-verify-jwt --use-api
   ```
5. **Chuyển tài khoản.** Lấy secret key ở Supabase > Project Settings > API Keys. Script hỏi địa chỉ project và secret key, rồi in mật khẩu tạm **một lần duy nhất**: lưu ngay vào trình quản lý mật khẩu. Cần Node 22.18 trở lên.
   ```bash
   npm ci
   node scripts/migrate-accounts.mjs
   ```
6. **Merge vào `main`**, đợi Vercel deploy xong. Đăng nhập bằng SuperAdmin và một Admin với mật khẩu tạm, đổi mật khẩu, xem đủ dữ liệu.
7. **Chạy `sql/05_auth_enforce.sql`.** Báo "Còn ... tài khoản chưa chuyển" nghĩa là có người vừa đăng ký bằng app cũ: chạy lại bước 5 rồi chạy lại file này.
8. **Kiểm tra**, rồi gửi mật khẩu tạm riêng cho từng người:
   - Lệnh này phải trả về lỗi `permission denied`, không được trả về dữ liệu. `<key>` là `VITE_PRIVATE_KEY`:
     ```bash
     curl -s "https://<ref>.supabase.co/rest/v1/login?select=username" -H "apikey: <key>"
     ```
   - Supabase > Advisors > Security: không còn cảnh báo bảng chưa bật RLS.
   - Chạy lại workflow backup và giải mã thử: file mới phải có các dòng `INSERT INTO auth.users`. Thiếu phần này thì nạp lại backup xong sẽ không ai đăng nhập được.
   - Hôm sau: `backups/` có thêm file `.sql.cms`, và `select jobname, schedule, active from cron.job;` cho kết quả như trước.
9. **Sau khoảng 1 tuần ổn định: chạy `sql/06_auth_cleanup.sql`** để xóa hẳn mật khẩu cũ. Từ đây không quay về app cũ được nữa.

Ai đang mở sẵn app cũ sẽ gặp lỗi sau bước 7 cho tới khi tải lại trang.

## Thêm loại trận "Nội bộ"

File `07` không phụ thuộc file `06`, chạy trước hay sau `06` đều được.

1. **Sao lưu**: chạy workflow "Supabase Auto Backup".
2. **Chạy `sql/07_match_type.sql`.** App cũ vẫn chạy bình thường sau bước này.
3. **Merge vào `main`.** Không merge trước bước 2: app mới sẽ không thêm được trận vì chưa có cột `match_type`.

App không cho đổi loại trận sau khi tạo. Muốn đổi một trận cũ sang nội bộ mà giữ điểm danh và bàn thắng thì chạy lệnh dưới, kết quả của trận đó sẽ bị xóa:

```sql
update public.matches set match_type = 'Internal', opponent = 'Trận nội bộ', result = null where id = '<id trận>';
```

Quay lại: chỉ cần revert code, giữ cột này không ảnh hưởng app cũ. Muốn bỏ hẳn cột thì revert code trước, rồi chạy `rollback/F_remove_match_type.sql`.

## Cầu thủ tự sửa hồ sơ

1. **Sao lưu**: chạy workflow "Supabase Auto Backup".
2. **Chạy `sql/08_player_self_edit.sql`.** App cũ vẫn chạy bình thường sau bước này. Từ lúc này:
   - Hai cầu thủ đang hoạt động trong một đội không được trùng họ tên. Đang có tên trùng thì file báo lỗi kèm danh sách và không đổi gì: đổi tên ở trang Cầu thủ rồi chạy lại.
   - Cầu thủ đã bị vô hiệu hóa không đăng nhập được nữa, kể cả người bị vô hiệu hóa từ trước.
3. **Merge vào `main`.** Không merge trước bước 2: cầu thủ sẽ không lưu được hồ sơ vì chưa có hàm `update_my_profile`.

**Mỗi lần chạy lại `05` phải chạy lại `08`, `11` và `12`**, vì `05` thu hồi quyền gọi mọi hàm nó không biết.

Quay lại: chỉ cần revert code, giữ các phần này không ảnh hưởng app cũ. Muốn bỏ hẳn thì revert code trước, rồi chạy `rollback/G_remove_player_self_edit.sql`.

## Chỉ Admin được ghi đóng quỹ

File `09` chỉ đổi quyền ở database, không đụng tới dữ liệu: cả đội vẫn xem được đóng quỹ, còn thêm, sửa, xóa thì chỉ Admin của đội và SuperAdmin.

1. **Chạy `sql/09_contributions_admin_only.sql`.**
2. **Merge vào `main` ngay sau đó.** App mới ẩn các nút đó với cầu thủ; trong lúc chờ Vercel, app cũ vẫn hiện nút nhưng bấm vào không có tác dụng.

**Mỗi lần chạy lại `04` phải chạy lại `09` và `12`**, vì `04` tạo lại quyền cũ, cho mọi thành viên ghi, và xóa quyền xem, ghi khoản chi.

Quay lại: chạy `rollback/H_contributions_member_write.sql`, không cần revert code trước.

## Sửa, xóa giao dịch quỹ

Sau file `10`, database tự tính "Đã đóng" và trạng thái của từng người từ các giao dịch, và ghi nhật ký mỗi lần sửa, xóa.

1. **Sao lưu**: chạy workflow "Supabase Auto Backup".
2. **Xem ai sẽ bị đổi số.** File `10` tính lại mọi đợt thu đang có. Câu lệnh này chỉ đọc, liệt kê người có "Đã đóng" đang lưu khác với tổng giao dịch; không có dòng nào nghĩa là không ai bị đổi:
   ```sql
   select t.name as doi, c.name as dot_thu, p.name as cau_thu,
          cp.amount_paid as dang_luu, g.tong as tong_giao_dich, g.so_lan as so_giao_dich
   from public.contribution_players cp
   join public.contributions c on c.id = cp.contribution_id
   join public.teams t on t.id = c.team_id
   join public.players p on p.id = cp.player_id
   cross join lateral (
     select coalesce(sum(x.amount), 0) as tong, count(*) as so_lan
     from public.contribution_transactions x where x.contribution_id = cp.id
   ) g
   where cp.amount_paid <> g.tong
   order by 1, 2, 3;
   ```
   Sau `10`, `dang_luu` sẽ thành `tong_giao_dich`. Ai đã đóng thật mà thiếu giao dịch thì ghi bổ sung vào bảng `contribution_transactions` trước. Giao dịch bị ghi trùng thì xóa trong app sau khi merge.
3. **Chạy `sql/10_contribution_transaction_edit.sql`.** App cũ vẫn chạy bình thường sau bước này.
4. **Merge vào `main`.** Không merge trước bước 3: thu tiền, sửa hay xóa giao dịch sẽ không tính lại "Đã đóng".

Chạy lại `04`, `05` hay `09` thì không phải chạy lại `10`.

Xem nhật ký (ai, lúc nào, giá trị cũ và mới). Không đọc được qua app hay API. `changed_by` trống nghĩa là sửa thẳng trong Supabase:

```sql
select * from private.contribution_transaction_logs order by changed_at desc;
```

Quay lại: chỉ cần revert code. Muốn bỏ hẳn thì revert code trước, rồi chạy `rollback/I_remove_transaction_edit.sql`.

## Avatar và ảnh chứng minh đóng quỹ

Ảnh nằm trong Supabase Storage: bucket `avatars` công khai (ai có link đều xem được, tên file ngẫu nhiên), bucket `payment-proofs` riêng tư (chỉ người trong đội, bằng phiên đăng nhập). Database chỉ lưu đường dẫn. Không có key hay biến môi trường nào phải đặt.

1. **Xem hạn mức**: Supabase > Organization > Usage. Gói miễn phí có 1 GB, tính chung cho cả organization. Vượt quá lâu thì **cả app** bị lỗi 402, không riêng phần ảnh.
2. **Sao lưu**: chạy workflow "Supabase Auto Backup".
3. **Chạy `sql/11_images.sql`.** App cũ vẫn chạy bình thường sau bước này.
4. **Deploy hai Edge Function**:
   ```bash
   npx supabase functions deploy images accounts --project-ref <ref> --no-verify-jwt --use-api
   ```
5. **Merge vào `main`.** Merge trước bước 3 hoặc 4 thì app vẫn dùng được, chỉ là lưu kèm ảnh sẽ báo lỗi.
6. **Thử trên iPhone thật**: chọn ảnh trong thư viện làm avatar. Ảnh HEIC phải được máy tự đổi sang JPG.

**Mỗi lần chạy lại `05`, hoặc nạp lại backup, phải chạy lại `11`.**

Backup hằng ngày **không gồm file ảnh**, chỉ có đường dẫn. Nạp lại backup cũ thì ảnh đã xóa sau ngày đó không còn: avatar về chữ cái đầu, ảnh chứng minh báo "Không tìm thấy ảnh này".

Xem dung lượng đang dùng, và các file không còn ai dùng (bình thường chỉ có vài file, tự mất khi người đã tải chúng tải ảnh khác):

```sql
select bucket_id, count(*) as so_file, pg_size_pretty(sum((metadata->>'size')::bigint)) as dung_luong
from storage.objects group by bucket_id;

select * from public.get_unused_images('payment-proofs', '');
```

Xóa file bằng tay thì dùng Supabase > Storage, không dùng SQL: SQL không xóa được file.

Quay lại: chỉ cần revert code. Muốn bỏ hẳn thì revert code trước, rồi chạy `rollback/J_remove_images.sql`. Đã chạy `12` thì chạy `rollback/K_remove_expenses.sql` trước `J`.

## Khoản chi, export và import quỹ

File `12` chỉ thêm bảng và hàm mới, không đổi dữ liệu đang có. Ảnh hóa đơn dùng chung bucket `payment-proofs`, nên không phải deploy lại Edge Function.

1. **Sao lưu**: chạy workflow "Supabase Auto Backup".
2. **Chạy `sql/12_fund_expenses.sql`.** App cũ vẫn chạy bình thường sau bước này.
3. **Merge vào `main`.** Không merge trước bước 2: trang Đóng quỹ sẽ không mở được vì chưa có bảng và hàm mới.
4. **Nhập các khoản đã chi từ trước**, hoặc một khoản gộp. Chưa nhập thì "Quỹ còn lại" cao hơn tiền thật.
5. **Bấm Export CSV** để có bản sao lưu đầu tiên. App báo ngay nếu trong file có chỗ sẽ không import lại được, thường do dữ liệu cũ bất thường. Câu lệnh này chỉ đọc, liệt kê các lần đóng như vậy (số âm, số lẻ, hình thức lạ):
   ```sql
   select t.name as doi, c.name as dot_thu, p.name as cau_thu, x.amount, x.method, x.paid_at
   from public.contribution_transactions x
   join public.contribution_players cp on cp.id = x.contribution_id
   join public.contributions c on c.id = cp.contribution_id
   join public.teams t on t.id = c.team_id
   join public.players p on p.id = cp.player_id
   where x.amount < 0 or x.amount <> trunc(x.amount)
      or x.method is null or x.method::text not in ('cash', 'bank_transfer', 'other')
   order by 1, 2, 3;
   ```

**Mỗi lần chạy lại `04` hoặc `05`, hoặc nạp lại backup, phải chạy lại `12`.**

Về file CSV:

- **Chỉ import được khi đội không còn đợt thu và khoản chi nào.** Mất một phần, ví dụ xóa nhầm một khoản chi, thì không khôi phục bằng CSV được: xem nhật ký bên dưới rồi nhập lại tay.
- **Giữ nguyên file gốc.** Muốn chỉnh sửa thì làm trên bản sao: Excel lưu lại có thể đổi ghi chú kiểu `1/2` thành ngày mà import không nhận ra.
- **Không commit file này.** Nó có tên và tình trạng đóng tiền của mọi người, không mã hóa, mà repo thì công khai.
- File không có ảnh. File backup hằng ngày vẫn cần, vì CSV chỉ có dữ liệu quỹ.

Xem nhật ký sửa, xóa khoản chi. Không đọc được qua app hay API. `changed_by` trống nghĩa là sửa thẳng trong Supabase:

```sql
select * from private.expense_logs order by changed_at desc;
```

Quay lại: chỉ cần revert code. Muốn bỏ hẳn thì revert code trước, rồi chạy `rollback/K_remove_expenses.sql` (**mất toàn bộ khoản chi**).

## Quay lại

| Lỗi xảy ra khi | Cách làm |
|---|---|
| Đang chạy `04`, `05` hoặc `06` | Không cần làm gì, transaction đã tự hủy |
| Sau `04`, hoặc sau khi chuyển tài khoản | Không cần làm gì, app cũ không dùng tới các phần này |
| Đã deploy app mới, chưa chạy `05` | Quay lại code |
| Sau `05`, có màn hình thiếu dữ liệu hoặc không lưu được | Chạy `D`. Sửa policy trong file `04` (đóng quỹ: file `09`), chạy lại `04`, `05`, `08`, `09`, `11` rồi `12` là khóa lại |
| Sau `05`, app mới hỏng nặng | Chạy `E`, rồi quay lại code |
| Sau `06` | Không về app cũ được. Vẫn dùng được `D`; cuối cùng là nạp lại file backup |

- `rollback/D_disable_rls.sql`: vẫn dùng app mới, người chưa đăng nhập vẫn bị chặn, nhưng mọi người đã đăng nhập xem và sửa được dữ liệu của mọi đội. Chỉ để tạm.
- `rollback/E_back_to_old_app.sql`: về hẳn app cũ. **Mở lại toàn bộ lỗ hổng cũ**, chỉ dùng khi không còn cách khác. Không mất dữ liệu đã nhập. Mọi người dùng lại mật khẩu cũ; tài khoản tạo từ app mới phải được đặt mật khẩu bằng SQL (lệnh ở cuối file). Nút "Xóa vĩnh viễn" đội sẽ báo lỗi. Muốn đi tiếp thì làm lại từ bước 5.

**Quay lại code:** mở pull request đã merge trên GitHub > **Revert** > merge pull request vừa tạo; Vercel sẽ deploy lại bản cũ. Revert xong kiểm tra `backup.yml` **không** bị đổi về bản chưa mã hóa.

### Nạp lại file backup (cách cuối cùng)

App ngừng hoạt động trong lúc làm. Dùng được cho cả project Supabase trống.

1. Chạy `rollback/C1_before_dump_restore.sql`.
2. Giải mã file backup (xem mục File backup), chạy cả file `-editor.sql`. File `-editor.sql` tạo từ trước ngày 24/12/2026 thì phải tự xóa 3 dòng bắt đầu bằng `DROP SCHEMA IF EXISTS public`, `CREATE SCHEMA public`, `COMMENT ON SCHEMA public`.
3. Chạy lại `sql/04_auth_expand.sql`.
4. Chạy `node scripts/migrate-accounts.mjs`. Người đã có mật khẩu trong backup giữ nguyên mật khẩu; ai chưa có thì được cấp mật khẩu tạm.
5. Chạy lại `sql/05_auth_enforce.sql`. Project trống thì phải làm cả bước 3 và 4 của phần trên.
6. Chạy lại `sql/07_match_type.sql`. Bắt buộc khi file backup được tạo trước lúc chạy `07`; chạy thừa cũng không sao.
7. Chạy lại `sql/08_player_self_edit.sql`. Luôn bắt buộc, vì bước 5 vừa thu hồi quyền gọi hàm.
8. Chạy lại `sql/09_contributions_admin_only.sql`. Luôn bắt buộc, vì bước 3 vừa cho mọi thành viên ghi đóng quỹ trở lại.
9. Chạy lại `sql/10_contribution_transaction_edit.sql`. Bắt buộc khi file backup được tạo trước lúc chạy `10`; chạy thừa cũng không sao.
10. Chạy lại `sql/11_images.sql`. Luôn bắt buộc, vì quyền xem ảnh không nằm trong backup.
11. Chạy lại `sql/12_fund_expenses.sql`. Luôn bắt buộc, vì bước 3 và 5 vừa bỏ quyền trên khoản chi và các hàm của quỹ.

## Việc thường gặp

| Cần làm | Cách làm |
|---|---|
| Cầu thủ quên mật khẩu | Admin đội: trang Cầu thủ > biểu tượng chìa khóa |
| Admin quên mật khẩu | SuperAdmin: trang Quản lý đội > Tài khoản admin |
| Nghi tài khoản Admin bị chiếm | Khóa trước (có hiệu lực ngay), đặt lại mật khẩu, rồi mở khóa |
| SuperAdmin quên mật khẩu | `node scripts/migrate-accounts.mjs --reset <tên đăng nhập>` |
| Sửa Edge Function | `npx supabase functions deploy images accounts --project-ref <ref> --no-verify-jwt --use-api` |
| Lộ secret key | Supabase > Project Settings > API Keys: tạo key mới, xóa key cũ. App và Edge Function không phải sửa gì |
