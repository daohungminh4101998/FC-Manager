#!/usr/bin/env node
// Kiểm tra môi trường test local của FC-Manager. Không bật, tắt hay sửa gì.
//
//   check.mjs before   đủ điều kiện để chạy `npm run dev --localhosttest` chưa
//   check.mjs after    đợi app lên, rồi xác nhận nó nối vào database local và dùng được
//
// Mã thoát: 0 đạt, 1 có lỗi, 2 Docker chưa chạy, 3 app local đã chạy sẵn, 4 vẫn đang khởi động
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = Number(process.env.CHECK_PORT ?? 5180);
const WAIT_SECONDS = Number(process.env.WAIT_SECONDS ?? 540);
const APP = `http://localhost:${PORT}`;

const run = (command, ...args) => spawnSync(command, args, { encoding: 'utf8' });
const lines = (command, ...args) => (run(command, ...args).stdout ?? '').split(/\r?\n/);
const stop = (code, message) => {
  console.log(message);
  process.exit(code);
};
const fail = (message) => stop(1, `LỖI: ${message}`);

process.chdir(run('git', 'rev-parse', '--show-toplevel').stdout.trim());

/** Vite chèn biến môi trường vào file này khi phục vụ, nên đây là giá trị app THỰC SỰ dùng. */
async function appEnv() {
  try {
    const text = await (await fetch(`${APP}/src/apis/common.ts`, { signal: AbortSignal.timeout(5000) })).text();
    const read = (name) => text.match(new RegExp(`"${name}": *"([^"]*)"`))?.[1];
    return { url: read('VITE_BASE_URL'), key: read('VITE_PRIVATE_KEY') };
  } catch {
    return {};
  }
}

function isLocal(url) {
  try {
    return ['127.0.0.1', 'localhost'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

const portAnswers = (host) =>
  new Promise((resolve) => {
    const socket = connect({ host, port: PORT, timeout: 1000 });
    const done = (result) => () => (socket.destroy(), resolve(result));
    socket.on('connect', done(true)).on('error', done(false)).on('timeout', done(false));
  });

/** Không xác định được (Windows) thì coi như còn chạy, chỉ là phải đợi hết giờ mới biết. */
function appStopped() {
  const { error, status } = run('pgrep', '-f', 'node scripts/dev\\.mjs');
  return !error && status === 1;
}

async function before() {
  // Thiếu đoạn này thì npm bỏ qua cờ và app nối thẳng vào production, không báo gì.
  if (JSON.parse(readFileSync('package.json', 'utf8')).scripts?.dev !== 'node scripts/dev.mjs') {
    fail('package.json không có "dev": "node scripts/dev.mjs", chạy files.mjs create trước. KHÔNG chạy npm run dev: cờ sẽ bị bỏ qua và app nối vào production.');
  }
  for (const file of [
    'scripts/dev.mjs',
    'scripts/local-db.mjs',
    'scripts/migrate-accounts.mjs',
    'supabase/rollback/C1_before_dump_restore.sql',
    'supabase/sql/04_auth_expand.sql',
    'supabase/sql/05_auth_enforce.sql',
  ]) {
    if (!existsSync(file)) fail(`thiếu file ${file}`);
  }
  if (!existsSync('node_modules/vite/bin/vite.js')) fail('chưa cài thư viện, chạy npm ci trước');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18)) fail(`cần Node 22.18 trở lên, đang là ${process.version}`);

  if ((await portAnswers('127.0.0.1')) || (await portAnswers('::1'))) {
    const { url } = await appEnv();
    if (isLocal(url)) stop(3, `ĐÃ CHẠY SẴN: ${APP}, database ${url}`);
    fail(`cổng ${PORT} đang bị chương trình khác dùng`);
  }
  if (run('docker', 'info').status !== 0) stop(2, 'DOCKER CHƯA CHẠY');

  console.log(
    lines('docker', 'images', '--format', '{{.Repository}}').some((name) => name.includes('supabase'))
      ? 'Image Supabase: đã có'
      : 'Image Supabase: CHƯA CÓ, lần này phải tải nên lâu hơn',
  );
  console.log(
    lines('docker', 'volume', 'ls', '-q').includes('supabase_db_FC-Manager')
      ? 'Dữ liệu local: có từ lần trước, sẽ dùng lại (mật khẩu đã đổi vẫn giữ)'
      : 'Dữ liệu local: chưa có, sẽ nạp dữ liệu mẫu, mật khẩu 123456',
  );
  console.log('SẴN SÀNG');
}

async function after() {
  const start = Date.now();
  const elapsed = () => (Date.now() - start) / 1000;
  let env = await appEnv();
  while (!env.url) {
    if (elapsed() > 10 && appStopped()) fail('app đã dừng giữa chừng, xem output của lệnh npm run dev');
    if (elapsed() > WAIT_SECONDS) stop(4, `VẪN ĐANG KHỞI ĐỘNG sau ${WAIT_SECONDS}s`);
    await sleep(1000);
    env = await appEnv();
  }
  if (!isLocal(env.url)) fail(`app đang nối vào ${env.url}, KHÔNG PHẢI database local. Tắt app ngay.`);
  console.log(`Database của app: ${env.url} (local)`);

  const call = async (path, options = {}) => {
    try {
      const response = await fetch(env.url + path, {
        signal: AbortSignal.timeout(30_000),
        ...options,
        headers: { apikey: env.key, 'Content-Type': 'application/json' },
      });
      return await response.text();
    } catch (err) {
      return `không gọi được (${err.message})`;
    }
  };

  const rows = await call('/rest/v1/login?select=username');
  if (!rows.includes('permission denied')) fail(`người chưa đăng nhập phải bị chặn, nhưng nhận được: ${rows.slice(0, 200)}`);
  console.log('Phân quyền: người chưa đăng nhập bị chặn');

  const reply = await call('/functions/v1/accounts', { method: 'POST', body: '{"action":"thu"}' });
  if (!reply.includes('Yêu cầu không hợp lệ')) fail(`Edge Function accounts không trả lời đúng: ${reply.slice(0, 200)}`);
  console.log('Edge Function accounts: chạy');
  console.log(`ĐẠT: ${APP}`);
}

const action = { before, after }[process.argv[2]];
if (!action) fail('cách dùng: check.mjs before|after');
await action();
