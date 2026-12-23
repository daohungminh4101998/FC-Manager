#!/usr/bin/env node
// Kiểm tra quyền ở tầng database: mỗi vai trò chỉ đọc/ghi được đúng phần của mình.
// Chạy lại mỗi khi sửa policy, hàm trong database hoặc Edge Function "accounts".
//
// CHỈ chạy trên Supabase local, vì nó tạo và xóa dữ liệu. Bật trước bằng: npm run dev --localhosttest
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { usernameToEmail } from '../supabase/functions/_shared/usernameEmail.ts';
import { getLocalSupabase } from './local-db.mjs';

const local = getLocalSupabase();
if (!local) {
  console.error('LỖI: Supabase local chưa chạy. Bật trước bằng: npm run dev --localhosttest');
  process.exit(1);
}
const { url, publicKey, secretKey } = local;

const newClient = (key) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const db = newClient(secretKey);
const suffix = randomBytes(4).toString('hex').toUpperCase();
const PASSWORD = `test-${suffix}`;

async function must(query) {
  const { data, error } = await query;
  if (error) throw new Error(`chuẩn bị dữ liệu lỗi: ${error.message}`);
  return data;
}

let failures = 0;
let passes = 0;
function check(name, actual, expected) {
  if (actual === expected) {
    passes++;
  } else {
    failures++;
    console.log(`  SAI  ${name}: được ${actual}, đáng lẽ ${expected}`);
  }
}

// ---------------------------------------------------------------
// Dữ liệu thử: hai đội, mỗi đội đủ mọi loại dữ liệu và tài khoản.
// ---------------------------------------------------------------
const insertOne = (table, row) => must(db.from(table).insert(row).select().single());

async function createAccount(username, role, teamId, playerId = null, overrides = {}) {
  const { user } = await must(
    db.auth.admin.createUser({ email: await usernameToEmail(username), password: PASSWORD, email_confirm: true }),
  );
  await insertOne('login', { id: user.id, username, role, team_id: teamId, player_id: playerId, ...overrides });
  return { id: user.id, username };
}

async function createTeam(letter) {
  const team = await insertOne('teams', { name: `Test ${letter} ${suffix}`, invite_code: `${letter}${suffix}` });
  const player = (name, extra) =>
    insertOne('players', { name, jerseyNumber: 1, position: 'GK', phone: '0', team_id: team.id, ...extra });
  const [star, mate, free, retired] = await Promise.all([
    player('star'), player('mate'), player('free'), player('retired', { is_active: false }),
  ]);
  const match = (opponent) =>
    insertOne('matches', { opponent, match_date: '2026-01-01', venue: 'v', team_id: team.id });
  const [played, upcoming] = await Promise.all([match('played'), match('upcoming')]);
  const contribution = await insertOne('contributions', { name: 'quỹ', default_amount: 1, team_id: team.id });
  const due = await insertOne('contribution_players', { contribution_id: contribution.id, player_id: star.id, amount_due: 1 });
  const row = { match_id: played.id, player_id: mate.id };
  await Promise.all([
    insertOne('contribution_transactions', { contribution_id: due.id, amount: 1, method: 'cash', paid_at: '2026-01-01' }),
    insertOne('attendance_records', { ...row, status: 'present' }),
    insertOne('match_performances', { ...row, goals: 1 }),
    insertOne('goalkeeper_stats', { ...row, matches_played: 1 }),
    insertOne('match_defenders', row),
  ]);
  const [admin, starAccount, mateAccount, viewer] = await Promise.all([
    createAccount(`admin${letter} ${suffix}`, 'Admin', team.id),
    createAccount(`Cầu thủ ${letter} ${suffix}`, 'Player', team.id, star.id),
    createAccount(`mate${letter} ${suffix}`, 'Player', team.id, mate.id),
    createAccount(`viewer${letter} ${suffix}`, 'User', team.id),
  ]);
  return { ...team, star, mate, free, retired, played, upcoming, contribution, due, accounts: { admin, star: starAccount, mate: mateAccount, viewer } };
}

async function login(username, password = PASSWORD) {
  const client = newClient(publicKey);
  const { error } = await client.auth.signInWithPassword({ email: await usernameToEmail(username), password });
  return error ? null : client;
}

