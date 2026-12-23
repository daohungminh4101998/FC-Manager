import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { AuthUser, RegisterPayload, RegistrationInfo } from "../types";
import { callAccounts } from "../apis/accounts";
import { supabaseClient } from "../apis/common";
import { usernameToEmail } from "../../supabase/functions/_shared/usernameEmail";

const ACCOUNT_COLUMNS =
  "id, username, role, player_id, team_id, is_active, must_change_password, teams(name, is_active)";
const CONNECTION_ERROR = "Không thể kết nối máy chủ. Vui lòng thử lại!";

/** The session must end: the account is gone, or it or its team was deactivated. */
export class AccountBlockedError extends Error {}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toUsableAuthUser(row: any): AuthUser {
  if (!row.is_active) {
    throw new AccountBlockedError("Tài khoản của bạn đã bị khóa");
  }
  if (row.teams && !row.teams.is_active) {
    throw new AccountBlockedError(`Đội ${row.teams.name} đã ngừng hoạt động`);
  }

  return {
    id: row.id,
    username: row.username,
    role: row.role,
    playerId: row.player_id,
    teamId: row.team_id,
    teamName: row.teams?.name ?? null,
    mustChangePassword: row.must_change_password,
  };
}

async function loadAccount(id: string): Promise<AuthUser> {
  const { data, error } = await supabaseClient
    .from("login")
    .select(ACCOUNT_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new AccountBlockedError("Tài khoản không còn tồn tại");

  return toUsableAuthUser(data);
}

export const authService = {
  login: async (username: string, password: string): Promise<AuthUser | null> => {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: await usernameToEmail(username),
      password,
    });

    if (error) {
      if (error.code === "invalid_credentials") return null;
      if (error.status === 429) throw new Error("Đăng nhập sai quá nhiều lần. Vui lòng đợi vài phút rồi thử lại!");
      throw new Error(CONNECTION_ERROR);
    }

    try {
      return await loadAccount(data.user.id);
    } catch (err) {
      await authService.logout();
      throw err instanceof AccountBlockedError ? err : new Error(CONNECTION_ERROR);
    }
  },

  // Re-reads the account behind the stored session so role, team and lock changes made
  // elsewhere reach a browser that is already logged in. Throws AccountBlockedError when
  // the session must end; any other error means the server couldn't be reached.
  getSession: async (): Promise<AuthUser> => {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error && isAuthRetryableFetchError(error)) throw error;
    if (!data.session) {
      throw new AccountBlockedError("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại");
    }

    // All tabs share one session, so this may be someone who logged in from another tab.
    return loadAccount(data.session.user.id);
  },

  // Only this browser: other devices of the same user stay logged in.
  logout: async (): Promise<void> => {
    await supabaseClient.auth.signOut({ scope: "local" });
  },

  register: async (payload: RegisterPayload): Promise<AuthUser> => {
    await callAccounts("register", {
      username: payload.username,
      password: payload.password,
      playerId: payload.playerId,
      inviteCode: payload.inviteCode,
    });

    const user = await authService.login(payload.username, payload.password);
    if (!user) throw new Error("Đã tạo tài khoản. Vui lòng đăng nhập!");
    return user;
  },

  // The server ends every session of the account when its password changes, this one
  // included, so log straight back in with the new password.
  changePassword: async (username: string, newPassword: string): Promise<AuthUser> => {
    await callAccounts("changePassword", { newPassword });

    const user = await authService.login(username, newPassword);
    if (!user) throw new Error("Đã đổi mật khẩu. Vui lòng đăng nhập lại!");
    return user;
  },

  /** The team behind an invite code and its players without an account; null if the code is not valid. */
  getRegistrationInfo: async (inviteCode: string): Promise<RegistrationInfo | null> => {
    const { data, error } = await supabaseClient.rpc("get_registration_info", { p_code: inviteCode });

    if (error) throw error;
    return data;
  },
};
