import { invokeFunction } from './functions';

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
export function callAccounts<T = null>(action: AccountAction, payload: Record<string, unknown>): Promise<T> {
  return invokeFunction<T>('accounts', { action, ...payload });
}
