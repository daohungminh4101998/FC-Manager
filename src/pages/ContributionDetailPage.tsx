import { Link, useParams, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Square, SquareCheck } from "lucide-react";
import { contributionService } from "../services/contributionService";
import { imageService } from "../services/imageService";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Modal } from "../components/ui/Modal";
import { Input, MoneyInput } from "../components/ui/FormControls";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PaymentFormModal } from "../components/contributions/PaymentFormModal";
import { TransactionHistoryModal } from "../components/contributions/TransactionHistoryModal";
import dayjs from "dayjs";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useTeamId } from "../contexts/TeamContext";
import { formatMoney, validateContribution } from "../utils/contribution";
import { ImageError } from "../utils/image";
import type { ContributionFormErrors } from "../utils/contribution";
import type { Contribution, ContributionPaymentStatus, ContributionPlayer, ImageChange, PaymentFormData } from "../types";

const statusBadge: Record<ContributionPaymentStatus, { label: string; variant: "emerald" | "amber" | "gray" | "red" }> = {
  paid: { label: "Đã đóng", variant: "emerald" },
  partial: { label: "Đóng một phần", variant: "amber" },
  exempt: { label: "Miễn giảm", variant: "gray" },
  unpaid: { label: "Chưa đóng", variant: "red" },
};

const getRemaining = (p: ContributionPlayer) => Math.max(p.amountDue - p.amountPaid, 0);