async function superAdminAccount() {
  const existing = await must(db.from('login').select('id, username').eq('role', 'SuperAdmin').maybeSingle());
  if (!existing) return { ...(await createAccount(`super ${suffix}`, 'SuperAdmin', null)), isNew: true };
  await must(db.auth.admin.updateUserById(existing.id, { password: PASSWORD }));
  await must(db.from('login').update({ must_change_password: false }).eq('id', existing.id).select());
  console.log(`(Đã đổi mật khẩu local của SuperAdmin "${existing.username}" thành ${PASSWORD})`);
  return existing;
}

// Bị chặn = lỗi quyền, hoặc không có dòng nào bị ảnh hưởng. Lỗi khác (vd trùng khóa)
// nghĩa là đã qua được lớp phân quyền: trả về chính lỗi đó để luôn bị tính là SAI.
const reaches = async (query) => {
  const { data, error } = await query;
  if (error) return error.code === '42501' ? false : `lỗi ${error.code}`;
  return data.length > 0;
};

async function call(client, action, payload = {}) {
  const { error } = await client.functions.invoke('accounts', { body: { action, ...payload } });
  if (!error) return 'ok';
  if (!error.context?.json) throw error;
  return (await error.context.json()).error;
}

// ---------------------------------------------------------------
// 1. Bảng quyền: từng vai trò × từng bảng × từng đội × xem/thêm/sửa/xóa.
// ---------------------------------------------------------------
const MEMBER_WRITES = new Set(['contributions', 'contribution_players', 'contribution_transactions']);

// Với mỗi bảng: điều kiện để tìm dòng của một đội, dòng mới để thêm, và cột để sửa.
const TABLES = {
  players: (t) => ({ where: ['team_id', t.id], row: { name: 'x', jerseyNumber: 9, position: 'GK', team_id: t.id }, set: { phone: '0' } }),
  matches: (t) => ({ where: ['team_id', t.id], row: { opponent: 'x', match_date: '2026-02-02', venue: 'x', team_id: t.id }, set: { note: '' } }),
  attendance_records: (t) => ({ where: ['match_id', t.played.id], row: { match_id: t.played.id, player_id: t.free.id, status: 'absent' }, set: { status: 'present' } }),
  match_performances: (t) => ({ where: ['match_id', t.played.id], row: { match_id: t.played.id, player_id: t.free.id }, set: { goals: 1 } }),
  goalkeeper_stats: (t) => ({ where: ['match_id', t.played.id], row: { match_id: t.played.id, player_id: t.free.id, matches_played: 1 }, set: { goals_conceded: 0 } }),
  match_defenders: (t) => ({ where: ['match_id', t.played.id], row: { match_id: t.played.id, player_id: t.free.id }, set: { player_id: t.mate.id } }),
  contributions: (t) => ({ where: ['team_id', t.id], row: { name: 'x', default_amount: 1, team_id: t.id }, set: { description: '' } }),
  contribution_players: (t) => ({ where: ['contribution_id', t.contribution.id], row: { contribution_id: t.contribution.id, player_id: t.free.id }, set: { amount_due: 1 } }),
  contribution_transactions: (t) => ({ where: ['contribution_id', t.due.id], row: { contribution_id: t.due.id, amount: 1, method: 'cash', paid_at: '2026-01-01' }, set: { note: '' } }),
};

async function checkMatrix(roles, teams) {
  for (const [table, describe] of Object.entries(TABLES)) {
    for (const team of teams) {
      const { where, row, set } = describe(team);
      // Lần lượt từng vai trò, vì các dòng thêm vào trùng khóa với nhau.
      for (const { name, client, canView, canManage } of roles) {
        const label = `${name} · ${table} · đội ${team === teams[0] ? 'A' : 'B'}`;
        const view = canView(team);
        const write = canManage(team) || (view && MEMBER_WRITES.has(table));
        check(`${label} · xem`, await reaches(client.from(table).select('id').eq(...where)), view);
        check(`${label} · sửa`, await reaches(client.from(table).update(set).eq(...where).select('id')), write);

        const id = randomUUID();
        const { error } = await client.from(table).insert({ id, ...row });
        check(`${label} · thêm`, error && error.code !== '42501' ? `lỗi ${error.code}` : !error, write);
        if (error) await must(db.from(table).insert({ id, ...row }).select());
        check(`${label} · xóa`, await reaches(client.from(table).delete().eq('id', id).select('id')), write);
        await must(db.from(table).delete().eq('id', id).select());
      }
    }
  }
}

