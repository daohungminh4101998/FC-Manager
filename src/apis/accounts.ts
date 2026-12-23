import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabaseClient } from './common';

type AccountAction =
  | 'register'
  | 'changePassword'
  | 'resetPassword'
  | 'createAdmin'
  | 'deleteAdmin'
  | 'deleteTeam';

/**
 * Calls the "accounts" Edge Function (supabase/functions/accounts), the only place
 * allowed to create, delete or change the password of an account. Throws an Error
 * whose message can be shown to the user.
 */
export async function callAccounts<T = null>(action: AccountAction, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseClient.functions.invoke('accounts', { body: { action, ...payload } });

  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      if (typeof body?.error === 'string') throw new Error(body.error);
    }
    throw new Error('Không thể kết nối máy chủ. Vui lòng thử lại!');
  }
  return data.data as T;
}
