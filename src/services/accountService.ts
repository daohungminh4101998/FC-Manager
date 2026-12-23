import type { AdminAccount, PlayerAccount } from '../types';
import { callAccounts } from '../apis/accounts';
import { supabaseClient } from '../apis/common';

const ADMIN_COLUMNS = 'id, username, is_active, created_at';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapAdminRow(row: any): AdminAccount {
  return {
    id: row.id,
    username: row.username,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

// Team admin accounts, managed by the super admin, and players' passwords, managed by
// their team's admin. Everything that touches a password or creates/deletes an account
// goes through the "accounts" Edge Function, which checks who is asking.
export const accountService = {
  getAdmins: async (teamId: string): Promise<AdminAccount[]> => {
    const { data, error } = await supabaseClient
      .from('login')
      .select(ADMIN_COLUMNS)
      .eq('team_id', teamId)
      .eq('role', 'Admin')
      .order('created_at');

    if (error) throw error;
    return (data ?? []).map(mapAdminRow);
  },

  createAdmin: async (teamId: string, username: string, password: string): Promise<AdminAccount> =>
    mapAdminRow(await callAccounts('createAdmin', { teamId, username, password })),

  /** A player gets it as a temporary password and must change it; an admin keeps it. */
  resetPassword: async (id: string, newPassword: string): Promise<void> => {
    await callAccounts('resetPassword', { accountId: id, newPassword });
  },

  setActive: async (id: string, isActive: boolean): Promise<void> => {
    const { error } = await supabaseClient
      .from('login')
      .update({ is_active: isActive })
      .eq('id', id)
      .eq('role', 'Admin');
    if (error) throw error;
  },

  delete: async (id: string): Promise<void> => {
    await callAccounts('deleteAdmin', { accountId: id });
  },

  getPlayerAccounts: async (teamId: string): Promise<PlayerAccount[]> => {
    const { data, error } = await supabaseClient
      .from('login')
      .select('id, username, player_id')
      .eq('team_id', teamId)
      .eq('role', 'Player');

    if (error) throw error;
    return (data ?? []).map((row) => ({ id: row.id, username: row.username, playerId: row.player_id }));
  },
};