// ---------------------------------------------------------------
// 2. Tài khoản và đội.
// ---------------------------------------------------------------
async function checkAccountsAndTeams({ anon, star, viewer, adminA, adminB, superAdmin }, a, b) {
  const others = { anon, star, viewer, adminA };

  for (const [name, client] of Object.entries({ ...others, superAdmin })) {
    const { error } = await client.from('login').select('password_hash').limit(1);
    check(`${name} · đọc password_hash`, !error, false);
    const seesB = name === 'superAdmin';
    check(`${name} · thấy đội B`, await reaches(client.from('teams').select('id').eq('id', b.id)), seesB);
    check(`${name} · thấy tài khoản đội B`, await reaches(client.from('login').select('id').eq('team_id', b.id)), seesB);
    check(`${name} · đọc schema private`, !(await client.schema('private').rpc('my_team_id')).error, false);
  }
  const visibleLogins = async (client) => (await must(client.from('login').select('id').eq('team_id', a.id))).length;
  check('star · số tài khoản thấy được', await visibleLogins(star), 1);
  check('adminA · số tài khoản thấy được', await visibleLogins(adminA), 4);

  // Không ai tự nâng quyền hay sửa tài khoản, trừ SuperAdmin khóa/mở khóa Admin.
  for (const [name, client] of Object.entries(others)) {
    for (const set of [{ role: 'SuperAdmin' }, { team_id: b.id }, { must_change_password: false }, { is_active: true }]) {
      const column = Object.keys(set)[0];
      check(`${name} · sửa login.${column}`, await reaches(client.from('login').update(set).eq('team_id', a.id).select('id')), false);
    }
    check(`${name} · xóa login`, await reaches(client.from('login').delete().eq('team_id', a.id).select('id')), false);
    check(`${name} · sửa teams`, await reaches(client.from('teams').update({ name: `Test hack ${suffix}` }).eq('id', a.id).select('id')), false);
    check(`${name} · tạo teams`, await reaches(client.from('teams').insert({ name: `Test hack ${name} ${suffix}`, invite_code: `${name.toUpperCase()}${suffix}` }).select('id')), false);
    const { error } = await client.from('login').insert({ username: `hack ${name} ${suffix}`, role: 'Admin', team_id: a.id });
    check(`${name} · thêm login`, !error, false);
  }
  const lock = (id) => reaches(superAdmin.from('login').update({ is_active: true }).eq('id', id).select('id'));
  check('superAdmin · khóa/mở Admin', await lock(a.accounts.admin.id), true);
  check('superAdmin · khóa/mở cầu thủ', await lock(a.accounts.star.id), false);
  check('superAdmin · đổi tên đội', await reaches(superAdmin.from('teams').update({ name: a.name }).eq('id', a.id).select('id')), true);
  check('superAdmin · xóa đội thẳng trong bảng', await reaches(superAdmin.from('teams').delete().eq('id', a.id).select('id')), false);

  // Không ai chuyển được dữ liệu sang đội khác.
  check('adminA · chuyển cầu thủ sang đội B', await reaches(adminA.from('players').update({ team_id: b.id }).eq('id', a.free.id).select('id')), false);
  check('star · chuyển quỹ sang đội B', await reaches(star.from('contributions').update({ team_id: b.id }).eq('id', a.contribution.id).select('id')), false);

  // Hàm trong database.
  for (const [name, client] of Object.entries({ ...others, adminB, superAdmin })) {
    check(`${name} · gọi delete_team`, !(await client.rpc('delete_team', { p_team_id: a.id })).error, false);
    check(`${name} · gọi create_weekly_match`, !(await client.rpc('create_weekly_match')).error, false);
    const allowed = name === 'adminA' || name === 'superAdmin';
    check(`${name} · đổi mã mời đội A`, !(await client.rpc('set_invite_code', { p_team_id: a.id, p_code: a.invite_code })).error, allowed);
  }
  const info = (await must(anon.rpc('get_registration_info', { p_code: ` ${a.invite_code.toLowerCase()} ` })));
  check('anon · mã mời đúng cho ra đội A', info?.team.id, a.id);
  check('anon · chỉ thấy cầu thủ chưa có tài khoản', JSON.stringify(info?.players.map((p) => p.id)), JSON.stringify([a.free.id]));
  check('anon · không thấy số điện thoại', JSON.stringify(info).includes('phone'), false);
  check('anon · mã mời sai', await must(anon.rpc('get_registration_info', { p_code: 'sai' })), null);
}

