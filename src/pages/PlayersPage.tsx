import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Pencil, Ban, RotateCcw, Phone, KeyRound } from 'lucide-react';
import { accountService } from '../services/accountService';
import { playerService } from '../services/playerService';
import type { Player, PlayerAccount, PlayerFormData, Position } from '../types';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { SearchInput } from '../components/ui/SearchInput';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { PlayerFormModal } from '../components/players/PlayerFormModal';
import { ResetPasswordDialog } from '../components/players/ResetPasswordDialog';
import { InviteCodeCard } from '../components/teams/InviteCodeCard';
import { useToast } from '../contexts/ToastContext';
import { useAuth } from '../contexts/AuthContext';
import { useTeamId } from '../contexts/TeamContext';

const positionBadge: Record<Position, 'amber' | 'blue' | 'emerald' | 'red'> = {
  GK: 'amber',
  DEF: 'blue',
  MID: 'emerald',
  FWD: 'red',
};

export const PlayersPage: React.FC = () => {
  const { addToast } = useToast();
  const { isAdmin } = useAuth();
  const teamId = useTeamId();
  const [players, setPlayers] = useState<Player[]>([]);
  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState<'active' | 'inactive'>('active');
  // Only admins get the tabs. Derived, so losing the role can't leave the page on "inactive".
  const statusFilter = isAdmin ? statusTab : 'active';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Player | null>(null);
  const [deleteMode, setDeleteMode] = useState<'deactivate' | 'hard-delete'>('deactivate');
  const [checkingDeletability, setCheckingDeletability] = useState(false);
  const [canHardDelete, setCanHardDelete] = useState(false);
  const [isReactivating, setIsReactivating] = useState(false);
  // By player id. Only admins load it, to offer resetting a player's password.
  const [accounts, setAccounts] = useState<Map<string, PlayerAccount>>(new Map());
  const [resetTarget, setResetTarget] = useState<{ player: Player; account: PlayerAccount } | null>(null);

  const load = useCallback(async () => {
    const data = await (isAdmin ? playerService.getAll(teamId) : playerService.getActive(teamId));
    setPlayers(data);
  }, [isAdmin, teamId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    accountService
      .getPlayerAccounts(teamId)
      .then((list) => setAccounts(new Map(list.map((a) => [a.playerId, a]))))
      .catch((err) => console.error('Failed to load player accounts', err));
  }, [isAdmin, teamId]);

  const openResetPassword = (player: Player) => {
    const account = accounts.get(player.id);
    if (account) setResetTarget({ player, account });
  };

  const openCreate = () => {
    setEditingPlayer(null);
    setIsModalOpen(true);
  };

  const openEdit = (p: Player) => {
    setEditingPlayer(p);
    setIsModalOpen(true);
  };

  const handleSave = async (data: PlayerFormData) => {
    if (editingPlayer) {
      await playerService.update(editingPlayer.id, data);
      addToast('Cập nhật cầu thủ thành công!', 'success');
    } else {
      await playerService.create(teamId, data);
      addToast('Thêm cầu thủ thành công!', 'success');
    }
    setIsModalOpen(false);
    load();
  };

  const openDeactivateDialog = async (p: Player) => {
    setDeleteTarget(p);
    setDeleteMode('deactivate');
    setCanHardDelete(false);
    setCheckingDeletability(true);
    try {
      const hasRecords = await playerService.hasRelatedRecords(p.id);
      setCanHardDelete(!hasRecords);
    } catch {
      setCanHardDelete(false);
    } finally {
      setCheckingDeletability(false);
    }
  };

  const closeDeleteDialog = () => {
    setDeleteTarget(null);
    setDeleteMode('deactivate');
  };

  const handleDeactivate = async () => {
    if (!deleteTarget) return;
    try {
      await playerService.setActive(deleteTarget.id, false);
      addToast(`Đã vô hiệu hóa cầu thủ ${deleteTarget.name}`, 'success');
      closeDeleteDialog();
      load();
    } catch {
      addToast('Có lỗi xảy ra!', 'error');
    }
  };

  const handleHardDelete = async () => {
    if (!deleteTarget) return;
    try {
      await playerService.delete(deleteTarget.id);
      addToast(`Đã xóa vĩnh viễn cầu thủ ${deleteTarget.name}`, 'success');
      closeDeleteDialog();
      load();
    } catch {
      addToast('Có lỗi xảy ra!', 'error');
    }
  };

  const handleReactivate = async (p: Player) => {
    setIsReactivating(true);
    try {
      await playerService.setActive(p.id, true);
      addToast(`Đã kích hoạt lại cầu thủ ${p.name}`, 'success');
      await load();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Có lỗi xảy ra!', 'error');
    } finally {
      setIsReactivating(false);
    }
  };

  const scoped = players.filter((p) => p.isActive === (statusFilter === 'active'));
  const filtered = scoped.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      String(p.jerseyNumber).includes(search) ||
      p.position.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="w-full sm:w-72">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo tên, số áo, vị trí..."
          />
        </div>
        {isAdmin && (
          <Button leftIcon={<Plus className="w-4 h-4" />} onClick={openCreate}>
            Thêm cầu thủ
          </Button>
        )}
      </div>

      {isAdmin && <InviteCodeCard teamId={teamId} />}

      {/* Status tabs — players only see active teammates */}
      {isAdmin && (
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-gray-900/60 border border-white/10">
          <button
            onClick={() => setStatusTab('active')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all ${
              statusFilter === 'active'
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20'
                : 'text-white/50 hover:text-white/80 border border-transparent'
            }`}
          >
            Đang hoạt động
          </button>
          <button
            onClick={() => setStatusTab('inactive')}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all ${
              statusFilter === 'inactive'
                ? 'bg-white/10 text-white border border-white/20'
                : 'text-white/50 hover:text-white/80 border border-transparent'
            }`}
          >
            Đã vô hiệu hóa
          </button>
        </div>
      )}

      {/* Player list — cards on mobile (avoids squeezing 6 columns / horizontal scroll),
          table on sm+ where there's enough width to show everything at a glance */}
      <div className="bg-gray-900/60 border border-white/10 rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-5 py-10 text-center text-white/30">
            Không tìm thấy cầu thủ nào
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden divide-y divide-white/5">
              {filtered.map((p) => (
                <div key={p.id} className="p-4 flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500/20 to-green-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                    <span className="text-sm font-bold text-emerald-400">
                      {p.name.charAt(0)}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-white truncate">{p.name}</span>
                      <Badge variant={positionBadge[p.position]} size="sm">{p.position}</Badge>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-white/50">
                      <span className="font-mono">#{p.jerseyNumber}</span>
                      {p.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {p.phone}
                        </span>
                      )}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex items-center gap-1 shrink-0">
                      {statusFilter === 'active' ? (
                        <>
                          {accounts.has(p.id) && (
                            <button
                              onClick={() => openResetPassword(p)}
                              title="Đặt lại mật khẩu"
                              className="w-10 h-10 rounded-lg text-white/40 hover:text-amber-400 hover:bg-amber-500/10 transition-all flex items-center justify-center"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => openEdit(p)}
                            className="w-10 h-10 rounded-lg text-white/40 hover:text-blue-400 hover:bg-blue-500/10 transition-all flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openDeactivateDialog(p)}
                            className="w-10 h-10 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-all flex items-center justify-center"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => handleReactivate(p)}
                          disabled={isReactivating}
                          className="w-10 h-10 rounded-lg text-white/40 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      #
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Cầu thủ
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Số áo
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Vị trí
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      SĐT
                    </th>
                    {isAdmin && (
                      <th className="px-5 py-3.5 text-right text-xs font-medium text-white/40 uppercase tracking-wider">
                        Thao tác
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filtered.map((p, index) => (
                    <tr key={p.id} className="hover:bg-white/3 transition-colors group">
                      <td className="px-5 py-4 text-white/30">{index + 1}</td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500/20 to-green-500/10 border border-emerald-500/20 flex items-center justify-center">
                            <span className="text-xs font-bold text-emerald-400">
                              {p.name.charAt(0)}
                            </span>
                          </div>
                          <span className="font-medium text-white">{p.name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <span className="font-mono text-white/80">#{p.jerseyNumber}</span>
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant={positionBadge[p.position]}>{p.position}</Badge>
                      </td>
                      <td className="px-5 py-4">
                        {p.phone ? (
                          <span className="flex items-center gap-1.5 text-white/60">
                            <Phone className="w-3 h-3" />
                            {p.phone}
                          </span>
                        ) : (
                          <span className="text-white/20">—</span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-4 text-right">
                          <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            {statusFilter === 'active' ? (
                              <>
                                {accounts.has(p.id) && (
                                  <button
                                    onClick={() => openResetPassword(p)}
                                    title="Đặt lại mật khẩu"
                                    className="p-1.5 rounded-lg text-white/40 hover:text-amber-400 hover:bg-amber-500/10 transition-all"
                                  >
                                    <KeyRound className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  onClick={() => openEdit(p)}
                                  className="p-1.5 rounded-lg text-white/40 hover:text-blue-400 hover:bg-blue-500/10 transition-all"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => openDeactivateDialog(p)}
                                  className="p-1.5 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-all"
                                >
                                  <Ban className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => handleReactivate(p)}
                                disabled={isReactivating}
                                className="p-1.5 rounded-lg text-white/40 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="px-5 py-3 border-t border-white/5 text-xs text-white/30">
          {filtered.length} / {scoped.length} cầu thủ {statusFilter === 'active' ? 'đang hoạt động' : 'đã vô hiệu hóa'}
        </div>
      </div>

      {isModalOpen && (
        <PlayerFormModal
          title={editingPlayer ? 'Sửa thông tin cầu thủ' : 'Thêm cầu thủ mới'}
          submitLabel={editingPlayer ? 'Cập nhật' : 'Thêm mới'}
          player={editingPlayer ?? undefined}
          onSave={handleSave}
          onClose={() => setIsModalOpen(false)}
        />
      )}

      {/* Confirm Deactivate / Hard delete */}
      {deleteMode === 'deactivate' ? (
        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="Vô hiệu hóa cầu thủ"
          message={`Cầu thủ "${deleteTarget?.name}" sẽ không đăng nhập được nữa và không xuất hiện trong danh sách chọn cho trận mới, đóng quỹ mới, nhưng lịch sử điểm danh/thành tích cũ vẫn được giữ nguyên.`}
          confirmLabel="Vô hiệu hóa"
          onConfirm={handleDeactivate}
          onCancel={closeDeleteDialog}
        >
          {checkingDeletability ? (
            <p className="text-xs text-white/30 -mt-3 mb-4">Đang kiểm tra dữ liệu liên quan...</p>
          ) : canHardDelete ? (
            <button
              type="button"
              onClick={() => setDeleteMode('hard-delete')}
              className="text-xs text-red-400 hover:text-red-300 underline -mt-3 mb-4"
            >
              Cầu thủ này chưa có dữ liệu gì — xóa vĩnh viễn thay vì vô hiệu hóa?
            </button>
          ) : null}
        </ConfirmDialog>
      ) : (
        <ConfirmDialog
          isOpen={!!deleteTarget}
          title="Xóa vĩnh viễn cầu thủ"
          message={`Cầu thủ "${deleteTarget?.name}" chưa có dữ liệu điểm danh/thành tích/đóng góp nào. Xóa vĩnh viễn sẽ xóa hẳn khỏi hệ thống và KHÔNG THỂ hoàn tác.`}
          confirmLabel="Xóa vĩnh viễn"
          onConfirm={handleHardDelete}
          onCancel={closeDeleteDialog}
        >
          <button
            type="button"
            onClick={() => setDeleteMode('deactivate')}
            className="text-xs text-white/40 hover:text-white/70 underline -mt-3 mb-4"
          >
            ← Quay lại vô hiệu hóa
          </button>
        </ConfirmDialog>
      )}

      {resetTarget && (
        <ResetPasswordDialog
          account={resetTarget.account}
          playerName={resetTarget.player.name}
          onClose={() => setResetTarget(null)}
        />
      )}
    </div>
  );
};
