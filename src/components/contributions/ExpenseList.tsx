import React, { useState } from 'react';
import dayjs from 'dayjs';
import { Image as ImageIcon, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ExpenseFormModal } from './ExpenseFormModal';
import { ProofViewer } from './ProofViewer';
import { useAuth } from '../../contexts/AuthContext';
import { useTeamId } from '../../contexts/TeamContext';
import { useToast } from '../../contexts/ToastContext';
import { expenseService } from '../../services/expenseService';
import { imageService } from '../../services/imageService';
import { formatMoney, methodLabels } from '../../utils/contribution';
import { ImageError } from '../../utils/image';
import type { Expense, ExpenseFormData, ImageChange } from '../../types';

const formatDate = (date: string) => dayjs(date).format('DD/MM/YYYY');

const headerClass = 'px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider';

interface ExpenseListProps {
  expenses: Expense[];
  /** What the fund holds now, with every one of these expenses already taken out. */
  balance: number;
  /** An expense was edited or deleted, so the list and every total are out of date. */
  onChanged: () => Promise<void>;
}

/** Everyone in the team sees the expenses; admins also get the buttons to edit and delete them. */
export const ExpenseList: React.FC<ExpenseListProps> = ({ expenses, balance, onChanged }) => {
  const { isAdmin } = useAuth();
  const teamId = useTeamId();
  const { addToast } = useToast();
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<Expense | null>(null);

  // `found` is false when another admin deleted the expense in the meantime.
  const finishChange = async (found: boolean, message: string) => {
    await onChanged();
    if (found) addToast(message, 'success');
    else addToast('Khoản chi này không còn nữa, có thể vừa bị xóa', 'warning');
  };

  const handleEdit = async (values: ExpenseFormData, receipt: ImageChange) => {
    if (!editTarget) return;
    try {
      const found = await imageService.save('payment-proofs', teamId, receipt, editTarget.receiptPath, (receiptPath) =>
        expenseService.update(editTarget.id, values, receiptPath)
      );
      await finishChange(found, 'Đã cập nhật khoản chi');
      setEditTarget(null);
    } catch (err) {
      console.error('Failed to update expense:', err);
      addToast(err instanceof ImageError ? err.message : 'Không thể cập nhật khoản chi', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const found = await expenseService.delete(deleteTarget.id);
      await finishChange(found, 'Đã xóa khoản chi');
    } catch (err) {
      console.error('Failed to delete expense:', err);
      addToast('Không thể xóa khoản chi', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  const renderActions = (e: Expense) => (
    <>
      {e.receiptPath && (
        <button
          type="button"
          onClick={() => setReceiptTarget(e)}
          title="Xem ảnh hóa đơn"
          aria-label={`Xem ảnh hóa đơn của ${e.description}`}
          className="w-9 h-9 rounded-lg text-emerald-400 hover:bg-emerald-500/10 transition-all flex items-center justify-center"
        >
          <ImageIcon className="w-4 h-4" />
        </button>
      )}
      {isAdmin && (
        <>
          <button
            type="button"
            onClick={() => setEditTarget(e)}
            title="Sửa khoản chi"
            aria-label={`Sửa khoản chi ${e.description}`}
            className="w-9 h-9 rounded-lg text-white/40 hover:text-blue-400 hover:bg-blue-500/10 transition-all flex items-center justify-center"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setDeleteTarget(e)}
            title="Xóa khoản chi"
            aria-label={`Xóa khoản chi ${e.description}`}
            className="w-9 h-9 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-all flex items-center justify-center"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </>
      )}
    </>
  );

  if (expenses.length === 0) return <p className="text-center py-8 text-white/50">Chưa có khoản chi nào.</p>;

  return (
    <>
      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {expenses.map((e) => (
          <div key={e.id} className="bg-gray-900/60 border border-white/10 rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium text-white break-words min-w-0">{e.description}</span>
              <span className="font-medium text-amber-400 shrink-0">{formatMoney(e.amount)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 mt-1 min-h-9">
              <p className="text-xs text-white/50">
                {formatDate(e.spentAt)} · {methodLabels[e.method]}
              </p>
              <div className="flex gap-1 -mr-2.5 shrink-0">{renderActions(e)}</div>
            </div>
            {e.note && <p className="mt-1 text-sm text-white/70 break-words">{e.note}</p>}
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-gray-900/60 border border-white/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/5 whitespace-nowrap">
                <th className={headerClass}>Nội dung</th>
                <th className={headerClass}>Số tiền</th>
                <th className={headerClass}>Ngày chi</th>
                <th className={headerClass}>Hình thức</th>
                <th className={headerClass}>Ghi chú</th>
                <th className={`${headerClass} text-right`}>{isAdmin ? 'Thao tác' : 'Ảnh'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {expenses.map((e) => (
                <tr key={e.id} className="hover:bg-white/3 transition-colors">
                  <td className="px-5 py-3.5 font-medium text-white">{e.description}</td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">{formatMoney(e.amount)}</td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">{formatDate(e.spentAt)}</td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">{methodLabels[e.method]}</td>
                  <td className="px-5 py-3.5 text-white/80">{e.note ?? ''}</td>
                  <td className="px-5 py-1">
                    <div className="flex justify-end gap-1">{renderActions(e)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editTarget && (
        <ExpenseFormModal
          title="Sửa khoản chi"
          submitLabel="Cập nhật"
          initialValues={{
            description: editTarget.description,
            amount: editTarget.amount,
            method: editTarget.method,
            spentAt: editTarget.spentAt,
            note: editTarget.note ?? '',
          }}
          receiptPath={editTarget.receiptPath}
          available={balance + editTarget.amount}
          onSubmit={handleEdit}
          onClose={() => setEditTarget(null)}
        />
      )}

      {receiptTarget?.receiptPath && (
        <ProofViewer
          path={receiptTarget.receiptPath}
          title={`${receiptTarget.description} - ${formatMoney(receiptTarget.amount)}, ${formatDate(receiptTarget.spentAt)}`}
          onClose={() => setReceiptTarget(null)}
        />
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Xóa khoản chi"
        message={
          deleteTarget
            ? `Xóa khoản chi "${deleteTarget.description}" ${formatMoney(deleteTarget.amount)} ngày ${formatDate(deleteTarget.spentAt)}? Hành động này không thể hoàn tác.`
            : ''
        }
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};