// ---------------------------------------------------------------
// 3. Điểm danh.
// ---------------------------------------------------------------
async function checkCheckIn({ anon, star, mate, viewer, adminA }, a, b) {
  const rows = async (matchId) =>
    Object.fromEntries((await must(db.from('attendance_records').select('player_id, status').eq('match_id', matchId))).map((r) => [r.player_id, r.status]));
  const checkIn = async (client, matchId, status = 'present') => !(await client.rpc('check_in', { p_match_id: matchId, p_status: status })).error;

  check('star · điểm danh trận của đội', await checkIn(star, a.upcoming.id), true);
  let saved = await rows(a.upcoming.id);
  check('star có mặt', saved[a.star.id], 'present');
  check('người chưa điểm danh được ghi vắng', saved[a.mate.id], 'absent');
  check('cầu thủ đã nghỉ không bị ghi', saved[a.retired.id], undefined);
  check('mate · điểm danh sau', await checkIn(mate, a.upcoming.id), true);
  saved = await rows(a.upcoming.id);
  check('không ghi đè người đã điểm danh', saved[a.star.id], 'present');
  check('mate có mặt', saved[a.mate.id], 'present');
  check('star · đổi lại thành vắng', await checkIn(star, a.upcoming.id, 'absent'), true);
  check('star vắng', (await rows(a.upcoming.id))[a.star.id], 'absent');
  check('trạng thái bậy bị từ chối', await checkIn(star, a.upcoming.id, 'hack'), false);
  check('star · trận đội khác', await checkIn(star, b.upcoming.id), false);
  check('viewer · điểm danh', await checkIn(viewer, a.upcoming.id), false);
  check('adminA · điểm danh hộ qua hàm', await checkIn(adminA, a.upcoming.id), false);
  check('anon · điểm danh', await checkIn(anon, a.upcoming.id), false);
}

// ---------------------------------------------------------------
// 4. Khóa có hiệu lực ngay, dù phiên đăng nhập còn hạn.
// ---------------------------------------------------------------
async function checkLocks({ star, adminA, viewer }, a) {
  const seesPlayers = (client) => reaches(client.from('players').select('id').eq('team_id', a.id));
  const seesOwnAccount = async (client, id) => (await must(client.from('login').select('id, teams(name, is_active)').eq('id', id)))[0]?.teams?.name;

  for (const [reason, table, id, column, locked] of [
    ['khóa tài khoản', 'login', a.accounts.admin.id, 'is_active', false],
    ['còn mật khẩu tạm', 'login', a.accounts.admin.id, 'must_change_password', true],
    ['khóa đội', 'teams', a.id, 'is_active', false],
  ]) {
    await must(db.from(table).update({ [column]: locked }).eq('id', id).select());
    check(`${reason} · adminA xem cầu thủ`, await seesPlayers(adminA), false);
    check(`${reason} · adminA sửa trận`, await reaches(adminA.from('matches').update({ note: '' }).eq('team_id', a.id).select('id')), false);
    check(`${reason} · adminA vẫn đọc được lý do`, await seesOwnAccount(adminA, a.accounts.admin.id), a.name);
    check(`${reason} · đặt lại mật khẩu người khác`, (await call(adminA, 'resetPassword', { accountId: a.accounts.star.id, newPassword: PASSWORD })) === 'ok', false);
    if (table === 'teams') {
      check('khóa đội · cầu thủ', await seesPlayers(star), false);
      check('khóa đội · đóng quỹ', await reaches(viewer.from('contributions').select('id').eq('team_id', a.id)), false);
      check('khóa đội · mã mời', await must(star.rpc('get_registration_info', { p_code: a.invite_code })), null);
    }
    await must(db.from(table).update({ [column]: !locked }).eq('id', id).select());
    check(`bỏ ${reason} · adminA xem cầu thủ`, await seesPlayers(adminA), true);
  }
}

