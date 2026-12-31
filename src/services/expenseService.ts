import type { Expense, ExpenseFormData, PaymentMethod } from '../types';
import { supabaseClient } from '../apis/common';
import { imageService } from './imageService';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapExpenseRow = (row: any): Expense => ({
  id: row.id,
  description: row.description,
  amount: row.amount,
  method: row.method as PaymentMethod,
  spentAt: row.spent_at,
  note: row.note ?? null,
  receiptPath: row.receipt_path ?? null,
  createdAt: row.created_at,
});

const toRow = (data: ExpenseFormData) => ({
  description: data.description.trim(),
  amount: data.amount,
  method: data.method,
  spent_at: data.spentAt,
  note: data.note.trim() || null,
});

// Expenses come out of the team's whole fund: see fundService.getSummary for what is left of it.
// receiptPath in create and update comes from imageService.save, with the "payment-proofs" bucket.
export const expenseService = {
  getAll: async (teamId: string): Promise<Expense[]> => {
    const { data, error } = await supabaseClient
      .from('expenses')
      .select('*')
      .eq('team_id', teamId)
      .order('spent_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapExpenseRow);
  },

  create: async (teamId: string, data: ExpenseFormData, receiptPath?: string | null): Promise<void> => {
    const { error } = await supabaseClient
      .from('expenses')
      .insert({ ...toRow(data), team_id: teamId, receipt_path: receiptPath });

    if (error) throw error;
  },

  // Both return false when the expense no longer exists, e.g. another admin just deleted it.
  // The database logs who changed what.
  update: async (id: string, data: ExpenseFormData, receiptPath?: string | null): Promise<boolean> => {
    const { data: updated, error } = await supabaseClient
      .from('expenses')
      .update({ ...toRow(data), receipt_path: receiptPath })
      .eq('id', id)
      .select('id');

    if (error) throw error;
    return updated.length > 0;
  },

  delete: async (id: string): Promise<boolean> => {
    const { data: deleted, error } = await supabaseClient.from('expenses').delete().eq('id', id).select();

    if (error) throw error;
    await imageService.cleanup('payment-proofs', ...deleted.map((row) => row.receipt_path));
    return deleted.length > 0;
  },
};
