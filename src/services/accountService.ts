import type { AdminAccount } from '../types';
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

// Team admin accounts, managed by the super admin. Every write is filtered by
// role = 'Admin' so it can never touch the super admin or a player account.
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

  createAdmin: async (teamId: string, username: string, password: string): Promise<AdminAccount> => {
    const { data, error } = await supabaseClient
      .from('login')
      .insert({ username: username.trim(), password_hash: password, role: 'Admin', team_id: teamId })
      .select(ADMIN_COLUMNS)
      .single();

    if (error) {
      if (error.code === '23505') throw new Error('Tên đăng nhập đã tồn tại');
      throw error;
    }
    return mapAdminRow(data);
  },

  resetPassword: async (id: string, password: string): Promise<void> => {
    const { error } = await supabaseClient
      .from('login')
      .update({ password_hash: password })
      .eq('id', id)
      .eq('role', 'Admin');
    if (error) throw error;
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
    const { error } = await supabaseClient.from('login').delete().eq('id', id).eq('role', 'Admin');
    if (error) throw error;
  },
};
