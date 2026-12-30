import type { Contribution, ContributionFormData, ContributionPlayer, ContributionTransaction, PaymentFormData, PaymentMethod, ContributionPaymentStatus } from '../types';
import { supabaseClient } from '../apis/common';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapTransactionRow = (row: any): ContributionTransaction => ({
  id: row.id,
  contributionPlayerId: row.contribution_id,
  amount: row.amount,
  paidAt: row.paid_at,
  method: row.method as PaymentMethod,
  note: row.note ?? null,
  createdAt: row.created_at,
});

export const contributionService = {
  // Contribution CRUD
  getAll: async (teamId: string): Promise<Contribution[]> => {
    const { data, error } = await supabaseClient
      .from('contributions')
      .select('*')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data ?? [];
  },

  // Scoped by team because the id comes straight from the URL: another team's
  // contribution must read as "not found".
  getById: async (id: string, teamId: string): Promise<Contribution | null> => {
    const { data, error } = await supabaseClient
      .from('contributions')
      .select('*')
      .eq('id', id)
      .eq('team_id', teamId)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  create: async (teamId: string, data: ContributionFormData): Promise<Contribution> => {
    const now = new Date().toISOString();
    const { data: newContribution, error } = await supabaseClient
      .from('contributions')
      .insert([
        {
          team_id: teamId,
          name: data.name,
          default_amount: data.default_amount,
          due_date: data.due_date,
          description: data.description ?? null,
          created_at: now,
        },
      ])
      .select();

    if (error) throw error;
    const contribution = newContribution[0];
    await contributionService.initializePlayers(
      teamId,
      contribution.id,
      contribution.default_amount
    );
    return newContribution[0];
  },

  update: async (id: string, data: Partial<ContributionFormData>): Promise<Contribution> => {
    const updates: any = {};
    if (data.name !== undefined) updates.name = data.name;
    if (data.default_amount !== undefined) updates.default_amount = data.default_amount;
    if (data.due_date !== undefined) updates.due_date = data.due_date;
    if (data.description !== undefined) {
      updates.description = data.description ?? null;
    } else {
      // if description is explicitly set to undefined, we keep existing? We'll not update.
    }
    // If no fields to update, just return current.
    if (Object.keys(updates).length === 0) {
      const { data: current } = await supabaseClient
        .from('contributions')
        .select('*')
        .eq('id', id)
        .single();
      if (current === null) throw new Error('Contribution not found');
      return current;
    }

    const { data: updated, error } = await supabaseClient
      .from('contributions')
      .update(updates)
      .eq('id', id)
      .select();

    if (error) throw error;
    return updated[0];
  },

  // Explicit two-step delete: remove child contribution_players first so this
  // works correctly regardless of the live FK's ON DELETE rule (RESTRICT vs
  // CASCADE) — callers are expected to have already confirmed no player under
  // this contribution has any transactions before calling this.
  delete: async (id: string): Promise<void> => {
    try {
      const { error: childError } = await supabaseClient
        .from('contribution_players')
        .delete()
        .eq('contribution_id', id);
      if (childError) throw childError;

      const { error } = await supabaseClient.from('contributions').delete().eq('id', id);
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      if (err?.code === '23503') {
        throw new Error(
          'Không thể xóa đợt thu vì đã có giao dịch thanh toán. Vui lòng xử lý từng nghĩa vụ đóng góp trước.'
        );
      }
      throw err;
    }
  },

  // Deleting a single player's contribution obligation. Blocked at the DB
  // level (23503) if that player already has contribution_transactions.
  deleteContributionPlayer: async (contributionPlayerId: string): Promise<void> => {
    try {
      const { error } = await supabaseClient
        .from('contribution_players')
        .delete()
        .eq('id', contributionPlayerId);
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      if (err?.code === '23503') {
        throw new Error(
          'Không thể xóa: cầu thủ này đã có giao dịch thanh toán. Vui lòng xóa các giao dịch liên quan trước, hoặc đặt trạng thái miễn giảm thay vì xóa.'
        );
      }
      throw err;
    }
  },

  // Players for a contribution
  getPlayers: async (contributionId: string): Promise<ContributionPlayer[]> => {
    const { data, error } = await supabaseClient
      .from('contribution_players')
      .select('*, players(name, jerseyNumber)')
      .eq('contribution_id', contributionId);

    if (error) throw error;
    const players: ContributionPlayer[] = (data ?? []).map((item) => ({
      id: item.id,
      contributionId: item.contribution_id,
      playerId: item.player_id,
      amountDue: item.amount_due,
      amountPaid: item.amount_paid,
      status: item.status as ContributionPaymentStatus,
      players: item.players
        ? { name: item.players.name, jerseyNumber: item.players.jerseyNumber }
        : undefined,
    }));
    // Without this, Postgres moves a row to the end each time a payment updates it.
    return players.sort(
      (a, b) =>
        (a.players?.name ?? '').localeCompare(b.players?.name ?? '', 'vi') || a.id.localeCompare(b.id)
    );
  },

  // Initialize players for a contribution (called when contribution created)
  initializePlayers: async (teamId: string, contributionId: string, default_amount: number): Promise<void> => {
    // Get all active players of this team
    const { data: players, error: playersError } = await supabaseClient
      .from('players')
      .select('id')
      .eq('team_id', teamId)
      .eq('is_active', true);

    if (playersError) throw playersError;
    if (!players || players.length === 0) return;

    const playerRecords = players.map((p) => ({
      contribution_id: contributionId,
      player_id: p.id,
      amount_due: default_amount,
      amount_paid: 0,
      status: 'unpaid' as ContributionPaymentStatus,
    }));

    const { error } = await supabaseClient
      .from('contribution_players')
      .insert(playerRecords);

    if (error) throw error;
  },

  // Record a payment transaction
  addTransaction: async (
    contributionPlayerId: string,
    amount: number,
    method: PaymentMethod,
    paidAt: string,
    note?: string | null
  ): Promise<ContributionTransaction> => {
    const now = new Date().toISOString();
    const { data: transaction, error } = await supabaseClient
      .from('contribution_transactions')
      .insert([
        {
          contribution_id: contributionPlayerId,
          amount,
          method,
          paid_at: paidAt,
          note: note ?? null,
          created_at: now,
        },
      ])
      .select();

    if (error) throw error;
    return transaction[0];
  },

  // Both return false when the transaction no longer exists, e.g. another admin just deleted it.
  // The database then recomputes the player's amount_paid and status, and logs the change
  // (supabase/sql/10_contribution_transaction_edit.sql).
  updateTransaction: async (id: string, data: PaymentFormData): Promise<boolean> => {
    const { data: updated, error } = await supabaseClient
      .from('contribution_transactions')
      .update({
        amount: data.amount,
        method: data.method,
        paid_at: data.paidAt,
        note: data.note.trim() || null,
      })
      .eq('id', id)
      .select('id');

    if (error) throw error;
    return updated.length > 0;
  },

  deleteTransaction: async (id: string): Promise<boolean> => {
    const { data: deleted, error } = await supabaseClient
      .from('contribution_transactions')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) throw error;
    return deleted.length > 0;
  },

  // Update player payment status after a transaction. SQL 10 makes the database do this itself
  // and override what is written here, so this can go once 10 has run on production.
  updatePlayerPayment: async (
    contributionPlayerId: string,
    amountPaid: number
  ): Promise<void> => {
    // Get current player record
    const { data: playerData, error: fetchError } = await supabaseClient
      .from('contribution_players')
      .select('amount_due, amount_paid')
      .eq('id', contributionPlayerId)
      .single();

    if (fetchError) throw fetchError;
    if (!playerData) throw new Error('Player record not found');

    const newAmountPaid = (playerData.amount_paid ?? 0) + amountPaid;
    let status: ContributionPaymentStatus;
    if (newAmountPaid >= playerData.amount_due) {
      status = 'paid';
    } else if (newAmountPaid > 0) {
      status = 'partial';
    } else {
      status = 'unpaid';
    }
    // Note: exempt status is not changed via payments; assume set elsewhere.

    const { error: updateError } = await supabaseClient
      .from('contribution_players')
      .update({
        amount_paid: newAmountPaid,
        status,
      })
      .eq('id', contributionPlayerId);

    if (updateError) throw updateError;
  },

  // Records everything the player still owes as one transaction, and returns the amount (0 if
  // nothing was owed). The balance is read here, not taken from the page: a team can have
  // several admins recording payments, so the page may be out of date and would collect the
  // same money twice.
  payRemaining: async (
    contributionPlayerId: string,
    method: PaymentMethod,
    paidAt: string
  ): Promise<number> => {
    const { data, error } = await supabaseClient
      .from('contribution_players')
      .select('amount_due, amount_paid')
      .eq('id', contributionPlayerId)
      .single();

    if (error) throw error;

    const remaining = data.amount_due - data.amount_paid;
    if (remaining <= 0) return 0;

    await contributionService.addTransaction(contributionPlayerId, remaining, method, paidAt);
    await contributionService.updatePlayerPayment(contributionPlayerId, remaining);
    return remaining;
  },

  // Get transaction history for a contribution player
  getTransactions: async (
    contributionPlayerId: string
  ): Promise<ContributionTransaction[]> => {
    const { data, error } = await supabaseClient
      .from('contribution_transactions')
      .select('*')
      .eq('contribution_id', contributionPlayerId)
      .order('paid_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapTransactionRow);
  },

  // Get transaction history for a contribution (all players)
  getTransactionsByContributionId: async (
    contributionId: string
  ): Promise<ContributionTransaction[]> => {
    // Get all contribution player ids for this contribution
    const { data: playerData, error: playerError } = await supabaseClient
      .from('contribution_players')
      .select('id')
      .eq('contribution_id', contributionId);

    if (playerError) throw playerError;

    const playerIds = playerData?.map(p => p.id) || [];

    if (playerIds.length === 0) {
      return [];
    }

    const { data: transactionData, error: transactionError } = await supabaseClient
      .from('contribution_transactions')
      .select('*')
      .in('contribution_id', playerIds)
      .order('paid_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (transactionError) throw transactionError;

    return (transactionData ?? []).map(mapTransactionRow);
  },

  // Get summary stats for a contribution
  getSummary: async (contributionId: string) => {
    const { data: players, error } = await supabaseClient
      .from('contribution_players')
      .select('amount_due, amount_paid, status')
      .eq('contribution_id', contributionId);

    if (error) throw error;

    const totalDue = players?.reduce((sum, p) => sum + (p.amount_due ?? 0), 0) ?? 0;
    const totalPaid = players?.reduce((sum, p) => sum + (p.amount_paid ?? 0), 0) ?? 0;
    const paidCount = players?.filter((p) => p.status === 'paid').length ?? 0;
    const partialCount = players?.filter((p) => p.status === 'partial').length ?? 0;
    const unpaidCount = players?.filter((p) => p.status === 'unpaid').length ?? 0;
    const exemptCount = players?.filter((p) => p.status === 'exempt').length ?? 0;

    return {
      totalDue,
      totalPaid,
      remaining: totalDue - totalPaid,
      paidCount,
      partialCount,
      unpaidCount,
      exemptCount,
      playerCount: players?.length ?? 0,
    };
  },
};