#!/usr/bin/env node
// Kiểm tra quyền ở tầng database: mỗi vai trò chỉ đọc/ghi được đúng phần của mình.
// Chạy lại mỗi khi sửa policy, hàm trong database hoặc Edge Function.
//
// CHỈ chạy trên Supabase local, vì nó tạo và xóa dữ liệu. Bật trước bằng: npm run dev --localhosttest
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { buildFundCsv, parseFundCsv } from '../src/utils/fundCsv.ts';
import { usernameToEmail } from '../supabase/functions/_shared/usernameEmail.ts';
import { getLocalSupabase, sql } from './local-db.mjs';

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
// Dữ liệu thử: mỗi đội đủ mọi loại dữ liệu và tài khoản. Đội C chỉ dùng cho phần 9.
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
    insertOne('expenses', { team_id: team.id, description: 'sân', amount: 1, method: 'cash', spent_at: '2026-01-01' }),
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
  expenses: (t) => ({ where: ['team_id', t.id], row: { description: 'x', amount: 1, method: 'cash', spent_at: '2026-01-01', team_id: t.id }, set: { note: '' } }),
};

async function checkMatrix(roles, teams) {
  for (const [table, describe] of Object.entries(TABLES)) {
    for (const team of teams) {
      const { where, row, set } = describe(team);
      // Lần lượt từng vai trò, vì các dòng thêm vào trùng khóa với nhau.
      for (const { name, client, canView, canManage } of roles) {
        const label = `${name} · ${table} · đội ${team === teams[0] ? 'A' : 'B'}`;
        const view = canView(team);
        const write = canManage(team);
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
  check('adminA · chuyển quỹ sang đội B', await reaches(adminA.from('contributions').update({ team_id: b.id }).eq('id', a.contribution.id).select('id')), false);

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
// 5. Cầu thủ tự sửa hồ sơ, trùng họ tên, và vô hiệu hóa cầu thủ.
// ---------------------------------------------------------------
async function checkPlayerProfile({ anon, star, mate, viewer, adminA, superAdmin }, a, b) {
  const profile = { p_name: `Ngôi Sao ${suffix}`, p_jersey_number: 10, p_position: 'FWD', p_phone: '0901234567' };
  const save = async (client, changes = {}) => {
    const { error, status } = await client.rpc('update_my_profile', { ...profile, ...changes });
    return error ? `${status} ${error.code}` : 'ok';
  };
  const snapshot = async () =>
    JSON.stringify([
      await must(db.from('players').select('*').in('team_id', [a.id, b.id]).order('id')),
      await must(db.from('login').select('*').in('team_id', [a.id, b.id]).order('id')),
    ]);
  const playerRow = (id) => must(db.from('players').select('*').eq('id', id).single());

  // Sửa được đúng 4 trường, và chỉ ở dòng của mình.
  const before = await must(db.from('players').select('*').in('team_id', [a.id, b.id]).order('id'));
  check('star · sửa hồ sơ của mình', await save(star), 'ok');
  const expected = before.map((row) =>
    row.id === a.star.id ? { ...row, name: profile.p_name, jerseyNumber: 10, position: 'FWD', phone: '0901234567' } : row);
  const after = await must(db.from('players').select('*').in('team_id', [a.id, b.id]).order('id'));
  check('chỉ 4 trường của star thay đổi', JSON.stringify(after), JSON.stringify(expected));
  check('star · lưu lại y nguyên', await save(star), 'ok');
  check('star · bỏ trống số điện thoại', await save(star, { p_phone: '' }), 'ok');
  check('mate · trùng số áo vẫn được', await save(mate, { p_name: 'mate' }), 'ok');

  // Từ đây tới hết phần này không được có gì thay đổi.
  const frozen = await snapshot();
  const patch = async (client, id, set) => (await client.from('players').update(set).eq('id', id).select('id')).status;
  check('star · sửa thẳng người khác', await patch(star, a.mate.id, { name: 'hack' }), 403);
  check('star · sửa thẳng người đội khác', await patch(star, b.star.id, { name: 'hack' }), 403);
  check('star · sửa thẳng dòng của mình', await patch(star, a.star.id, { phone: '1' }), 403);
  check('star · tự đổi đội', await patch(star, a.star.id, { team_id: b.id }), 403);
  check('viewer · sửa thẳng', await patch(viewer, a.mate.id, { name: 'hack' }), 403);
  check('anon · sửa thẳng', await patch(anon, a.mate.id, { name: 'hack' }), 401);
  for (const extra of [{ role: 'Admin' }, { p_role: 'Admin' }, { is_active: false }, { team_id: b.id }, { id: a.mate.id }, { p_player_id: a.mate.id }]) {
    check(`star · gửi kèm ${Object.keys(extra)[0]}`, await save(star, extra), '404 PGRST202');
  }
  check('star · tự đổi cầu thủ liên kết', await reaches(star.from('login').update({ player_id: a.free.id }).eq('id', a.accounts.star.id).select('id')), false);
  check('anon · gọi hàm', await save(anon), '401 42501');
  for (const [name, client] of Object.entries({ viewer, adminA, superAdmin })) {
    check(`${name} · gọi hàm`, await save(client), '403 42501');
  }
  await must(db.from('login').update({ must_change_password: true }).eq('id', a.accounts.star.id).select());
  check('còn mật khẩu tạm · gọi hàm', await save(star), '403 42501');
  await must(db.from('login').update({ must_change_password: false }).eq('id', a.accounts.star.id).select());
  for (const [label, changes] of Object.entries({
    'tên rỗng': { p_name: '  ' }, 'tên null': { p_name: null }, 'tên quá dài': { p_name: 'x'.repeat(101) },
    'số áo 0': { p_jersey_number: 0 }, 'số áo 100': { p_jersey_number: 100 }, 'số áo null': { p_jersey_number: null },
    'vị trí lạ': { p_position: 'ADMIN' }, 'vị trí null': { p_position: null }, 'số điện thoại quá dài': { p_phone: '0'.repeat(21) },
  })) {
    check(`star · ${label}`, await save(star, changes), '400 22023');
  }

  // Trùng họ tên với người đang hoạt động trong đội: chặn cả cầu thủ và admin.
  for (const name of ['mate', ' MATE ', 'Free']) {
    check(`star · trùng tên "${name}"`, await save(star, { p_name: name }), '409 23505');
  }
  const taken = profile.p_name.replace(' ', '  ').toUpperCase().normalize('NFD');
  for (const [name, client] of Object.entries({ adminA, superAdmin })) {
    const update = await client.from('players').update({ name: taken }).eq('id', a.mate.id).select('id');
    check(`${name} · sửa thành tên trùng`, update.error?.code, '23505');
    const insert = await client.from('players').insert({ name: taken, jerseyNumber: 9, position: 'GK', team_id: a.id });
    check(`${name} · thêm người trùng tên`, insert.error?.code, '23505');
  }
  check('không có gì thay đổi', await snapshot(), frozen);

  check('star · trùng tên người đã nghỉ', await save(star, { p_name: 'retired' }), 'ok');
  const activate = async (client, id, isActive) =>
    (await client.from('players').update({ is_active: isActive }).eq('id', id).select('id')).error?.code ?? 'ok';
  check('adminA · kích hoạt lại người trùng tên', await activate(adminA, a.retired.id, true), '23505');
  await must(db.from('players').update({ name: `Riêng ${suffix}` }).eq('id', b.mate.id).select());
  check('star · trùng tên người đội khác', await save(star, { p_name: `Riêng ${suffix}` }), 'ok');
  check('star · khoảng trắng thừa được bỏ', await save(star, { p_name: '  Ngôi   Sao ' }), 'ok');
  check('tên đã gọn', (await playerRow(a.star.id)).name, 'Ngôi Sao');

  // Vô hiệu hóa cầu thủ là khóa luôn tài khoản, kể cả phiên đang mở.
  const seesTeam = (client) => reaches(client.from('players').select('id').eq('team_id', a.id));
  const isLocked = async (account) => !(await must(db.from('login').select('is_active').eq('id', account.id).single())).is_active;
  for (const [name, client] of Object.entries({ adminA, superAdmin })) {
    check(`${name} · vô hiệu hóa star`, await activate(client, a.star.id, false), 'ok');
    check('star bị khóa tài khoản', await isLocked(a.accounts.star), true);
    check('star · phiên đang mở', await seesTeam(star), false);
    check('star · phiên đang mở sửa hồ sơ', await save(star), '403 42501');
    check('star · phiên đang mở đổi mật khẩu', (await call(star, 'changePassword', { newPassword: PASSWORD })) === 'ok', false);
    const again = await login(a.accounts.star.username);
    check('star · đăng nhập lại', await seesTeam(again), false);
    check('mate không bị ảnh hưởng', await seesTeam(mate), true);
    check(`${name} · kích hoạt lại star`, await activate(client, a.star.id, true), 'ok');
    check('star · dùng lại được', await seesTeam(star), true);
  }
  check('adminA · sửa cầu thủ của đội', await patch(adminA, a.mate.id, { name: 'mate', jerseyNumber: 5 }), 200);
}

// ---------------------------------------------------------------
// 6. Sửa, xóa giao dịch quỹ: ai được làm, "Đã đóng" được tính lại, và có nhật ký.
// ---------------------------------------------------------------
async function checkTransactions({ anon, star, viewer, adminA, adminB, superAdmin }, a) {
  const table = 'contribution_transactions';
  const row = { contribution_id: a.due.id, method: 'cash', paid_at: '2026-01-01' };
  const money = async () => {
    const { amount_paid, status } = await must(db.from('contribution_players').select('amount_paid, status').eq('id', a.due.id).single());
    return `${amount_paid} ${status}`;
  };
  const logs = () =>
    sql(`select action || ' ' || (old_data->>'amount') || ' ' || coalesce(new_data->>'amount', '-') || ' ' || changed_by_name || ' ' || player_name
         from private.contribution_transaction_logs where team_id = '${a.id}' order by changed_at desc limit 1`);
  const answer = async (query) => {
    const { data, error, status } = await query;
    return error ? `${status} ${error.code}` : data.length;
  };

  const { name: playerName } = await must(db.from('players').select('name').eq('id', a.star.id).single());
  await must(db.from(table).delete().eq('contribution_id', a.due.id).select());
  await must(db.from('contribution_players').update({ amount_due: 100 }).eq('id', a.due.id).select());
  check('xóa hết giao dịch', await money(), '0 unpaid');

  const { id } = await must(adminA.from(table).insert({ ...row, amount: 40 }).select('id').single());
  check('adminA · thu 40', await money(), '40 partial');
  // App bản cũ tự cộng thêm sau khi ghi giao dịch.
  await must(adminA.from('contribution_players').update({ amount_paid: 80, status: 'partial' }).eq('id', a.due.id).select());
  check('app cũ cộng thêm không làm gấp đôi', await money(), '40 partial');

  for (const [name, client, expected] of [
    ['anon', anon, '401 42501'], ['star', star, '403 42501'], ['viewer', viewer, '403 42501'], ['adminB', adminB, 0],
  ]) {
    check(`${name} · sửa giao dịch đội A`, await answer(client.from(table).update({ amount: 1 }).eq('id', id).select('id')), expected);
    check(`${name} · xóa giao dịch đội A`, await answer(client.from(table).delete().eq('id', id).select('id')), expected);
  }
  check('bị từ chối thì số liệu giữ nguyên', await money(), '40 partial');

  check('adminA · sửa thành 100', await answer(adminA.from(table).update({ amount: 100 }).eq('id', id).select('id')), 1);
  check('sửa xong tính lại', await money(), '100 paid');
  check('nhật ký sửa', logs(), `update 40 100 ${a.accounts.admin.username} ${playerName}`);
  check('superAdmin · xóa', await answer(superAdmin.from(table).delete().eq('id', id).select('id')), 1);
  check('xóa xong tính lại', await money(), '0 unpaid');
  check('nhật ký xóa', logs(), `delete 100 - ${superAccount.username} ${playerName}`);
  check('adminA · xóa giao dịch không còn', await answer(adminA.from(table).delete().eq('id', id).select('id')), 0);

  for (const [name, client] of Object.entries({ anon, star, adminA, superAdmin })) {
    check(`${name} · đọc nhật ký qua API`, !(await client.schema('private').from('contribution_transaction_logs').select('id')).error, false);
  }
}

// ---------------------------------------------------------------
// 7. Ảnh: avatar cầu thủ và ảnh chứng minh đóng quỹ.
// ---------------------------------------------------------------
/** Phần đầu của một ảnh JPEG với kích thước cho trước, đủ để server nhận ra. */
function jpeg(edge = 16, size = 0) {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, edge >> 8, edge & 255, edge >> 8, edge & 255, 1, 1, 0x11, 0]);
  return Buffer.concat([head, randomBytes(Math.max(16, size - head.length))]);
}

async function invokeImages(client, body) {
  const { data, error } = await client.functions.invoke('images', { body });
  if (!error) return { path: data.data };
  if (!error.context?.json) throw error;
  return { status: error.context.status, message: (await error.context.json()).error };
}

const uploadImage = (client, bucket, teamId, bytes = jpeg(), type = 'image/jpeg') => {
  const form = new FormData();
  form.append('bucket', bucket);
  form.append('teamId', teamId);
  form.append('file', new Blob([bytes], { type }), 'anh.jpg');
  return invokeImages(client, form);
};
const cleanupImages = async (client, bucket, ...paths) => (await invokeImages(client, { bucket, paths })).status ?? 'ok';
const canOpen = async (client, bucket, path) => !(await client.storage.from(bucket).download(path)).error;
const fileExists = (bucket, path) => canOpen(db, bucket, path);

async function checkImages({ anon, star, mate, viewer, adminA, adminB, superAdmin }, a, b) {
  const [AVATARS, PROOFS] = ['avatars', 'payment-proofs'];
  const everyone = { anon, star, viewer, adminA, adminB, superAdmin };

  // Ai tải được gì cho đội A. Tải thẳng vào Storage thì không ai được, kể cả Admin.
  const allowed = { [AVATARS]: ['star', 'adminA', 'superAdmin'], [PROOFS]: ['adminA', 'superAdmin'] };
  await Promise.all(
    Object.entries(everyone).map(async ([name, client]) => {
      for (const bucket of [AVATARS, PROOFS]) {
        const { path, status } = await uploadImage(client, bucket, a.id);
        const expected = allowed[bucket].includes(name);
        check(`${name} · tải ${bucket} cho đội A`, path ? 'ok' : status, expected ? 'ok' : 403);
        if (path) check(`${name} · dọn ảnh chưa dùng`, await cleanupImages(client, bucket, path), 'ok');
        if (path) check(`${name} · ảnh chưa dùng đã mất`, await fileExists(bucket, path), false);

        const direct = await client.storage.from(bucket).upload(`${a.id}/${randomUUID()}.jpg`, jpeg(), { contentType: 'image/jpeg' });
        check(`${name} · tải thẳng vào ${bucket}`, !direct.error, false);
      }
    }),
  );
  check('adminA · đội không có thật', (await uploadImage(adminA, AVATARS, randomUUID())).status, 403);
  check('adminA · mã đội bậy', (await uploadImage(adminA, AVATARS, 'x')).status, 403);
  check('superAdmin · bucket lạ', (await uploadImage(superAdmin, 'khac', a.id)).status, 403);
  check('superAdmin · gọi get_unused_images', !(await superAdmin.rpc('get_unused_images', { p_bucket: PROOFS, p_prefix: '' })).error, false);

  // Nội dung file, dù khai loại là image/jpeg.
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  for (const [label, bytes, status] of [
    ['file chữ', Buffer.from('không phải ảnh'), 415],
    ['file rỗng', Buffer.alloc(0), 415],
    ['PNG', png, 415],
    ['chữ ký JPEG rồi nội dung bậy', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<script>alert(1)</script>')]), 415],
    ['kích thước quá lớn', jpeg(5000), 400],
    ['hơn 1 MB', jpeg(16, 1024 * 1024 + 1), 413],
    ['hơn 3 MB', jpeg(16, 3 * 1024 * 1024), 413],
  ]) {
    check(`adminA · ${label}`, (await uploadImage(adminA, PROOFS, a.id, bytes)).status, status);
  }
  const { path: full } = await uploadImage(adminA, PROOFS, a.id, jpeg(1600, 1024 * 1024));
  check('adminA · đúng 1 MB', !!full, true);

  // Tải lên nhiều lần mà không lưu thì chỉ còn file cuối.
  const { path: proof } = await uploadImage(adminA, PROOFS, a.id);
  check('file bỏ dở lần trước đã mất', await fileExists(PROOFS, full), false);

  // Gắn ảnh vào giao dịch.
  const table = 'contribution_transactions';
  const row = { contribution_id: a.due.id, amount: 1, method: 'cash', paid_at: '2026-01-01' };
  const code = async (query) => {
    const { data, error, status } = await query;
    return error ? `${status} ${error.code}` : data.length;
  };
  const { path: proofB } = await uploadImage(adminB, PROOFS, b.id);
  await must(adminB.from(table).update({ proof_path: proofB }).eq('contribution_id', b.due.id).select());
  check('adminA · giao dịch không có ảnh', await code(adminA.from(table).insert(row).select('id')), 1);
  const { id } = await must(adminA.from(table).insert({ ...row, proof_path: proof }).select('id').single());
  check('adminA · trỏ sang ảnh đội B', await code(adminA.from(table).insert({ ...row, proof_path: proofB }).select('id')), '400 22023');
  check('adminA · ảnh không có thật', await code(adminA.from(table).insert({ ...row, proof_path: `${a.id}/x.jpg` }).select('id')), '400 22023');
  check('adminA · dùng chung một ảnh', await code(adminA.from(table).insert({ ...row, proof_path: proof }).select('id')), '409 23505');
  check('star · gỡ ảnh chứng minh', await code(star.from(table).update({ proof_path: null }).eq('id', id).select('id')), '403 42501');

  // Ai mở được ảnh chứng minh, dù ai cũng biết đúng đường dẫn.
  const open = (client) => canOpen(client, PROOFS, proof);
  for (const [name, client] of Object.entries({ ...everyone, mate })) {
    const sees = name !== 'anon' && name !== 'adminB';
    check(`${name} · mở ảnh chứng minh đội A`, await open(client), sees);
    check(`${name} · tạo link chia sẻ ảnh chứng minh`, !(await client.storage.from(PROOFS).createSignedUrl(proof, 60)).error, false);
  }
  check('link công khai của ảnh chứng minh', (await fetch(anon.storage.from(PROOFS).getPublicUrl(proof).data.publicUrl)).ok, false);
  check('adminA · liệt kê ảnh chứng minh', (await must(adminA.storage.from(PROOFS).list(a.id))).length, 0);
  for (const [column, locked] of [['is_active', false], ['must_change_password', true]]) {
    await must(db.from('login').update({ [column]: locked }).eq('id', a.accounts.admin.id).select());
    check(`adminA bị khóa (${column}) · mở ảnh`, await open(adminA), false);
    check(`adminA bị khóa (${column}) · tải ảnh`, (await uploadImage(adminA, PROOFS, a.id)).status, 403);
    await must(db.from('login').update({ [column]: !locked }).eq('id', a.accounts.admin.id).select());
  }

  // Xóa: chỉ file không còn dùng, và chỉ trong đội mình.
  await must(adminA.storage.from(PROOFS).remove([proof]));
  check('adminA · xóa thẳng trong Storage', await fileExists(PROOFS, proof), true);
  check('adminA · dọn ảnh đang dùng', await cleanupImages(adminA, PROOFS, proof), 'ok');
  check('ảnh đang dùng vẫn còn', await fileExists(PROOFS, proof), true);
  const { path: newProof } = await uploadImage(adminA, PROOFS, a.id);
  await must(adminA.from(table).update({ proof_path: newProof }).eq('id', id).select());
  for (const [name, client] of Object.entries({ anon, star, viewer, adminB })) {
    check(`${name} · dọn ảnh cũ của đội A`, await cleanupImages(client, PROOFS, proof), 403);
  }
  check('đường dẫn bậy', await cleanupImages(superAdmin, PROOFS, `${a.id}/`), 400);
  check('bị từ chối thì ảnh cũ vẫn còn', await fileExists(PROOFS, proof), true);
  check('adminA · đổi ảnh rồi dọn', await cleanupImages(adminA, PROOFS, proof, newProof), 'ok');
  check('ảnh cũ đã mất', await fileExists(PROOFS, proof), false);
  check('ảnh mới vẫn còn', await fileExists(PROOFS, newProof), true);
  await must(adminA.from(table).delete().eq('id', id).select());
  check('adminA · xóa giao dịch rồi dọn', await cleanupImages(adminA, PROOFS, newProof), 'ok');
  check('ảnh của giao dịch đã xóa cũng mất', await fileExists(PROOFS, newProof), false);

  // Avatar.
  const profile = { p_name: 'Ngôi Sao', p_jersey_number: 7, p_position: 'MID', p_phone: '' };
  const save = async (client, avatar) => {
    const { error, status } = await client.rpc('update_my_profile', avatar === undefined ? profile : { ...profile, p_avatar_path: avatar });
    return error ? `${status} ${error.code}` : 'ok';
  };
  const player = (playerId) => must(db.from('players').select('name, avatar_path').eq('id', playerId).single());
  const setAvatar = (client, playerId, avatar) => code(client.from('players').update({ avatar_path: avatar }).eq('id', playerId).select('id'));

  const { path: avatar } = await uploadImage(star, AVATARS, a.id);
  check('star · lưu avatar của mình', await save(star, avatar), 'ok');
  check('avatar đã lưu', (await player(a.star.id)).avatar_path, avatar);
  check('avatar mở được không cần đăng nhập', (await fetch(anon.storage.from(AVATARS).getPublicUrl(avatar).data.publicUrl)).ok, true);
  check('anon · liệt kê avatar', (await must(anon.storage.from(AVATARS).list(a.id))).length, 0);
  check('star · lưu hồ sơ, không đổi ảnh', await save(star), 'ok');
  check('avatar giữ nguyên', (await player(a.star.id)).avatar_path, avatar);
  const { path: avatarB } = await uploadImage(adminB, AVATARS, b.id);
  profile.p_name = 'Tên khác';
  check('star · dùng ảnh đội B', await save(star, avatarB), '400 22023');
  check('ảnh sai thì hồ sơ cũng không đổi', JSON.stringify(await player(a.star.id)), JSON.stringify({ name: 'Ngôi Sao', avatar_path: avatar }));
  const { path: spare } = await uploadImage(star, AVATARS, a.id);
  check('star · đổi avatar của mate', await setAvatar(star, a.mate.id, spare), '403 42501');
  check('star · xóa avatar của mate', await setAvatar(star, a.mate.id, null), '403 42501');
  for (const [name, client, status] of [['anon', anon, '401 42501'], ['viewer', viewer, '403 42501'], ['adminA', adminA, '403 42501']]) {
    check(`${name} · lưu avatar của mình`, await save(client, null), status);
  }
  const { path: avatarMate } = await uploadImage(adminA, AVATARS, a.id);
  check('adminA · đổi avatar cho mate', await setAvatar(adminA, a.mate.id, avatarMate), 1);
  check('adminB · đổi avatar đội A', await setAvatar(adminB, a.mate.id, null), 0);
  check('star · dọn avatar mate đang dùng', await cleanupImages(star, AVATARS, avatarMate), 'ok');
  check('avatar của mate vẫn còn', await fileExists(AVATARS, avatarMate), true);
  check('star · xóa avatar của mình', await save(star, null), 'ok');
  check('star · dọn avatar cũ', await cleanupImages(star, AVATARS, avatar), 'ok');
  check('avatar cũ đã mất', await fileExists(AVATARS, avatar), false);

  // Cầu thủ mới kèm ảnh, rồi xóa hẳn.
  const { path: avatarNew } = await uploadImage(adminA, AVATARS, a.id);
  const fresh = await must(adminA.from('players').insert({ name: 'mới', jerseyNumber: 1, position: 'GK', team_id: a.id, avatar_path: avatarNew }).select('id').single());
  await must(adminA.from('players').delete().eq('id', fresh.id).select());
  check('adminA · xóa cầu thủ rồi dọn', await cleanupImages(adminA, AVATARS, avatarNew), 'ok');
  check('avatar của cầu thủ đã xóa cũng mất', await fileExists(AVATARS, avatarNew), false);

  // Ảnh hóa đơn của khoản chi, chung bucket với ảnh chứng minh.
  const spend = (client, team, receipt) =>
    code(client.from('expenses').insert({ team_id: team.id, description: 'nước', amount: 1, method: 'cash', spent_at: '2026-01-01', receipt_path: receipt }).select('id'));
  const { path: receipt } = await uploadImage(adminA, PROOFS, a.id);
  check('adminA · khoản chi kèm ảnh', await spend(adminA, a, receipt), 1);
  check('adminA · khoản chi trỏ sang ảnh đội B', await spend(adminA, a, proofB), '400 22023');
  check('adminA · khoản chi với ảnh không có thật', await spend(adminA, a, `${a.id}/x.jpg`), '400 22023');
  check('star · mở ảnh hóa đơn', await canOpen(star, PROOFS, receipt), true);
  check('adminB · mở ảnh hóa đơn đội A', await canOpen(adminB, PROOFS, receipt), false);
  check('adminA · dọn ảnh hóa đơn đang dùng', await cleanupImages(adminA, PROOFS, receipt), 'ok');
  // Mỗi lần tải lên cũng dọn ảnh thừa của người đó.
  await uploadImage(adminA, PROOFS, a.id);
  check('ảnh hóa đơn đang dùng vẫn còn', await fileExists(PROOFS, receipt), true);
  await must(adminA.from('expenses').delete().eq('receipt_path', receipt).select());
  check('adminA · xóa khoản chi rồi dọn', await cleanupImages(adminA, PROOFS, receipt), 'ok');
  check('ảnh hóa đơn đã xóa cũng mất', await fileExists(PROOFS, receipt), false);

  // Để checkAccountsFunction kiểm tra xóa đội là xóa ảnh.
  check('adminB · gắn avatar', await setAvatar(adminB, b.star.id, avatarB), 1);
  const { path: receiptB } = await uploadImage(adminB, PROOFS, b.id);
  check('adminB · khoản chi kèm ảnh', await spend(adminB, b, receiptB), 1);
  b.images = [[PROOFS, proofB], [PROOFS, receiptB], [AVATARS, avatarB]];
}

// ---------------------------------------------------------------
// 8. Edge Function "accounts".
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
  for (const [bucket, path] of b.images) check(`ảnh ${bucket} đội B đang có`, await fileExists(bucket, path), true);
  check('superAdmin · xóa đội B', await call(superAdmin, 'deleteTeam', { teamId: b.id }), 'ok');
  check('dữ liệu đội B đã xóa', (await must(db.from('players').select('id').eq('team_id', b.id))).length, 0);
  check('nhật ký quỹ đội B đã xóa', sql(`select count(*) from private.contribution_transaction_logs where team_id = '${b.id}'`), '0');
  check('khoản chi đội B đã xóa', sql(`select count(*) from public.expenses where team_id = '${b.id}'`), '0');
  check('nhật ký khoản chi đội B đã xóa', sql(`select count(*) from private.expense_logs where team_id = '${b.id}'`), '0');
  check('tài khoản đội B đã xóa', (await login(b.accounts.admin.username)) === null, true);
  for (const [bucket, path] of b.images) check(`ảnh ${bucket} đội B đã xóa`, await fileExists(bucket, path), false);
}

// ---------------------------------------------------------------
// 9. Quỹ của đội: số còn lại, khoản chi, export và import.
// ---------------------------------------------------------------
async function checkFund({ anon, adminB, superAdmin }, b, c) {
  const [adminC, starC, viewerC] = await Promise.all(
    [c.accounts.admin, c.accounts.star, c.accounts.viewer].map((account) => login(account.username)),
  );
  const everyone = { anon, starC, viewerC, adminB, adminC, superAdmin };
  const canManage = (name) => name === 'adminC' || name === 'superAdmin';
  const answer = async (query) => {
    const { data, error, status } = await query;
    return error ? `${status} ${error.code}` : data;
  };
  const clearFund = async () => {
    sql(`delete from public.contribution_transactions t using public.contribution_players cp, public.contributions c
         where t.contribution_id = cp.id and cp.contribution_id = c.id and c.team_id = '${c.id}';
         delete from public.contributions where team_id = '${c.id}';
         delete from public.expenses where team_id = '${c.id}'`);
  };
  const totals = async (client) => {
    const result = await answer(client.rpc('get_fund_summary', { p_team_id: c.id }));
    return typeof result === 'string' ? result : `${result.totalPaid} - ${result.totalSpent} = ${result.balance}`;
  };

  // Số quỹ đổi ngay theo từng khoản đóng và khoản chi, và không tính tiền chưa đóng.
  await clearFund();
  check('quỹ trống', await totals(adminC), '0 - 0 = 0');
  const { id: contributionId } = await must(adminC.from('contributions').insert({ team_id: c.id, name: 'Quỹ', default_amount: 5000000 }).select('id').single());
  const { id: dueId } = await must(adminC.from('contribution_players').insert({ contribution_id: contributionId, player_id: c.star.id, amount_due: 5000000 }).select('id').single());
  check('chưa ai đóng', await totals(adminC), '0 - 0 = 0');
  const { id: paymentId } = await must(adminC.from('contribution_transactions').insert({ contribution_id: dueId, amount: 1000000, method: 'cash', paid_at: '2026-01-01' }).select('id').single());
  const expense = { team_id: c.id, description: 'Thuê sân', amount: 300000, method: 'cash', spent_at: '2026-01-02' };
  const { id: expenseId } = await must(adminC.from('expenses').insert(expense).select('id').single());
  for (const [name, client] of Object.entries(everyone)) {
    const expected = { anon: '401 42501', adminB: '0 - 0 = 0' }[name] ?? '1000000 - 300000 = 700000';
    check(`${name} · đóng 1.000.000, chi 300.000`, await totals(client), expected);
  }
  await must(adminC.from('contribution_transactions').update({ amount: 200000 }).eq('id', paymentId).select());
  check('sửa khoản đóng, quỹ âm', await totals(starC), '200000 - 300000 = -100000');
  await must(adminC.from('contribution_transactions').update({ amount: 1000000 }).eq('id', paymentId).select());
  await must(adminC.from('expenses').update({ amount: 400000 }).eq('id', expenseId).select());
  check('sửa khoản chi', await totals(starC), '1000000 - 400000 = 600000');
  const expenseLog = () =>
    sql(`select action || ' ' || (old_data->>'amount') || ' ' || coalesce(new_data->>'amount', '-') || ' ' || changed_by_name
         from private.expense_logs where team_id = '${c.id}' order by changed_at desc limit 1`);
  check('nhật ký sửa khoản chi', expenseLog(), `update 300000 400000 ${c.accounts.admin.username}`);
  for (const [name, client] of Object.entries({ anon, starC, viewerC })) {
    const denied = `${name === 'anon' ? 401 : 403} 42501`;
    check(`${name} · sửa khoản chi`, await answer(client.from('expenses').update({ amount: 1 }).eq('id', expenseId).select('id')), denied);
    check(`${name} · xóa khoản chi`, await answer(client.from('expenses').delete().eq('id', expenseId).select('id')), denied);
    check(`${name} · thêm khoản chi`, await answer(client.from('expenses').insert(expense).select('id')), denied);
  }
  for (const [label, wrong] of Object.entries({ 'số 0': { amount: 0 }, 'số âm': { amount: -1 }, 'số lẻ': { amount: 1.5 }, NaN: { amount: 'NaN' }, 'nội dung trống': { description: ' ' }, 'hình thức lạ': { method: 'x' } })) {
    check(`khoản chi ${label}`, await answer(adminC.from('expenses').insert({ ...expense, ...wrong }).select('id')), '400 23514');
  }
  await must(adminC.from('expenses').delete().eq('id', expenseId).select());
  check('xóa khoản chi thì quỹ về lại', await totals(starC), '1000000 - 0 = 1000000');
  check('nhật ký xóa khoản chi', expenseLog(), `delete 400000 - ${c.accounts.admin.username}`);
  check('adminC · đọc nhật ký qua API', !(await adminC.schema('private').from('expense_logs').select('id')).error, false);
  await must(adminC.from('contribution_transactions').delete().eq('id', paymentId).select());
  check('xóa khoản đóng', await totals(starC), '0 - 0 = 0');

  // Dữ liệu nhiều và khó: hơn 1.000 lần đóng, tên trùng, tên như công thức, miễn giảm có tiền,
  // đóng thừa, giao dịch 0 đồng, đợt không có người, thiếu hạn đóng, ghi chú nhiều dòng.
  await clearFund();
  const names = ['Nguyễn Văn An', 'nguyễn văn an ', '=HYPERLINK("http://x","y")', 'Trần, Bình "Béo"', "'Nháy", 'Đỗ Thị Ánh', ...Array.from({ length: 24 }, (_, i) => `Cầu thủ ${i}`)];
  const players = await must(db.from('players').insert(names.map((name, i) => ({ name, jerseyNumber: 1 + (i % 9), position: 'MID', team_id: c.id, is_active: i !== 1 }))).select('id'));
  const contributions = await must(db.from('contributions').insert([
    { name: 'Quỹ tháng 1', default_amount: 200000, due_date: '2026-01-31', description: 'dòng 1\ndòng 2; "x"', created_at: '2026-01-01T17:30:00.123456Z' },
    { name: 'Quỹ tháng 1', default_amount: 300000, due_date: null, description: null, created_at: '2026-02-01T00:00:00Z' },
    { name: '-Đợt trống', default_amount: 1, due_date: '2026-03-31', description: '', created_at: '2026-03-01T00:00:00Z' },
  ].map((row) => ({ ...row, team_id: c.id }))).select('id'));
  const dues = await must(db.from('contribution_players').insert(
    contributions.slice(0, 2).flatMap(({ id }, i) => players.map((p) => ({ contribution_id: id, player_id: p.id, amount_due: i ? 300000 : 200000 }))),
  ).select('id'));
  // Người 0 chưa đóng, người 1 miễn giảm mà không có tiền, người 2 miễn giảm sau khi đã đóng.
  await must(db.from('contribution_transactions').insert(
    dues.slice(2).flatMap(({ id }, i) => Array.from({ length: 20 }, (_, n) => ({
      contribution_id: id, amount: n === 0 ? 0 : 1000 * (i + n), method: ['cash', 'bank_transfer', 'other'][n % 3],
      paid_at: n % 4 ? `2026-01-${10 + n}` : `2026-01-${10 + n}T18:30:00Z`, note: ['', null, 'ghi chú, "x"', '+84', 'a\nb'][n % 5],
      created_at: `2026-02-01T10:${10 + n}:30.5Z`,
    }))),
  ).select('id'));
  await must(db.from('contribution_players').update({ status: 'exempt' }).in('id', [dues[1].id, dues[2].id]).select());
  await must(db.from('expenses').insert(Array.from({ length: 30 }, (_, i) => ({ ...expense, description: `@Chi ${i}`, amount: 1 + i, note: i % 2 ? 'n' : null }))).select());

  // Số liệu như app hiển thị, để so trước và sau khi khôi phục.
  const snapshot = () => sql(`
    select md5(string_agg(x, '|' order by x)) from (
      select concat_ws(',', id, name, default_amount, due_date, nullif(description, ''), date_trunc('second', created_at)) as x from public.contributions where team_id = '${c.id}'
      union all select concat_ws(',', cp.id, contribution_id, player_id, amount_due, amount_paid, status) from public.contribution_players cp join public.contributions c on c.id = contribution_id where team_id = '${c.id}'
      union all select concat_ws(',', t.id, t.contribution_id, amount, method, (paid_at at time zone 'Asia/Ho_Chi_Minh')::date, nullif(note, ''), date_trunc('second', t.created_at)) from public.contribution_transactions t join public.contribution_players cp on cp.id = t.contribution_id join public.contributions c on c.id = cp.contribution_id where team_id = '${c.id}'
      union all select concat_ws(',', id, description, amount, method, spent_at, note, date_trunc('second', created_at)) from public.expenses where team_id = '${c.id}'
    ) rows`);
  const rowCount = () => Number(sql(`select (select count(*) from public.contributions where team_id = '${c.id}') + (select count(*) from public.expenses where team_id = '${c.id}') + (select count(*) from public.players where team_id = '${c.id}')`));
  const exportCsv = async (client) => buildFundCsv(await must(client.rpc('export_fund', { p_team_id: c.id })));
  const run = (client, data, dryRun = false) => answer(client.rpc('import_fund', { p_team_id: c.id, p_data: data, p_dry_run: dryRun }));
  const withoutTime = (csv) => csv.replace(/Xuất lúc,.*/, '');

  for (const [name, client] of Object.entries(everyone)) {
    const { error, status } = await client.rpc('export_fund', { p_team_id: c.id });
    check(`${name} · export`, error ? `${status} ${error.code}` : 'ok', canManage(name) ? 'ok' : `${name === 'anon' ? 401 : 403} 42501`);
  }
  const [before, totalsBefore, csv] = [snapshot(), await totals(adminC), await exportCsv(adminC)];
  const { data, errors, warnings } = parseFundCsv(csv, c.id);
  check('file vừa export đọc lại không có lỗi', JSON.stringify([errors, warnings]), '[[],[]]');
  check('file có đủ mọi lần đóng, không bị cắt ở 1.000', data.payments.length, (dues.length - 2) * 20);
  check('đợt không có người cũng có trong file', data.contributions.map((x) => x.id).join(), contributions.map((x) => x.id).join());
  const cell = ',300000,,,'; // "Mỗi người" của đợt thứ hai, sửa ở dòng cuối cùng của đợt.
  const edited = csv.slice(0, csv.lastIndexOf(cell)) + ',300001,,,' + csv.slice(csv.lastIndexOf(cell) + cell.length);
  check('các dòng của một đợt ghi khác nhau', parseFundCsv(edited, c.id).errors.map((e) => e.message).join(), `Cột "Mỗi người" khác với dòng ${data.contributions[1].line}, dù cùng một "Mã đợt"`);
  check('người chưa đóng cũng có trong file', data.players.some((p) => p.id === dues[0].id && p.status === 'unpaid'), true);

  check('import khi quỹ còn dữ liệu', await run(adminC, data), '400 22023');
  check('xem trước khi quỹ còn dữ liệu', await run(adminC, data, true), '400 22023');
  check('bị từ chối thì dữ liệu giữ nguyên', snapshot(), before);

  // Mất hết dữ liệu quỹ, và một cầu thủ bị xóa hẳn sau đó.
  await clearFund();
  await must(db.from('players').delete().eq('id', players[5].id).select());
  const emptyCount = rowCount();
  for (const [name, client] of Object.entries(everyone)) {
    if (canManage(name)) continue;
    for (const dryRun of [true, false]) {
      check(`${name} · import (xem trước: ${dryRun})`, await run(client, data, dryRun), `${name === 'anon' ? 401 : 403} 42501`);
    }
  }
  check('adminB · import file đội C vào đội B', await answer(adminB.rpc('import_fund', { p_team_id: b.id, p_data: data, p_dry_run: false })), '400 22023');
  const preview = await run(adminC, data, true);
  check('xem trước: số dòng', [preview.contributionCount, preview.playerCount, preview.paymentCount, preview.expenseCount].join(), [3, 60, 1160, 30].join());
  check('xem trước: số tổng', `${preview.totalPaid} - ${preview.totalSpent} = ${preview.balance}`, totalsBefore);
  check('xem trước: cầu thủ sẽ tạo lại', preview.newPlayers.join(), names[5]);
  check('bỏ trống p_dry_run cũng chỉ là xem trước', (await run(adminC, data, null)).paymentCount, 1160);

  // Lỗi ở dòng cuối cùng: không dòng nào được ghi.
  const taken = await must(db.from('expenses').select('id').eq('team_id', b.id).order('created_at').limit(1).single());
  const last = data.expenses.at(-1);
  const withLast = (change) => ({ ...data, expenses: [...data.expenses.slice(0, -1), { ...last, ...change }] });
  const refused = await run(adminC, withLast({ id: taken.id }));
  check('mã của đội khác ở dòng cuối', JSON.stringify(refused.errors), JSON.stringify([{ line: last.line, message: 'Mã khoản chi này đã được dùng ở đội khác' }]));
  check('database từ chối dòng cuối', await run(adminC, withLast({ amount: 0 })), '400 23514');
  check('cầu thủ của đội khác', (await run(adminC, { ...data, players: data.players.map((p) => ({ ...p, playerId: b.star.id })) })).errors.length, data.players.length);
  check('có lỗi thì không ghi gì', rowCount(), emptyCount);

  // Hai người cùng bấm import: chỉ một lần được ghi.
  const start = Date.now();
  const both = await Promise.all([run(adminC, data), run(superAdmin, data)]);
  const seconds = (Date.now() - start) / 1000;
  check('hai lần import cùng lúc', both.map((r) => (typeof r === 'string' ? r : 'ok')).sort().join(), '400 22023,ok');
  check(`import xong trước giới hạn 8 giây của Supabase (${seconds}s)`, seconds < 6, true);
  check('khôi phục khớp hoàn toàn', snapshot(), before);
  check('số tổng khớp', await totals(starC), totalsBefore);
  check('export lại giống hệt file cũ', withoutTime(await exportCsv(superAdmin)) === withoutTime(csv), true);
  const recreated = await must(db.from('players').select('name, is_active, team_id').eq('id', players[5].id).single());
  check('cầu thủ được tạo lại, đã vô hiệu hóa', JSON.stringify(recreated), JSON.stringify({ name: names[5], is_active: false, team_id: c.id }));

  check('import cùng file lần hai', await run(adminC, data), '400 22023');
  check('import lần hai không đổi số liệu', snapshot(), before);
}

// ---------------------------------------------------------------
const authIds = async (teamIds) => (await must(db.from('login').select('id').in('team_id', teamIds))).map((r) => r.id);
let teams = [];
let superAccount;
try {
  teams = await Promise.all([createTeam('A'), createTeam('B'), createTeam('C')]);
  const [a, b, c] = teams;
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
  const checkTeamsAandB = async () => {
    await checkMatrix(
      [
        { name: 'anon', client: clients.anon, canView: never, canManage: never },
        { name: 'Player A', client: clients.star, canView: only(a), canManage: never },
        { name: 'User A', client: clients.viewer, canView: only(a), canManage: never },
        { name: 'Admin A', client: clients.adminA, canView: only(a), canManage: only(a) },
        { name: 'Admin B', client: clients.adminB, canView: only(b), canManage: only(b) },
        { name: 'SuperAdmin', client: clients.superAdmin, canView: () => true, canManage: () => true },
      ],
      [a, b],
    );
    await checkAccountsAndTeams(clients, a, b);
    await checkCheckIn(clients, a, b);
    await checkLocks(clients, a);
    await checkPlayerProfile(clients, a, b);
    await checkTransactions(clients, a);
    await checkImages(clients, a, b);
  };
  // Phần quỹ dùng đội riêng nên chạy cùng lúc được. checkAccountsFunction xóa đội B, phải để cuối.
  // Một phần dừng giữa chừng thì vẫn đợi phần kia, để không dọn dữ liệu khi nó còn đang chạy.
  const failed = (await Promise.allSettled([checkTeamsAandB(), checkFund(clients, b, c)])).find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  await checkAccountsFunction(clients, a, b);
} catch (err) {
  // Quyền bị hở có thể làm hỏng dữ liệu thử giữa chừng: vẫn in những chỗ sai đã thấy.
  failures++;
  console.log(`  DỪNG GIỮA CHỪNG: ${err.message}`);
} finally {
  const ids = teams.length ? await authIds(teams.map((t) => t.id)) : [];
  const { data: leftovers } = await db.from('teams').select('id').like('name', `Test % ${suffix}`);
  for (const team of leftovers ?? []) await db.rpc('delete_team', { p_team_id: team.id });
  for (const { id } of teams) {
    for (const bucket of ['avatars', 'payment-proofs']) {
      const { data: files } = await db.rpc('get_unused_images', { p_bucket: bucket, p_prefix: `${id}/` });
      if (files?.length) await db.storage.from(bucket).remove(files);
    }
  }
  if (superAccount?.isNew) ids.push(superAccount.id);
  await Promise.all(ids.map((id) => db.auth.admin.deleteUser(id)));
}

console.log(failures ? `\n${failures} chỗ SAI, ${passes} chỗ đúng` : `\nĐạt cả ${passes} kiểm tra`);
process.exit(failures ? 1 : 0);
