#!/usr/bin/env bash
# Giải mã một file backups/backup-<ngày>.sql.cms.
#
#   scripts/decrypt-backup.sh backups/backup-2026-12-24_02-00.sql.cms [thư-mục-xuất]
#
# Khóa riêng mặc định ở ~/fc-backup-private.pem, đổi bằng biến FC_BACKUP_KEY.
# Tạo ra hai file:
#   backup-<ngày>.sql         bản gốc, nạp bằng psql
#   backup-<ngày>-editor.sql  bản dán vào Supabase SQL Editor
#
# Hai file này chứa dữ liệu thật và chưa mã hóa: dùng xong thì xóa.
set -euo pipefail
umask 077

fail() { echo "LỖI: $*" >&2; exit 1; }

[ $# -ge 1 ] || fail "thiếu tên file. Cách dùng: $0 <file.sql.cms> [thư-mục-xuất]"

input=$1
key=${FC_BACKUP_KEY:-$HOME/fc-backup-private.pem}
[ -f "$input" ] || fail "không thấy file $input"
[ -f "$key" ] || fail "không thấy khóa riêng $key (đặt đường dẫn khác bằng FC_BACKUP_KEY)"

if [ $# -ge 2 ]; then
  mkdir -p "$2"
  out_dir=$(cd "$2" && pwd -P)
else
  out_dir=$(mktemp -d)
fi

# Repo công khai: không để bản chưa mã hóa nằm trong đó, kể cả tạm thời.
repo_dir=$(cd "$(dirname "$0")/.." && pwd -P)
case "$out_dir/" in
  "$repo_dir"/*) fail "thư mục xuất phải nằm ngoài repo" ;;
esac

name=$(basename "$input" .sql.cms)
sql="$out_dir/$name.sql"
editor="$out_dir/$name-editor.sql"

if ! openssl cms -decrypt -binary -inform DER -in "$input" -inkey "$key" -out "$sql"; then
  rm -f "$sql"
  fail "không giải mã được: sai khóa, sai passphrase hoặc file hỏng"
fi
grep -q "PostgreSQL database dump complete" "$sql" || fail "file giải mã ra không đầy đủ: $sql"

# SQL Editor không hiểu lệnh riêng của psql (bắt đầu bằng \), không có quyền trên các
# event trigger pgrst_* thuộc sở hữu của supabase_admin, và không xóa/tạo lại được schema
# public. DROP POLICY và DROP TRIGGER báo lỗi khi bảng chưa có; C1 đã gỡ chúng trước đó.
sed -e '/^\\restrict /d' \
    -e '/^\\unrestrict /d' \
    -e '/^\\connect /d' \
    -e '/^\\\.$/d' \
    -e '/EVENT TRIGGER pgrst_/d' \
    -e '/^DROP SCHEMA IF EXISTS public;/d' \
    -e '/^CREATE SCHEMA public;/d' \
    -e '/^COMMENT ON SCHEMA public /d' \
    -e '/^DROP POLICY IF EXISTS /d' \
    -e '/^DROP TRIGGER IF EXISTS /d' \
    "$sql" > "$editor"

echo "Đã giải mã:"
echo "  $sql"
echo "  $editor"
echo "Dùng xong nhớ xóa hai file này."
