---
name: localhosttest
description: Dựng môi trường test FC-Manager trên máy (Supabase trong Docker + app ở http://localhost:5180) bằng lệnh npm run dev --localhosttest, và xác nhận app nối vào database local chứ không phải production. Dùng khi người dùng gõ /localhosttest, khi họ muốn dựng, bật, tắt hoặc làm mới môi trường test / server local / database local của FC-Manager, và khi cần chạy thử một thay đổi của project này.
argument-hint: "[tắt | làm mới | kiểm tra quyền]"
---

# Môi trường test local của FC-Manager

File `.env` của project trỏ vào **production**, database duy nhất có dữ liệu thật của các đội. Mọi việc thử phải làm trên bản local mà skill này dựng. Rủi ro lớn nhất là app âm thầm nối vào production mà trông vẫn bình thường, nên luôn kiểm tra trước và sau khi bật.

Các script cần cho việc này không có trong repo: bản gốc nằm trong `files/` của skill, được chép ra khi dựng và dọn đi khi tắt.

Chạy mọi lệnh từ thư mục gốc của repo. Trả lời người dùng bằng tiếng Việt.

| Người dùng muốn | Làm phần |
|---|---|
| Không ghi gì thêm, hoặc dựng / bật / chạy | Dựng |
| Tắt | Tắt |
| Làm mới, làm lại từ đầu | Làm mới |
| Kiểm tra quyền, RLS | Kiểm tra quyền |

## Dựng

**1. Tạo file rồi kiểm tra trước**

```bash
node .claude/skills/localhosttest/scripts/files.mjs create && node .claude/skills/localhosttest/scripts/check.mjs before
```

| Mã thoát | Nghĩa | Làm gì |
|---|---|---|
| 0 | Sẵn sàng | Sang bước 2 |
| 2 | Docker chưa chạy | Mở Docker (macOS: `open -a OrbStack` hoặc `open -a Docker`, tùy máy cài app nào), đợi tới khi `docker info` thành công, kiểm tra lại |
| 3 | App local đã chạy sẵn | Bỏ qua bước 2, làm bước 3 |
| 1 | Có lỗi | Báo nguyên văn lỗi, chưa chạy bước 2. Không tự tắt chương trình đang giữ cổng, không tự sửa tay `package.json` khi chưa hỏi |

Lệnh này tạo `scripts/dev.mjs`, `scripts/local-db.mjs`, `scripts/test-rls.mjs` và đổi lệnh `dev` trong `package.json`. Dòng `GIỮ` nghĩa là file đang có khác bản trong skill nên không bị ghi đè; báo lại cho người dùng.

**2. Bật ở chế độ nền** (`run_in_background: true`), vì lệnh này chạy mãi cho tới khi tắt:

```bash
npm run dev --localhosttest
```

Gõ đúng tên cờ: npm bỏ qua cờ lạ mà không báo lỗi, khi đó app nối vào production. Dòng `npm warn Unknown cli config "--localhosttest"` là bình thường. Nếu bản npm mới không nhận cờ nữa, dùng `npm run dev -- --localhosttest`.

**3. Đợi và xác nhận** (đặt `timeout: 600000`):

```bash
node .claude/skills/localhosttest/scripts/check.mjs after
```

Script tự đợi app lên, xem app thực sự nối vào đâu, thử phân quyền và Edge Function. Thường mất khoảng 10 giây; lần đầu phải tải image thì khoảng 3 phút, tùy mạng.

- `ĐẠT`: sang bước 4.
- Mã thoát 4 (vẫn đang khởi động): xem output của lệnh ở bước 2, còn đang tải thì chạy lại bước này.
- `KHÔNG PHẢI database local`: tắt app ngay rồi báo người dùng, đừng thao tác gì trên app.
- Lỗi khác: đọc output của lệnh ở bước 2 rồi báo nguyên nhân.

**4. Báo cho người dùng**, ngắn gọn:

- Địa chỉ http://localhost:5180, và đây là database trên máy.
- Vài tên đăng nhập, lấy từ dòng "Ví dụ" trong output của lệnh ở bước 2.
- Mật khẩu ban đầu là `123456`, lần đầu đăng nhập phải đổi. Nếu dùng lại dữ liệu lần trước thì mật khẩu đã đổi vẫn giữ nguyên.
- Muốn tắt thì gõ `/localhosttest tắt`.

App tự cập nhật khi sửa code trong `src/`. Còn file trong `supabase/sql/` chỉ được nạp lúc tạo dữ liệu, nên sửa xong phải **Làm mới** mới có tác dụng.

## Tắt

1. Dừng tiến trình nền đã bật ở bước 2. Nếu nó được bật từ phiên khác, trên macOS và Linux tìm bằng `lsof -nP -iTCP:5180 -sTCP:LISTEN`, xác nhận bằng `ps -o command= -p <pid>` rằng đúng là `node scripts/dev.mjs` rồi mới `kill <pid>`. Trên Windows, nhờ người dùng bấm Ctrl+C ở cửa sổ đang chạy app.
2. Tắt database, dữ liệu được giữ cho lần sau:
   ```bash
   npx supabase stop
   ```
3. Dọn các file đã tạo, để repo trở lại như trước khi dựng:
   ```bash
   node .claude/skills/localhosttest/scripts/files.mjs remove
   ```
   Script giữ lại file đã bị sửa. Khi đó hỏi người dùng có muốn đưa bản sửa vào `files/` của skill không, vì đó mới là bản được dùng cho lần sau.
4. Xác nhận cổng 5180 đã trống, `docker ps` không còn container nào tên `supabase_*_FC-Manager`, và `git status` không còn các file trên. Không đụng tới các container khác trên máy.

## Làm mới

Xóa toàn bộ dữ liệu local, gồm cả những gì người dùng đã nhập khi thử. Nếu họ chưa nói rõ là muốn làm mới thì hỏi trước.

1. Dừng app như bước 1 của phần Tắt.
2. `npx supabase stop --no-backup`
3. Làm phần Dựng.

## Kiểm tra quyền

Cần môi trường local đang chạy. Dùng sau khi sửa policy, hàm trong database hoặc Edge Function `accounts`:

```bash
node scripts/test-rls.mjs
```

Báo số ca đạt và mọi dòng `SAI`. Script đổi mật khẩu local của SuperAdmin và in mật khẩu mới ra màn hình, nhớ báo lại cho người dùng.

## Giới hạn

- Supabase CLI trên máy người dùng có thể đã đăng nhập và liên kết với project production. Trong skill này chỉ dùng `npx supabase start`, `stop` và `status`. Các lệnh như `db push`, `db reset --linked`, `config push`, `functions deploy` tác động thẳng lên production.
- Không chạy `npm run dev` thiếu cờ, và không sửa `.env`.
- Sau khi tắt, `npm run dev --localhosttest` gõ tay sẽ nối vào production, vì `package.json` đã về như cũ và npm bỏ qua cờ. Muốn bật lại thì gọi skill này. Nếu thấy người dùng định gõ tay, nhắc họ.
- Các file được tạo ra khi dựng (`scripts/dev.mjs`, `scripts/local-db.mjs`, `scripts/test-rls.mjs`, phần đổi trong `package.json`) không đưa lên git, nên đừng stage hay commit chúng. Muốn sửa lâu dài thì sửa bản gốc trong `files/` của skill.
