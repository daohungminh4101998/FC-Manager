// Mọi thao tác cần quyền quản trị Supabase Auth: đăng ký bằng mã mời, đổi và đặt lại mật
// khẩu, tạo/xóa Admin, xóa vĩnh viễn đội. Đây là nơi duy nhất dùng secret key.
//
// Deploy với verify_jwt = false (supabase/config.jsonc) vì người đăng ký chưa có phiên
// đăng nhập, nên hàm này TỰ xác thực người gọi: mọi action trừ register phải qua
// requireCaller().
import { createClient } from 'npm:@supabase/supabase-js@2';
import { usernameToEmail } from '../_shared/usernameEmail.ts';

const MIN_PASSWORD_LENGTH = 6;
const MIN_USERNAME_LENGTH = 3;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Lỗi có thông báo hiển thị được cho người dùng. */
class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function getSecretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secret = keys ? JSON.parse(keys).default : undefined;
  const key = secret ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('Missing Supabase secret key');
  return key;
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, getSecretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface Account {
  id: string;
  role: 'SuperAdmin' | 'Admin' | 'User' | 'Player';
  team_id: string | null;
}

type Body = Record<string, unknown>;

function text(body: Body, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value === '') throw new UserError('Thiếu thông tin, vui lòng thử lại');
  return value;
}

function password(body: Body, field: string): string {
  const value = text(body, field);
  if (value.length < MIN_PASSWORD_LENGTH) {
    throw new UserError(`Mật khẩu tối thiểu ${MIN_PASSWORD_LENGTH} ký tự`);
  }
  return value;
}

async function requireCaller(req: Request, options: { allowTemporaryPassword?: boolean } = {}): Promise<Account> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  const { data } = token ? await admin.auth.getUser(token) : { data: null };
  if (!data?.user) throw new UserError('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', 401);

  const { data: row, error } = await admin
    .from('login')
    .select('id, role, team_id, is_active, must_change_password, teams(is_active)')
    .eq('id', data.user.id)
    .maybeSingle();
  if (error) throw error;

  // deno-lint-ignore no-explicit-any
  const team = (row as any)?.teams;
  if (!row || !row.is_active || (team && !team.is_active)) {
    throw new UserError('Tài khoản của bạn đã bị khóa', 403);
  }
  if (row.must_change_password && !options.allowTemporaryPassword) {
    throw new UserError('Bạn cần đổi mật khẩu trước', 403);
  }
  return { id: row.id, role: row.role, team_id: row.team_id };
}

async function requireSuperAdmin(req: Request): Promise<void> {
  const caller = await requireCaller(req);
  if (caller.role !== 'SuperAdmin') throw new UserError('Bạn không có quyền thực hiện thao tác này', 403);
}

interface NewAccount {
  username: string;
  password: string;
  role: 'Admin' | 'Player';
  team_id: string;
  player_id: string | null;
  must_change_password: boolean;
}

async function createAccount({ password: newPassword, ...row }: NewAccount) {
  const { data: existing, error: lookupError } = await admin
    .from('login')
    .select('id')
    .eq('username', row.username)
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) throw new UserError('Tên đăng nhập đã tồn tại');

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: await usernameToEmail(row.username),
    password: newPassword,
    email_confirm: true,
    user_metadata: { username: row.username },
  });
  if (authError) {
    if (authError.code === 'email_exists') throw new UserError('Tên đăng nhập đã tồn tại');
    throw authError;
  }

  const { data, error } = await admin
    .from('login')
    .insert({ id: created.user.id, ...row })
    .select('id, username, is_active, created_at')
    .single();

  if (error) {
    // Không để lại người dùng Auth không có tài khoản: nó sẽ chiếm mất tên đăng nhập.
    await admin.auth.admin.deleteUser(created.user.id);
    if (error.code === '23505') {
      throw new UserError(
        error.message.includes('player_id') ? 'Cầu thủ này đã có tài khoản' : 'Tên đăng nhập đã tồn tại',
      );
    }
    throw error;
  }
  return data;
}

