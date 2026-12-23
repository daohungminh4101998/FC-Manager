import type { Team, TeamSummary } from '../types';
import { supabaseClient } from '../apis/common';

// No 0/O, 1/I/L — invite codes get read aloud and retyped from chat messages.
const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;
const MAX_CODE_ATTEMPTS = 5;

function generateInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(INVITE_CODE_LENGTH));
  return Array.from(bytes, (b) => INVITE_CODE_ALPHABET[b % INVITE_CODE_ALPHABET.length]).join('');
}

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
    const { data, error } = await write(generateInviteCode());
    if (!error) return mapTeamRow(data);
    if (isDuplicate(error, 'teams_name_key')) throw new Error('Tên đội đã tồn tại');
    if (!isDuplicate(error, 'teams_invite_code_key')) throw error;
  }
  throw new Error('Không tạo được mã mời. Vui lòng thử lại!');
}

export const teamService = {
  getAll: async (): Promise<TeamSummary[]> => {
    const { data, error } = await supabaseClient
      .from('teams')
      .select('*, players(count), login(count)')
      .eq('login.role', 'Admin')
      .order('created_at');

    if (error) throw error;

    return (data ?? []).map((row) => ({
      ...mapTeamRow(row),
      playerCount: row.players?.[0]?.count ?? 0,
      adminCount: row.login?.[0]?.count ?? 0,
    }));
  },

  getById: async (id: string): Promise<Team | null> => {
    const { data, error } = await supabaseClient.from('teams').select('*').eq('id', id).maybeSingle();

    if (error) throw error;
    return data ? mapTeamRow(data) : null;
  },

  // Only active teams accept registrations, so a deactivated team's code
  // behaves exactly like one that does not exist.
  getByInviteCode: async (code: string): Promise<Team | null> => {
    const { data, error } = await supabaseClient
      .from('teams')
      .select('*')
      .eq('invite_code', code.trim().toUpperCase())
      .eq('is_active', true)
      .maybeSingle();

    if (error) throw error;
    return data ? mapTeamRow(data) : null;
  },

  create: (name: string): Promise<Team> =>
    withInviteCode((code) =>
      supabaseClient.from('teams').insert({ name: name.trim(), invite_code: code }).select().single()
    ),

  regenerateInviteCode: (id: string): Promise<Team> =>
    withInviteCode((code) =>
      supabaseClient.from('teams').update({ invite_code: code }).eq('id', id).select().single()
    ),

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

  // Irreversible. Runs as a single DB transaction (see delete_team in
  // supabase/migrations/01_multi_team_expand.sql) so a failure can't leave a
  // half-deleted team behind.
  deletePermanently: async (id: string): Promise<void> => {
    const { error } = await supabaseClient.rpc('delete_team', { p_team_id: id });
    if (error) throw error;
  },
};
