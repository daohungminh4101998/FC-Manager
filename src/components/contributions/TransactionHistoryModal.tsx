import React, { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { Image as ImageIcon, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { PaymentFormModal } from './PaymentFormModal';
import { ProofViewer } from './ProofViewer';
import { useAuth } from '../../contexts/AuthContext';
import { useTeamId } from '../../contexts/TeamContext';
import { useToast } from '../../contexts/ToastContext';
import { contributionService } from '../../services/contributionService';
import { imageService } from '../../services/imageService';
import { formatMoney, methodLabels } from '../../utils/contribution';
import { ImageError } from '../../utils/image';
import type { ContributionPlayer, ContributionTransaction, ImageChange, PaymentFormData } from '../../types';

const formatDate = (date: string) => dayjs(date).format('DD/MM/YYYY');

interface TransactionHistoryModalProps {
  contributionId: string;
  /** Everyone in the contribution, for the names. */
  players: ContributionPlayer[];
  /** Only this player's payments. Leave out for the whole contribution. */
  player?: ContributionPlayer | null;
  onClose: () => void;
  /** A payment was edited or deleted, so every total on the page behind is out of date. */
  onChanged: () => Promise<void>;
}

export const TransactionHistoryModal: React.FC<TransactionHistoryModalProps> = ({
  contributionId,
  players,
  player,
  onClose,
  onChanged,
}) => {
  const { isAdmin } = useAuth();
  const teamId = useTeamId();
  const { addToast } = useToast();
  const [transactions, setTransactions] = useState<ContributionTransaction[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [editTarget, setEditTarget] = useState<ContributionTransaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContributionTransaction | null>(null);
  const [proofTarget, setProofTarget] = useState<ContributionTransaction | null>(null);

  const nameOf = (t: ContributionTransaction) =>
    players.find((p) => p.id === t.contributionPlayerId)?.players?.name ?? 'Unknown';

  const load = async () => {
    try {
      setTransactions(
        player
          ? await contributionService.getTransactions(player.id)
          : await contributionService.getTransactionsByContributionId(contributionId)
      );
      setStatus('ready');
    } catch (err) {
      console.error('Failed to load transaction history:', err);
      addToast('Không thể tải lịch sử giao dịch', 'error');
      // After an edit, the list already on screen is better than nothing.
      setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
    }
  };

  useEffect(() => {
    load();
  }, []);

  // `found` is false when another admin deleted the payment in the meantime.
  const finishChange = async (found: boolean, message: string) => {
    await Promise.all([load(), onChanged()]);
    if (found) addToast(message, 'success');
    else addToast('Giao dịch này không còn nữa, có thể vừa bị xóa', 'warning');
  };

  const handleEdit = async (values: PaymentFormData, proof: ImageChange) => {
    if (!editTarget) return;
    try {
      const found = await imageService.save('payment-proofs', teamId, proof, editTarget.proofPath, (proofPath) =>
        contributionService.updateTransaction(editTarget.id, values, proofPath)
      );
      await finishChange(found, 'Đã cập nhật giao dịch');
      setEditTarget(null);
    } catch (err) {
      console.error('Failed to update transaction:', err);
      addToast(err instanceof ImageError ? err.message : 'Không thể cập nhật giao dịch', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const found = await contributionService.deleteTransaction(deleteTarget.id);
      await finishChange(found, 'Đã xóa giao dịch');
    } catch (err) {
      console.error('Failed to delete transaction:', err);
      addToast('Không thể xóa giao dịch', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  const renderProofButton = (t: ContributionTransaction) =>
    t.proofPath && (
      <button
        type="button"
        onClick={() => setProofTarget(t)}
        title="Xem ảnh chứng minh"
        aria-label={`Xem ảnh chứng minh của ${nameOf(t)}`}
        className="w-9 h-9 rounded-lg text-emerald-400 hover:bg-emerald-500/10 transition-all flex items-center justify-center"
      >
        <ImageIcon className="w-4 h-4" />
      </button>
    );

  const renderActions = (t: ContributionTransaction) => (
    <>
      <button
        type="button"
        onClick={() => setEditTarget(t)}
        title="Sửa giao dịch"
        aria-label={`Sửa giao dịch của ${nameOf(t)}`}
        className="w-9 h-9 rounded-lg text-white/40 hover:text-blue-400 hover:bg-blue-500/10 transition-all flex items-center justify-center"
      >
        <Pencil className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => setDeleteTarget(t)}
        title="Xóa giao dịch"
        aria-label={`Xóa giao dịch của ${nameOf(t)}`}
        className="w-9 h-9 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-all flex items-center justify-center"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  );

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title={player ? `Lịch sử giao dịch - ${player.players?.name ?? 'Unknown'}` : 'Lịch sử giao dịch'}
        size={isAdmin ? 'xl' : 'lg'}
      >
        {status === 'loading' ? (
          <p className="text-center py-8">Đang tải...</p>
        ) : status === 'failed' ? (
          <p className="text-center py-8 text-red-400">Không thể tải lịch sử giao dịch.</p>
        ) : transactions.length === 0 ? (
          <p className="text-center py-8 text-white/50">Chưa có giao dịch nào.</p>
        ) : (
          <>
            <div className="md:hidden divide-y divide-white/10 -my-3">
              {transactions.map((t) => (
                <div key={t.id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-white truncate">{nameOf(t)}</span>
                    <span className="font-medium text-emerald-400 shrink-0">{formatMoney(t.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 mt-1">
                    <p className="text-xs text-white/50">
                      {formatDate(t.paidAt)} · {methodLabels[t.method]}
                    </p>
                    <div className="flex gap-1 -my-1 -mr-2.5 shrink-0">
                      {renderProofButton(t)}
                      {isAdmin && renderActions(t)}
                    </div>
                  </div>
                  {t.note && <p className="mt-1 text-sm text-white/70 break-words">{t.note}</p>}
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full text-sm bg-gray-800 border border-white/10 rounded-lg">
                <thead className="bg-gray-900">
                  <tr className="whitespace-nowrap">
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Ngày</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Số tiền</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Hình thức</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Ghi chú</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Cầu thủ</th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-white/50">Ảnh</th>
                    {isAdmin && (
                      <th className="px-4 py-3 text-right text-sm font-medium text-white/50">Thao tác</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-gray-700/50">
                      <td className="px-4 py-3 text-white whitespace-nowrap">{formatDate(t.paidAt)}</td>
                      <td className="px-4 py-3 text-white whitespace-nowrap">{formatMoney(t.amount)}</td>
                      <td className="px-4 py-3 text-white whitespace-nowrap">{methodLabels[t.method]}</td>
                      <td className="px-4 py-3 text-white">{t.note ?? ''}</td>
                      <td className="px-4 py-3 text-white">{nameOf(t)}</td>
                      <td className="px-2 py-1">{renderProofButton(t)}</td>
                      {isAdmin && (
                        <td className="px-4 py-1">
                          <div className="flex justify-end gap-1">{renderActions(t)}</div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>

      {editTarget && (
        <PaymentFormModal
          title={`Sửa giao dịch - ${nameOf(editTarget)}`}
          submitLabel="Cập nhật"
          initialValues={{
            amount: editTarget.amount,
            method: editTarget.method,
            paidAt: dayjs(editTarget.paidAt).format('YYYY-MM-DD'),
            note: editTarget.note ?? '',
          }}
          proofPath={editTarget.proofPath}
          onSubmit={handleEdit}
          onClose={() => setEditTarget(null)}
        />
      )}

      {proofTarget?.proofPath && (
        <ProofViewer
          path={proofTarget.proofPath}
          title={`${nameOf(proofTarget)} - ${formatMoney(proofTarget.amount)}, ${formatDate(proofTarget.paidAt)}`}
          onClose={() => setProofTarget(null)}
        />
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Xóa giao dịch"
        message={
          deleteTarget
            ? `Xóa giao dịch ${formatMoney(deleteTarget.amount)} của "${nameOf(deleteTarget)}" ngày ${formatDate(deleteTarget.paidAt)}? Hành động này không thể hoàn tác.`
            : ''
        }
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};