const actions: Record<string, (req: Request, body: Body) => Promise<unknown>> = {
  register: async (_req, body) => {
    const username = text(body, 'username');
    if (username.length < MIN_USERNAME_LENGTH) {
      throw new UserError(`Tên đăng nhập tối thiểu ${MIN_USERNAME_LENGTH} ký tự`);
    }
    const newPassword = password(body, 'password');

    const { data: team, error: teamError } = await admin
      .from('teams')
      .select('id')
      .eq('invite_code', text(body, 'inviteCode').trim().toUpperCase())
      .eq('is_active', true)
      .maybeSingle();
    if (teamError) throw teamError;
    if (!team) throw new UserError('Mã mời không hợp lệ');

    const { data: player, error: playerError } = await admin
      .from('players')
      .select('id, login(id)')
      .eq('id', text(body, 'playerId'))
      .eq('team_id', team.id)
      .eq('is_active', true)
      .maybeSingle();
    if (playerError) throw playerError;
    if (!player) throw new UserError('Cầu thủ không thuộc đội này');
    if ([player.login ?? []].flat().length > 0) throw new UserError('Cầu thủ này đã có tài khoản');

    await createAccount({
      username,
      password: newPassword,
      role: 'Player',
      team_id: team.id,
      player_id: player.id,
      must_change_password: false,
    });
  },

  changePassword: async (req, body) => {
    const caller = await requireCaller(req, { allowTemporaryPassword: true });
    const { error } = await admin.auth.admin.updateUserById(caller.id, { password: password(body, 'newPassword') });
    if (error) throw error;

    const { error: flagError } = await admin.from('login').update({ must_change_password: false }).eq('id', caller.id);
    if (flagError) throw flagError;
  },

  // SuperAdmin đặt lại cho mọi người trừ chính mình; Admin chỉ cho cầu thủ trong đội.
  resetPassword: async (req, body) => {
    const caller = await requireCaller(req);
    const newPassword = password(body, 'newPassword');

    const { data: target, error } = await admin
      .from('login')
      .select('id, role, team_id')
      .eq('id', text(body, 'accountId'))
      .maybeSingle();
    if (error) throw error;

    const allowed =
      target &&
      (caller.role === 'SuperAdmin'
        ? target.role !== 'SuperAdmin'
        : caller.role === 'Admin' && target.role === 'Player' && target.team_id === caller.team_id);
    if (!allowed) throw new UserError('Bạn không có quyền đặt lại mật khẩu của tài khoản này', 403);

    // Cầu thủ nhận mật khẩu tạm và phải đổi; Admin dùng luôn mật khẩu SuperAdmin đặt.
    // Đặt cờ trước: nếu bước sau lỗi thì cầu thủ phải đặt lại lần nữa, thay vì dùng được
    // mãi bằng mật khẩu mà người khác biết.
    const { error: flagError } = await admin
      .from('login')
      .update({ must_change_password: target.role !== 'Admin' })
      .eq('id', target.id);
    if (flagError) throw flagError;
    const { error: authError } = await admin.auth.admin.updateUserById(target.id, { password: newPassword });
    if (authError) throw authError;
  },

  createAdmin: async (req, body) => {
    await requireSuperAdmin(req);
    const username = text(body, 'username').trim();
    if (username.length < MIN_USERNAME_LENGTH) {
      throw new UserError(`Tên đăng nhập tối thiểu ${MIN_USERNAME_LENGTH} ký tự`);
    }
    return await createAccount({
      username,
      password: password(body, 'password'),
      role: 'Admin',
      team_id: text(body, 'teamId'),
      player_id: null,
      must_change_password: false,
    });
  },

  deleteAdmin: async (req, body) => {
    await requireSuperAdmin(req);
    const { data: removed, error } = await admin
      .from('login')
      .delete()
      .eq('id', text(body, 'accountId'))
      .eq('role', 'Admin')
      .select('id');
    if (error) throw error;
    await deleteAuthUsers(removed.map((r) => r.id));
  },

  deleteTeam: async (req, body) => {
    await requireSuperAdmin(req);
    const teamId = text(body, 'teamId');
    const { data: accounts, error } = await admin.from('login').select('id').eq('team_id', teamId);
    if (error) throw error;

    // delete_team xóa toàn bộ dữ liệu của đội trong một transaction.
    const { error: deleteError } = await admin.rpc('delete_team', { p_team_id: teamId });
    if (deleteError) throw deleteError;
    await deleteAuthUsers(accounts.map((a) => a.id));
  },
};

// Dòng login đã xóa rồi nên người dùng Auth còn sót lại cũng không vào được gì; chỉ ghi
// log, không báo lỗi cho thao tác đã thành công.
async function deleteAuthUsers(ids: string[]): Promise<void> {
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && error.status !== 404) console.error('Failed to delete auth user', id, error.message);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });

  try {
    const body: Body = await req.json().catch(() => ({}));
    const name = typeof body?.action === 'string' ? body.action : '';
    if (!Object.hasOwn(actions, name)) throw new UserError('Yêu cầu không hợp lệ');
    return json({ data: (await actions[name](req, body)) ?? null });
  } catch (err) {
    if (err instanceof UserError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Có lỗi xảy ra, vui lòng thử lại!' }, 500);
  }
});
