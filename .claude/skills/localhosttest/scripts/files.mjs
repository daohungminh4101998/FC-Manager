#!/usr/bin/env node
// Tạo hoặc dọn các file mà `npm run dev --localhosttest` cần. Bản gốc nằm trong files/ của
// skill, để repo sạch khi không test.
//
//   files.mjs create    chép script vào scripts/, đổi lệnh "dev" trong package.json
//   files.mjs remove    làm ngược lại; giữ file nào đã được sửa hoặc đã nằm trong git
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const ROOT = git('rev-parse', '--show-toplevel');
const BUNDLE = fileURLToPath(new URL('../files/', import.meta.url));
const FILES = ['scripts/dev.mjs', 'scripts/local-db.mjs', 'scripts/test-rls.mjs'];
const PACKAGE = join(ROOT, 'package.json');
const ORIGINAL_DEV = '"dev": "vite"';
const LOCAL_DEV = '"dev": "node scripts/dev.mjs"';

const same = (file) => readFileSync(join(ROOT, file)).equals(readFileSync(join(BUNDLE, file)));
const tracked = (file) => git('ls-files', '--', join(ROOT, file)) !== '';

// Chỉ đổi đúng một dòng, để giữ nguyên mọi sửa đổi khác của người dùng trong package.json.
function replaceDev(from, to) {
  const text = readFileSync(PACKAGE, 'utf8');
  if (text.includes(to)) return 'đã đúng';
  if (text.split(from).length !== 2) return null;
  writeFileSync(PACKAGE, text.replace(from, to));
  return 'đã đổi';
}

let problems = 0;
const action = process.argv[2];

if (action === 'create') {
  for (const file of FILES) {
    if (!existsSync(join(ROOT, file))) {
      copyFileSync(join(BUNDLE, file), join(ROOT, file));
      console.log(`tạo   ${file}`);
    } else {
      console.log(same(file) ? `có    ${file}` : `GIỮ   ${file} (khác bản trong skill, dùng bản đang có)`);
    }
  }
  const result = replaceDev(ORIGINAL_DEV, LOCAL_DEV);
  if (result) console.log(`${result}  package.json: lệnh "dev"`);
  else {
    problems++;
    console.log(`LỖI: package.json không có ${ORIGINAL_DEV}, không tự sửa. KHÔNG chạy npm run dev.`);
  }
} else if (action === 'remove') {
  // Trả package.json về trước: lỡ dừng giữa chừng thì không còn lệnh trỏ vào file đã xóa.
  if (git('show', 'HEAD:package.json').includes(LOCAL_DEV)) console.log('GIỮ   package.json (lệnh "dev" này đã nằm trong git)');
  else if (replaceDev(LOCAL_DEV, ORIGINAL_DEV)) console.log('trả lại package.json: lệnh "dev"');
  else {
    problems++;
    console.log('GIỮ   package.json (lệnh "dev" đã được sửa thành thứ khác)');
  }
  for (const file of FILES) {
    if (!existsSync(join(ROOT, file))) continue;
    if (tracked(file)) console.log(`GIỮ   ${file} (đã nằm trong git)`);
    else if (!same(file)) {
      problems++;
      console.log(`GIỮ   ${file} (đã được sửa, khác bản trong skill)`);
    } else {
      rmSync(join(ROOT, file));
      console.log(`xóa   ${file}`);
    }
  }
} else {
  console.log('Cách dùng: files.mjs create|remove');
  problems++;
}
process.exit(problems ? 1 : 0);
