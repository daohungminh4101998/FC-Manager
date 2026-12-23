#!/usr/bin/env node
// Chuyển tài khoản trong bảng login sang Supabase Auth, và đặt lại mật khẩu khi cần.
//
//   node scripts/migrate-accounts.mjs                    chuyển mọi tài khoản chưa chuyển
//   node scripts/migrate-accounts.mjs --reset <username> cấp mật khẩu tạm mới cho một người
//
// Cần hai biến môi trường, script sẽ hỏi nếu thiếu:
//   SUPABASE_URL          vd https://xxxx.supabase.co
//   SUPABASE_SECRET_KEY   Supabase > Project Settings > API Keys > Secret keys
//
// Secret key có toàn quyền trên database: không ghi vào file, không commit.
// Mật khẩu tạm chỉ in ra một lần. Chạy lại chỉ xử lý những tài khoản còn thiếu, và dọn
// người dùng Auth không còn dòng login (có sau khi nạp lại backup hoặc quay về app cũ),
// vì họ chiếm mất tên đăng nhập.
import { randomInt } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { createClient } from '@supabase/supabase-js';
import { usernameToEmail } from '../supabase/functions/_shared/usernameEmail.ts';

// Không có 0/O, 1/l/I: mật khẩu tạm được đọc và gõ lại từ tin nhắn.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const temporaryPassword = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

function fail(message) {
  console.error(`LỖI: ${message}`);
  process.exit(1);
}

async function readSetting(name, question) {
  if (process.env[name]) return process.env[name];
  if (!process.stdin.isTTY) fail(`thiếu biến môi trường ${name}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer || fail(`thiếu ${name}`);
}

const args = process.argv.slice(2);
const resetUsername = args[0] === '--reset' ? args[1] : null;
if (args.length > 0 && !resetUsername) fail('cách dùng: migrate-accounts.mjs [--reset <username>]');

const url = await readSetting('SUPABASE_URL', 'Địa chỉ project (https://xxxx.supabase.co): ');
const key = await readSetting('SUPABASE_SECRET_KEY', 'Secret key: ');
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: accounts, error } = await supabase
  .from('login')
  .select('id, username, role, teams(name)')
  .order('created_at');
if (error) fail(`không đọc được bảng login: ${error.message}`);
if (accounts.length === 0) fail('bảng login không có tài khoản nào');

const issued = [];

async function setFlag(id) {
  const { error: flagError } = await supabase.from('login').update({ must_change_password: true }).eq('id', id);
  if (flagError) fail(`không đánh dấu được mật khẩu tạm (đã chạy file 04 chưa?): ${flagError.message}`);
}

if (resetUsername) {
  const account = accounts.find((a) => a.username === resetUsername);
  if (!account) fail(`không có tài khoản "${resetUsername}"`);
  const password = temporaryPassword();
  await setFlag(account.id);
  const { error: updateError } = await supabase.auth.admin.updateUserById(account.id, { password });
  if (updateError) fail(`${account.username}: ${updateError.message}`);
  issued.push({ account, password });
} else {
  await removeOrphans();
  for (const account of accounts) {
    const { data: existing } = await supabase.auth.admin.getUserById(account.id);
    if (existing?.user) continue;

    const password = temporaryPassword();
    await setFlag(account.id);
    const { error: createError } = await supabase.auth.admin.createUser({
      id: account.id,
      email: await usernameToEmail(account.username),
      password,
      email_confirm: true,
      user_metadata: { username: account.username },
    });
    if (createError) {
      printIssued();
      fail(`${account.username}: ${createError.message}. Sửa xong chạy lại, các tài khoản trên không bị tạo lại.`);
    }
    issued.push({ account, password });
  }
}

async function removeOrphans() {
  const { data, error: listError } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (listError) fail(`không đọc được danh sách người dùng Auth: ${listError.message}`);

  // Bỏ qua người vừa tạo: có thể ai đó đang đăng ký, dòng login chưa kịp ghi.
  const cutoff = Date.now() - 5 * 60_000;
  const candidates = data.users.filter(
    (u) => u.email?.endsWith('@fcmanager.invalid') && Date.parse(u.created_at) < cutoff && !accounts.some((a) => a.id === u.id),
  );
  for (const user of candidates) {
    const { data: row, error: rowError } = await supabase.from('login').select('id').eq('id', user.id).maybeSingle();
    if (rowError) fail(`không đọc được bảng login: ${rowError.message}`);
    if (row) continue;
    const { error: deleteError } = await supabase.auth.admin.deleteUser(user.id);
    if (deleteError) fail(`không xóa được người dùng Auth ${user.id}: ${deleteError.message}`);
    console.log(`Đã dọn người dùng Auth không còn tài khoản: ${user.user_metadata?.username ?? user.id}`);
  }
}

function printIssued() {
  if (issued.length === 0) return;
  console.log('\nMật khẩu tạm (chỉ hiện một lần, gửi riêng cho từng người):\n');
  for (const { account, password } of issued) {
    console.log(`  ${account.username}\t${password}\t${account.role}\t${account.teams?.name ?? ''}`);
  }
}

printIssued();
console.log(`\nXong: ${issued.length} tài khoản được cấp mật khẩu tạm, tổng cộng ${accounts.length} tài khoản.`);
