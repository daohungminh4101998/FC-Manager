import type { Team, TeamSummary } from '../types';
import { callAccounts } from '../apis/accounts';
import { supabaseClient } from '../apis/common';
import { randomCode } from '../utils/randomCode';

// No 0/O, 1/I/L — invite codes get read aloud and retyped from chat messages.
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;
const MAX_CODE_ATTEMPTS = 5;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapTeamRow(row: any): Team {
  return {
    id: row.id,
    name: row.name,
    inviteCode: row.invite_code,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

function isDuplicate(error: { code?: string; message: string }, constraint: string): boolean {
  return error.code === '23505' && error.message.includes(constraint);
}

// Runs a write that needs a fresh invite code, retrying on the (very unlikely)
// chance the generated code is already taken by another team.
async function withInviteCode(
  write: (code: string) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>
): Promise<Team> {
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
    const { data, error } = await write(randomCode(INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH));
    if (!error) return mapTeamRow(data);
    if (isDuplicate(error, 'teams_name_key')) throw new Error('Tên đội đã tồn tại');
    if (!isDuplicate(error, 'teams_invite_code_key')) throw error;
  }
  throw new Error('Không tạo được mã mời. Vui lòng thử lại!');
}

export const teamService = {
  getAll: async (): Promise<TeamSummary[]> => {
    // login(count) would need read access to every login column, password_hash included.
    const { data, error } = await supabaseClient
      .from('teams')
      .select('*, players(count), login(id)')
      .eq('login.role', 'Admin')
      .order('created_at');

    if (error) throw error;

    return (data ?? []).map((row) => ({
      ...mapTeamRow(row),
      playerCount: row.players?.[0]?.count ?? 0,
      adminCount: row.login?.length ?? 0,
    }));
  },

  getById: async (id: string): Promise<Team | null> => {
    const { data, error } = await supabaseClient.from('teams').select('*').eq('id', id).maybeSingle();

    if (error) throw error;
    return data ? mapTeamRow(data) : null;
  },

  create: (name: string): Promise<Team> =>
    withInviteCode((code) =>
      supabaseClient.from('teams').insert({ name: name.trim(), invite_code: code }).select().single()
    ),

  // Through a function because a team's Admin may change the code but nothing else on the team.
  regenerateInviteCode: (id: string): Promise<Team> =>
    withInviteCode((code) => supabaseClient.rpc('set_invite_code', { p_team_id: id, p_code: code })),

  rename: async (id: string, name: string): Promise<void> => {
    const { error } = await supabaseClient.from('teams').update({ name: name.trim() }).eq('id', id);

    if (error) {
      if (isDuplicate(error, 'teams_name_key')) throw new Error('Tên đội đã tồn tại');
      throw error;
    }
  },

  setActive: async (id: string, isActive: boolean): Promise<void> => {
    const { error } = await supabaseClient.from('teams').update({ is_active: isActive }).eq('id', id);
    if (error) throw error;
  },

  // Irreversible. The Edge Function runs the delete_team DB function, a single
  // transaction, so a failure can't leave a half-deleted team behind.
  deletePermanently: async (id: string): Promise<void> => {
    await callAccounts('deleteTeam', { teamId: id });
  },
};