// ---------------------------------------------------------------
// 5. Edge Function "accounts".
// ---------------------------------------------------------------
async function checkAccountsFunction(clients, a, b) {
  const { anon, star, viewer, adminA, adminB, superAdmin } = clients;
  const denied = async (name, client, action, payload) =>
    check(`${name} · ${action} bị từ chối`, (await call(client, action, payload)) === 'ok', false);

  for (const [name, client] of Object.entries({ anon, star, viewer, adminA })) {
    await denied(name, client, 'createAdmin', { teamId: a.id, username: `hack ${suffix}`, password: PASSWORD });
    await denied(name, client, 'deleteAdmin', { accountId: b.accounts.admin.id });
    await denied(name, client, 'deleteTeam', { teamId: b.id });
    await denied(name, client, 'resetPassword', { accountId: b.accounts.star.id, newPassword: PASSWORD });
    await denied(name, client, 'resetPassword', { accountId: a.accounts.admin.id, newPassword: PASSWORD });
  }
  await denied('anon', anon, 'changePassword', { newPassword: PASSWORD });
  await denied('anon', anon, 'constructor', {});

  // Đăng ký
  const username = `Mới ${suffix}`;
  const register = (payload) =>
    call(anon, 'register', { username, password: PASSWORD, playerId: a.free.id, inviteCode: a.invite_code, ...payload });
  check('đăng ký · mã mời sai', await register({ inviteCode: 'SAI' }), 'Mã mời không hợp lệ');
  check('đăng ký · cầu thủ đội khác', await register({ playerId: b.free.id }), 'Cầu thủ không thuộc đội này');
  check('đăng ký · cầu thủ đã có tài khoản', await register({ playerId: a.star.id }), 'Cầu thủ này đã có tài khoản');
  check('đăng ký · trùng tên', await register({ username: a.accounts.star.username }), 'Tên đăng nhập đã tồn tại');
  check('đăng ký · mật khẩu ngắn', await register({ password: '12345' }), 'Mật khẩu tối thiểu 6 ký tự');
  check('đăng ký · gửi kèm role', await register({ role: 'Admin', team_id: b.id }), 'ok');
  const created = await must(db.from('login').select('id, role, team_id, must_change_password').eq('username', username).single());
  check('đăng ký · luôn là Player', created.role, 'Player');
  check('đăng ký · đúng đội', created.team_id, a.id);
  const direct = await anon.auth.signUp({ email: `x${suffix}@example.com`, password: PASSWORD });
  check('tự đăng ký thẳng vào Supabase Auth', !direct.error, false);

  // Đăng nhập phân biệt hoa thường
  check('sai hoa thường', (await login(username.toLowerCase())) === null, true);
  check('sai mật khẩu', (await login(username, 'saisaisai')) === null, true);
  check('chữ có dấu gõ kiểu khác (NFD)', (await login(username.normalize('NFD'))) !== null, true);

  // Admin đặt lại mật khẩu cho cầu thủ
  const freeClient = await login(username);
  const temporary = `tam-${suffix}`;
  check('adminB · đặt lại cho đội A', (await call(adminB, 'resetPassword', { accountId: created.id, newPassword: temporary })) === 'ok', false);
  check('adminA · đặt lại cho cầu thủ', await call(adminA, 'resetPassword', { accountId: created.id, newPassword: temporary }), 'ok');
  check('phiên cũ mất quyền', await reaches(freeClient.from('players').select('id')), false);
  check('phiên cũ không tự đổi được mật khẩu', (await call(freeClient, 'changePassword', { newPassword: PASSWORD })) === 'ok', false);
  check('mật khẩu cũ hết dùng', (await login(username)) === null, true);
  const tempClient = await login(username, temporary);
  check('mật khẩu tạm chưa xem được gì', await reaches(tempClient.from('players').select('id')), false);
  check('đổi mật khẩu', await call(tempClient, 'changePassword', { newPassword: `rieng-${suffix}` }), 'ok');
  const ownClient = await login(username, `rieng-${suffix}`);
  check('đổi xong xem được đội', await reaches(ownClient.from('players').select('id')), true);

  // SuperAdmin quản lý Admin: dùng luôn mật khẩu được cấp, như trước
  const adminName = `Admin mới ${suffix}`;
  check('superAdmin · tạo Admin', await call(superAdmin, 'createAdmin', { teamId: b.id, username: ` ${adminName} `, password: PASSWORD }), 'ok');
  check('superAdmin · tạo Admin trùng tên', await call(superAdmin, 'createAdmin', { teamId: b.id, username: adminName, password: PASSWORD }), 'Tên đăng nhập đã tồn tại');
  const newAdmin = await must(db.from('login').select('id').eq('username', adminName).single());
  check('Admin mới dùng được ngay', await reaches((await login(adminName)).from('players').select('id')), true);
  check('superAdmin · đặt lại cho Admin', await call(superAdmin, 'resetPassword', { accountId: newAdmin.id, newPassword: temporary }), 'ok');
  check('Admin dùng luôn mật khẩu mới', await reaches((await login(adminName, temporary)).from('players').select('id')), true);
  const ownId = (await superAdmin.auth.getUser()).data.user.id;
  check('superAdmin · tự đặt lại cho mình', (await call(superAdmin, 'resetPassword', { accountId: ownId, newPassword: temporary })) === 'ok', false);
  check('superAdmin · xóa Admin', await call(superAdmin, 'deleteAdmin', { accountId: newAdmin.id }), 'ok');
  check('Admin đã xóa không đăng nhập được', (await login(adminName, temporary)) === null, true);

  // Xóa vĩnh viễn đội
  check('superAdmin · xóa đội B', await call(superAdmin, 'deleteTeam', { teamId: b.id }), 'ok');
  check('dữ liệu đội B đã xóa', (await must(db.from('players').select('id').eq('team_id', b.id))).length, 0);
  check('tài khoản đội B đã xóa', (await login(b.accounts.admin.username)) === null, true);
}