export const ContributionDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { isAdmin } = useAuth();
  const teamId = useTeamId();

  const [contribution, setContribution] = useState<Contribution | null>(null);
  const [players, setPlayers] = useState<ContributionPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [payingPlayer, setPayingPlayer] = useState<ContributionPlayer | null>(null);
  // Players whose "Đã thu" is being saved. A set, so ticking several in a row doesn't have to wait.
  const [settlingIds, setSettlingIds] = useState<ReadonlySet<string>>(new Set());
  const lastLoad = useRef(0);

  // Edit contribution state
  const [editingContribution, setEditingContribution] = useState<Contribution | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState<Partial<Contribution>>({
    name: '',
    default_amount: 0,
    due_date: '',
    description: '',
  });
  const [editIsSubmitting, setEditIsSubmitting] = useState(false);
  const [editErrors, setEditErrors] = useState<ContributionFormErrors>({});

  // Delete contribution state
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // Whose history is open: one player, or the whole contribution when player is null.
  const [history, setHistory] = useState<{ player: ContributionPlayer | null } | null>(null);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [id]);

  // Refreshes in place after a change, so the list keeps its scroll position.
  const loadData = async () => {
    // Several payments can be saving at once: only the newest load has all of them.
    const load = ++lastLoad.current;
    try {
      const [contribRes, playersRes] = await Promise.all([
        contributionService.getById(id ?? "", teamId),
        contributionService.getPlayers(id ?? ""),
      ]);
      if (load !== lastLoad.current) return;
      setContribution(contribRes ?? null);
      setPlayers(playersRes);
    } catch (err) {
      console.error("Failed to load contribution data", err);
      addToast("Failed to load contribution data", "error");
    } finally {
      if (load === lastLoad.current) setLoading(false);
    }
  };

  const handleSubmitPayment = async (values: PaymentFormData, proof: ImageChange) => {
    if (!payingPlayer) return;
    try {
      await imageService.save("payment-proofs", teamId, proof, null, (proofPath) =>
        contributionService.addTransaction(
          payingPlayer.id,
          values.amount,
          values.method,
          values.paidAt,
          values.note,
          proofPath,
        ),
      );
      await loadData();
      setPayingPlayer(null);
      addToast("Recorded payment successfully", "success");
    } catch (err) {
      console.error("Payment failed", err);
      addToast(err instanceof ImageError ? err.message : "Failed to record payment", "error");
    }
  };

  const handleSettle = async (p: ContributionPlayer) => {
    const name = p.players?.name ?? "Cầu thủ";
    setSettlingIds((prev) => new Set(prev).add(p.id));
    try {
      const amount = await contributionService.payRemaining(p.id, "bank_transfer", dayjs().format("YYYY-MM-DD"));
      if (amount > 0) addToast(`Đã thu ${formatMoney(amount)} của ${name}`, "success");
      else addToast(`${name} đã đóng đủ từ trước`, "info");
    } catch (err) {
      console.error("Failed to settle payment", err);
      addToast(`Không ghi nhận được khoản thu của ${name}`, "error");
    }
    await loadData();
    setSettlingIds((prev) => {
      const next = new Set(prev);
      next.delete(p.id);
      return next;
    });
  };

  // Edit contribution functions
  const openEditContribution = () => {
    if (!contribution) return;
    setEditingContribution(contribution);
    setEditFormData({
      name: contribution.name,
      default_amount: contribution.default_amount,
      due_date: contribution.due_date,
      description: contribution.description ?? '',
    });
    setEditErrors({});
    setIsEditModalOpen(true);
  };

  const handleEditSubmit = async () => {
    const formErrors = validateContribution(editFormData);
    setEditErrors(formErrors);
    if (Object.keys(formErrors).length > 0) return;
    setEditIsSubmitting(true);
    try {
      await contributionService.update(contribution!.id, {
        name: (editFormData.name as string).trim(),
        default_amount: Number(editFormData.default_amount),
        due_date: editFormData.due_date as string,
        description: editFormData.description ?? undefined,
      });
      addToast('Cập nhật đợt thu thành công', 'success');
      await loadData();
      setIsEditModalOpen(false);
    } catch (err) {
      console.error('Failed to update contribution:', err);
      addToast('Có lỗi xảy ra khi cập nhật', 'error');
    } finally {
      setEditIsSubmitting(false);
    }
  };

  // Delete contribution functions
  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await contributionService.delete(deleteTarget);
      addToast('Đã xóa đợt thu', 'success');
      navigate(-1); // Go back to contributions list
    } catch (err) {
      console.error('Failed to delete contribution:', err);
      // The service explains the usual reason: payments were already recorded.
      addToast(err instanceof Error ? err.message : 'Không thể xóa đợt thu', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  if (loading) {
    return <p className="text-center py-8 text-white/50">Đang tải...</p>;
  }

  if (!contribution) {
    return (
      <div className="space-y-4">
        <p className="text-red-400">Không tìm thấy đợt thu.</p>
        <Button onClick={() => navigate(-1)} variant="secondary">
          Quay lại
        </Button>
      </div>
    );
  }

  const totalDue = contribution.default_amount * players.length;
  const totalPaid = players.reduce((sum, p) => sum + (p.amountPaid ?? 0), 0);

  const renderActions = (p: ContributionPlayer) => {
    const isSettled = getRemaining(p) === 0;
    const Checkbox = isSettled ? SquareCheck : Square;
    return (
      <>
        {isAdmin && (
          <>
            <Button
              variant={isSettled ? "primary" : "secondary"}
              size="sm"
              className="flex-1 xl:flex-none whitespace-nowrap"
              title="Đóng đủ số còn thiếu bằng chuyển khoản, ngày hôm nay"
              leftIcon={<Checkbox className="w-4 h-4 shrink-0" />}
              isLoading={settlingIds.has(p.id)}
              disabled={isSettled || p.status === "exempt"}
              onClick={() => handleSettle(p)}
            >
              Đã thu
            </Button>
            <Button
              size="sm"
              className="flex-1 xl:flex-none whitespace-nowrap"
              disabled={settlingIds.has(p.id)}
              onClick={() => setPayingPlayer(p)}
            >
              Thu tiền
            </Button>
          </>
        )}
        <Button
          variant="secondary"
          size="sm"
          className="flex-1 xl:flex-none whitespace-nowrap"
          onClick={() => setHistory({ player: p })}
        >
          Lịch sử
        </Button>
      </>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/contributions"
            title="Quay lại danh sách đợt thu"
            aria-label="Quay lại danh sách đợt thu"
            className="w-10 h-10 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-all"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-white break-words min-w-0">{contribution.name}</h1>
        </div>
        <div className="flex gap-2 shrink-0">
          {isAdmin && (
            <>
              <Button variant="secondary" className="flex-1 sm:flex-none whitespace-nowrap" onClick={openEditContribution}>
                Chỉnh sửa
              </Button>
              <Button variant="danger" className="flex-1 sm:flex-none whitespace-nowrap" onClick={() => setDeleteTarget(contribution.id)}>
                Xóa
              </Button>
            </>
          )}
          <Button variant="secondary" className="flex-1 sm:flex-none whitespace-nowrap" onClick={() => setHistory({ player: null })}>
            Lịch sử
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
        <div className="col-span-2 md:col-span-1 bg-gray-900/60 border border-white/10 rounded-2xl p-3 sm:p-4">
          <h2 className="text-xs sm:text-sm font-medium text-white/40">Tổng cần thu ({players.length} người)</h2>
          <p className="mt-1 sm:mt-2 text-lg sm:text-xl xl:text-2xl font-bold text-white">
            <span className="text-sm font-medium text-white/40">Tổng:</span> {formatMoney(totalDue)}
          </p>
          <p className="mt-1 text-sm text-white">
            <span className="text-white/40">Mỗi người:</span> {formatMoney(contribution.default_amount)}
          </p>
        </div>
        <div className="bg-gray-900/60 border border-white/10 rounded-2xl p-3 sm:p-4">
          <h2 className="text-xs sm:text-sm font-medium text-white/40">Tổng đã thu</h2>
          <p className="mt-1 sm:mt-2 text-lg sm:text-xl xl:text-2xl font-bold text-emerald-400">
            {formatMoney(totalPaid)}
          </p>
        </div>
        <div className="bg-gray-900/60 border border-white/10 rounded-2xl p-3 sm:p-4">
          <h2 className="text-xs sm:text-sm font-medium text-white/40">Tổng còn thiếu</h2>
          <p className="mt-1 sm:mt-2 text-lg sm:text-xl xl:text-2xl font-bold text-red-400">
            {formatMoney(totalDue - totalPaid)}
          </p>
        </div>
      </div>

      {/* Player list — cards below xl, where six columns and three buttons don't fit beside the sidebar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 xl:hidden">
        {players.map((p) => (
          <div key={p.id} className="bg-gray-900/60 border border-white/10 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-white truncate">{p.players?.name ?? "Unknown"}</span>
              <span className="shrink-0">
                <Badge variant={statusBadge[p.status].variant}>{statusBadge[p.status].label}</Badge>
              </span>
            </div>
            <dl className="grid grid-cols-3 gap-2 mt-3 text-[13px] xs:text-sm">
              <div>
                <dt className="text-xs text-white/40">Phải đóng</dt>
                <dd className="mt-0.5 text-white">{formatMoney(p.amountDue)}</dd>
              </div>
              <div>
                <dt className="text-xs text-white/40">Đã đóng</dt>
                <dd className="mt-0.5 text-white">{formatMoney(p.amountPaid)}</dd>
              </div>
              <div>
                <dt className="text-xs text-white/40">Còn thiếu</dt>
                <dd className="mt-0.5 text-white">{formatMoney(getRemaining(p))}</dd>
              </div>
            </dl>
            <div className="flex gap-1.5 xs:gap-2 mt-3">{renderActions(p)}</div>
          </div>
        ))}
      </div>

      <div className="hidden xl:block bg-gray-900/60 border border-white/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/5 whitespace-nowrap">
                <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                  Cầu thủ
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                  Phải đóng
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                  Đã đóng
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                  Còn thiếu
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                  Trạng thái
                </th>
                <th className="px-5 py-3.5 text-right text-xs font-medium text-white/40 uppercase tracking-wider">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {players.map((p) => (
                <tr key={p.id} className="hover:bg-white/3 transition-colors">
                  <td className="px-5 py-3.5 font-medium text-white">
                    {p.players?.name ?? "Unknown"}
                  </td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">
                    {formatMoney(p.amountDue)}
                  </td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">
                    {formatMoney(p.amountPaid)}
                  </td>
                  <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">
                    {formatMoney(getRemaining(p))}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <Badge variant={statusBadge[p.status].variant}>{statusBadge[p.status].label}</Badge>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex justify-end gap-2">{renderActions(p)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {payingPlayer && (
        <PaymentFormModal
          title="Thu tiền"
          submitLabel="Xác nhận"
          initialValues={{
            amount: getRemaining(payingPlayer),
            method: "cash",
            paidAt: dayjs().format("YYYY-MM-DD"),
            note: "",
          }}
          onSubmit={handleSubmitPayment}
          onClose={() => setPayingPlayer(null)}
        />
      )}

      {/* Edit Contribution Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Chỉnh sửa đợt thu"
      >
        <div className="space-y-4">
          <Input
            label="Tên đợt thu"
            value={editFormData.name ?? ''}
            onChange={(e) => {
              setEditErrors({ ...editErrors, name: undefined });
              setEditFormData({ ...editFormData, name: e.target.value });
            }}
            error={editErrors.name}
            required
          />
          <MoneyInput
            label="Số tiền mặc định (vnđ)"
            value={editFormData.default_amount ?? 0}
            onValueChange={(default_amount) => {
              setEditErrors({ ...editErrors, default_amount: undefined });
              setEditFormData({ ...editFormData, default_amount });
            }}
            error={editErrors.default_amount}
            required
          />
          <Input
            label="Hạn đóng (dd/mm/yyyy)"
            type="date"
            value={editFormData.due_date ?? ''}
            onChange={(e) => {
              setEditErrors({ ...editErrors, due_date: undefined });
              setEditFormData({ ...editFormData, due_date: e.target.value });
            }}
            error={editErrors.due_date}
            required
          />
          <Input
            label="Mô tả (tùy chọn)"
            value={editFormData.description ?? ''}
            onChange={(e) => setEditFormData({ ...editFormData, description: e.target.value })}
          />
          <div className="flex gap-3 justify-end pt-2">
            <Button variant="secondary" type="button" onClick={() => setIsEditModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={editIsSubmitting} onClick={handleEditSubmit}>
              {editingContribution ? 'Cập nhật' : 'Tạo'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete Contribution */}
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Xóa đợt thu"
        message={`Bạn có chắc muốn xóa đợt thu "${contribution?.name}"? Hành động này không thể hoàn tác.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {history && (
        <TransactionHistoryModal
          contributionId={contribution.id}
          players={players}
          player={history.player}
          onClose={() => setHistory(null)}
          onChanged={loadData}
        />
      )}
    </div>
  );
};
