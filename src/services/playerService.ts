import type { Player, PlayerFormData } from "../types";
import { supabaseClient } from "../apis/common";
import { imageService } from "./imageService";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapPlayerRow(row: any): Player {
  return {
    id: row.id,
    name: row.name,
    jerseyNumber: row.jerseyNumber,
    position: row.position,
    phone: row.phone,
    createdAt: row.createdAt,
    isActive: row.is_active,
    avatarPath: row.avatar_path ?? null,
  };
}

// Two active players of a team can't share a name (index players_active_name_key).
function toPlayerError(error: { code?: string }, duplicateMessage = "Đội đã có cầu thủ tên này"): unknown {
  return error.code === "23505" ? new Error(duplicateMessage) : error;
}

// In the writes below, avatarPath is the path of an uploaded file, null to remove the avatar or
// undefined to leave it alone: see imageService.save.
export const playerService = {

  async getAll(teamId: string): Promise<Player[]> {
    const { data, error } = await supabaseClient
      .from("players")
      .select("*")
      .eq("team_id", teamId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data ?? []).map(mapPlayerRow);
  },

  async getActive(teamId: string): Promise<Player[]> {
    const { data, error } = await supabaseClient
      .from("players")
      .select("*")
      .eq("team_id", teamId)
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data ?? []).map(mapPlayerRow);
  },

  async getById(id: string): Promise<Player | undefined> {
    const { data, error } = await supabaseClient
      .from("players")
      .select("*")
      .eq("id", id)
      .single();

    if (error) throw error;

    return data ? mapPlayerRow(data) : undefined;
  },

  async create(teamId: string, data: PlayerFormData, avatarPath?: string | null): Promise<Player> {
    const { data: player, error } = await supabaseClient
      .from("players")
      .insert({ ...data, is_active: true, team_id: teamId, avatar_path: avatarPath })
      .select()
      .single();

    if (error) throw toPlayerError(error);

    return mapPlayerRow(player);
  },

  async update(id: string, data: PlayerFormData, avatarPath?: string | null): Promise<Player> {
    const { data: player, error } = await supabaseClient
      .from("players")
      .update({ ...data, avatar_path: avatarPath })
      .eq("id", id)
      .select()
      .single();

    if (error) throw toPlayerError(error);

    return mapPlayerRow(player);
  },

  // For players, who can't write to the table. The database works out whose profile it is
  // from the session, so there is no id to pass, and only these fields can change.
  async updateMyProfile(data: PlayerFormData, avatarPath?: string | null): Promise<void> {
    const { error } = await supabaseClient.rpc("update_my_profile", {
      p_name: data.name,
      p_jersey_number: data.jerseyNumber,
      p_position: data.position,
      p_phone: data.phone ?? "",
      // Two versions of the function exist: sending this picks the one that also sets the avatar.
      ...(avatarPath !== undefined && { p_avatar_path: avatarPath }),
    });

    if (!error) return;
    // 42501 and 22023 are raised by the function itself, with a message for the user.
    if (error.code === "42501" || error.code === "22023") throw new Error(error.message);
    throw toPlayerError(error);
  },

  // Also locks or unlocks the player's account (trigger players_sync_login).
  async setActive(id: string, isActive: boolean): Promise<void> {
    const { error } = await supabaseClient
      .from("players")
      .update({ is_active: isActive })
      .eq("id", id);

    if (error) {
      throw toPlayerError(
        error,
        "Đội đang có cầu thủ khác cùng tên. Hãy đổi tên cầu thủ đó trước khi kích hoạt lại!",
      );
    }
  },

  // Returns true if this player has any history recorded against them
  // (attendance, performance stats, or contribution obligations) — used to
  // decide whether a hard delete is safe or must fall back to deactivation.
  async hasRelatedRecords(id: string): Promise<boolean> {
    const checks = await Promise.all([
      supabaseClient.from("attendance_records").select("id", { count: "exact", head: true }).eq("player_id", id),
      supabaseClient.from("match_performances").select("id", { count: "exact", head: true }).eq("player_id", id),
      supabaseClient.from("goalkeeper_stats").select("id", { count: "exact", head: true }).eq("player_id", id),
      supabaseClient.from("match_defenders").select("id", { count: "exact", head: true }).eq("player_id", id),
      supabaseClient.from("contribution_players").select("id", { count: "exact", head: true }).eq("player_id", id),
    ]);

    checks.forEach(({ error }) => {
      if (error) throw error;
    });

    return checks.some(({ count }) => (count ?? 0) > 0);
  },

  async delete(id: string): Promise<void> {
    const { data, error } = await supabaseClient
      .from("players")
      .delete()
      .eq("id", id)
      .select();

    if (error) throw error;
    await imageService.cleanup("avatars", ...data.map((row) => row.avatar_path));
  },
};
