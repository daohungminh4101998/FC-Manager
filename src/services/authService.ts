import type { AuthUser, RegisterPayload, Player } from "../types";
import { supabaseClient } from "../apis/common";
import { playerService } from "./playerService";
import { teamService } from "./teamService";

const ACCOUNT_COLUMNS = "id, username, role, player_id, team_id, is_active, teams(name, is_active)";

/** The account still exists but may not be used: it, or its team, was deactivated. */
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
  };
}

async function usernameExists(username: string): Promise<boolean> {
  const { data, error } = await supabaseClient
    .from("login")
    .select("id")
    .eq("username", username)
    .maybeSingle();

  if (error) throw error;
  return !!data;
}

async function playerHasAccount(playerId: string): Promise<boolean> {
  const { data, error } = await supabaseClient
    .from("login")
    .select("id")
    .eq("player_id", playerId)
    .maybeSingle();

  if (error) throw error;
  return !!data;
}

export const authService = {
  login: async (username: string, password: string): Promise<AuthUser | null> => {
    const { data, error } = await supabaseClient
      .from("login")
      .select(ACCOUNT_COLUMNS)
      .eq("username", username)
      .eq("password_hash", password)
      .maybeSingle();

    if (error) throw new Error("Không thể kết nối máy chủ. Vui lòng thử lại!");

    return data ? toUsableAuthUser(data) : null;
  },

  // Re-reads a stored session so role, team and lock changes made elsewhere
  // reach a browser that is already logged in. Throws AccountBlockedError when
  // the session must end; any other error means the server couldn't be reached.
  getSession: async (id: string): Promise<AuthUser> => {
    const { data, error } = await supabaseClient
      .from("login")
      .select(ACCOUNT_COLUMNS)
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new AccountBlockedError("Tài khoản không còn tồn tại");

    return toUsableAuthUser(data);
  },

  register: async (payload: RegisterPayload): Promise<AuthUser> => {
    // Checked again on submit: the code may have been changed, or the player
    // picked under a different code, since the form loaded.
    const team = await teamService.getByInviteCode(payload.inviteCode);
    if (!team) throw new Error("Mã mời không hợp lệ");

    const teamPlayers = await playerService.getActive(team.id);
    if (!teamPlayers.some((p) => p.id === payload.playerId)) {
      throw new Error("Cầu thủ không thuộc đội này");
    }

    if (await usernameExists(payload.username)) {
      throw new Error("Tên đăng nhập đã tồn tại");
    }

    if (await playerHasAccount(payload.playerId)) {
      throw new Error("Cầu thủ này đã có tài khoản");
    }

    const { data, error } = await supabaseClient
      .from("login")
      .insert({
        username: payload.username,
        password_hash: payload.password,
        role: "Player",
        player_id: payload.playerId,
        team_id: team.id,
      })
      .select(ACCOUNT_COLUMNS)
      .single();

    if (error) {
      // Race-condition fallback in case two registrations land between the pre-checks above and this insert.
      if (error.code === "23505") {
        if (error.message.includes("player_id")) {
          throw new Error("Cầu thủ này đã có tài khoản");
        }
        throw new Error("Tên đăng nhập đã tồn tại");
      }
      throw error;
    }

    return toUsableAuthUser(data);
  },

  getAvailablePlayersForRegistration: async (teamId: string): Promise<Player[]> => {
    const [activePlayers, taken] = await Promise.all([
      playerService.getActive(teamId),
      supabaseClient.from("login").select("player_id").eq("team_id", teamId).eq("role", "Player").not("player_id", "is", null),
    ]);

    if (taken.error) throw taken.error;

    const takenIds = new Set((taken.data ?? []).map((r) => r.player_id as string));
    return activePlayers.filter((p) => !takenIds.has(p.id));
  },
};