// ---------------------------------------------------------------
const authIds = async (teamIds) => (await must(db.from('login').select('id').in('team_id', teamIds))).map((r) => r.id);
let teams = [];
let superAccount;
try {
  teams = await Promise.all([createTeam('A'), createTeam('B')]);
  const [a, b] = teams;
  superAccount = await superAdminAccount();
  const clients = {
    anon: newClient(publicKey),
    star: await login(a.accounts.star.username),
    mate: await login(a.accounts.mate.username),
    viewer: await login(a.accounts.viewer.username),
    adminA: await login(a.accounts.admin.username),
    adminB: await login(b.accounts.admin.username),
    superAdmin: await login(superAccount.username),
  };
  const never = () => false;
  const only = (team) => (t) => t === team;
  await checkMatrix(
    [
      { name: 'anon', client: clients.anon, canView: never, canManage: never },
      { name: 'Player A', client: clients.star, canView: only(a), canManage: never },
      { name: 'User A', client: clients.viewer, canView: only(a), canManage: never },
      { name: 'Admin A', client: clients.adminA, canView: only(a), canManage: only(a) },
      { name: 'Admin B', client: clients.adminB, canView: only(b), canManage: only(b) },
      { name: 'SuperAdmin', client: clients.superAdmin, canView: () => true, canManage: () => true },
    ],
    teams,
  );
  await checkAccountsAndTeams(clients, a, b);
  await checkCheckIn(clients, a, b);
  await checkLocks(clients, a);
  await checkAccountsFunction(clients, a, b);
} catch (err) {
  // Quyền bị hở có thể làm hỏng dữ liệu thử giữa chừng: vẫn in những chỗ sai đã thấy.
  failures++;
  console.log(`  DỪNG GIỮA CHỪNG: ${err.message}`);
} finally {
  const ids = teams.length ? await authIds(teams.map((t) => t.id)) : [];
  const { data: leftovers } = await db.from('teams').select('id').like('name', `Test % ${suffix}`);
  for (const team of leftovers ?? []) await db.rpc('delete_team', { p_team_id: team.id });
  if (superAccount?.isNew) ids.push(superAccount.id);
  await Promise.all(ids.map((id) => db.auth.admin.deleteUser(id)));
}

console.log(failures ? `\n${failures} chỗ SAI, ${passes} chỗ đúng` : `\nĐạt cả ${passes} kiểm tra`);
process.exit(failures ? 1 : 0);
