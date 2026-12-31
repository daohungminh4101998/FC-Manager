// Supabase chạy trên máy (Docker), dùng cho `npm run dev --localhosttest` và scripts/test-rls.mjs.
// Mọi lệnh ở đây chỉ nhắm vào container local, không đọc .env và không chạm tới production.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DB_CONTAINER = 'supabase_db_FC-Manager';
const UNUSED_SERVICES = 'studio,logflare,vector,imgproxy,realtime,supavisor,mailpit,postgres-meta';
// Bản backup cuối cùng chưa mã hóa, còn trong lịch sử git nên không cần khóa giải mã.
const SAMPLE_DATA = '61d8b28:backups/backup-2026-12-23_07-57.sql';
const READY_MARK = 'fc-manager-local-ready';
const LOCAL_PASSWORD = '123456';

const run = (command, args, options = {}) =>
  spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });

// shell: true vì trên Windows npx là file .cmd.
const supabase = (args, stdio) => run(`npx --yes supabase ${args}`, [], { shell: true, stdio });

/** Địa chỉ và key của Supabase local, hoặc null nếu chưa chạy. */
export function getLocalSupabase() {
  const { status, stdout } = supabase('status -o env', ['ignore', 'pipe', 'ignore']);
  if (status !== 0) return null;
  const env = Object.fromEntries([...stdout.matchAll(/^([A-Z_]+)="?(.*?)"?\r?$/gm)].map((m) => [m[1], m[2]]));
  if (!env.API_URL || !['127.0.0.1', 'localhost'].includes(new URL(env.API_URL).hostname)) return null;
  return {
    url: env.API_URL,
    publicKey: env.PUBLISHABLE_KEY ?? env.ANON_KEY,
    secretKey: env.SECRET_KEY ?? env.SERVICE_ROLE_KEY,
  };
}

/** Chạy SQL thẳng trong container, bỏ qua API và RLS. */
export function sql(input) {
  const { status, stdout, stderr } = run(
    'docker',
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'],
    { input },
  );
  if (status !== 0) throw new Error(`chạy SQL trên database local lỗi:\n${stderr}`);
  return stdout.trim();
}

const sqlFile = (path) => sql(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

/** Nạp dữ liệu mẫu rồi nâng cấp theo đúng thứ tự như trên production. */
async function loadSampleData({ url, secretKey }) {
  const dump = run('git', ['show', SAMPLE_DATA]);
  if (dump.status !== 0) throw new Error('không thấy dữ liệu mẫu trong lịch sử git. Chạy: git fetch --unshallow');

  sqlFile('supabase/rollback/C1_before_dump_restore.sql');
  sql(dump.stdout.replace(/^(?:(?:DROP|CREATE|COMMENT ON) SCHEMA |.*EVENT TRIGGER pgrst_).*$/gm, ''));
  sqlFile('supabase/sql/04_auth_expand.sql');
  const migrate = run(process.execPath, ['scripts/migrate-accounts.mjs'], {
    env: { ...process.env, SUPABASE_URL: url, SUPABASE_SECRET_KEY: secretKey },
  });
  if (migrate.status !== 0) throw new Error(`chuyển tài khoản lỗi:\n${migrate.stderr}`);
  sqlFile('supabase/sql/05_auth_enforce.sql');
  sqlFile('supabase/sql/07_match_type.sql');
  sqlFile('supabase/sql/08_player_self_edit.sql');
  sqlFile('supabase/sql/09_contributions_admin_only.sql');
  sqlFile('supabase/sql/10_contribution_transaction_edit.sql');
  sqlFile('supabase/sql/11_images.sql');
  sqlFile('supabase/sql/12_fund_expenses.sql');

  // Mật khẩu tạm ngẫu nhiên bất tiện khi thử: dùng chung một mật khẩu, vẫn bắt đổi như thật.
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const ids = sql('update public.login set must_change_password = true returning id').split('\n');
  for (const id of ids) {
    const { error } = await db.auth.admin.updateUserById(id, { password: LOCAL_PASSWORD });
    if (error) throw error;
  }
  sql(`comment on database postgres is '${READY_MARK}'`);
}

/** Bật Supabase local và nạp dữ liệu nếu chưa có. Dữ liệu được giữ lại giữa các lần chạy. */
export async function prepareLocalDatabase() {
  if (run('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
    throw new Error('Docker chưa chạy. Mở Docker Desktop rồi thử lại.');
  }

  let local = getLocalSupabase();
  if (!local) {
    console.log('Đang bật Supabase local (lần đầu phải tải image nên khá lâu)...');
    supabase(`start -x ${UNUSED_SERVICES}`, ['ignore', 'ignore', 'inherit']);
    local = getLocalSupabase();
    if (!local) throw new Error('không bật được Supabase local, xem thông báo phía trên.');
  }

  const mark = sql("select shobj_description(oid, 'pg_database') from pg_database where datname = 'postgres'");
  if (mark !== READY_MARK) {
    console.log('Đang nạp dữ liệu mẫu...');
    await loadSampleData(local);
  }

  const accounts = sql(`select username || ' (' || role || ')' from public.login
    where role <> 'User' order by role = 'SuperAdmin' desc, role = 'Admin' desc, username limit 4`);
  console.log(`
  DATABASE TRÊN MÁY, không phải production.
  Mật khẩu ban đầu của mọi tài khoản: ${LOCAL_PASSWORD}
  Ví dụ: ${accounts.split('\n').join(', ')}
  Tắt database, giữ dữ liệu:   npx supabase stop
  Xóa hết để làm lại từ đầu:   npx supabase stop --no-backup
`);
  return local;
}
