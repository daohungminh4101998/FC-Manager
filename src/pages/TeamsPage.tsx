import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Ban, LogIn, Pencil, Plus, RotateCcw, Trash2, UserCog, Users } from 'lucide-react';
import type { TeamSummary } from '../types';
import { teamService } from '../services/teamService';
import { useTeam } from '../contexts/TeamContext';
import { useToast } from '../contexts/ToastContext';
import { TeamAdminsModal } from '../components/teams/TeamAdminsModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Input } from '../components/ui/FormControls';
import { Modal } from '../components/ui/Modal';

type RemoveMode = 'soft' | 'permanent';

export const TeamsPage: React.FC = () => {
  const { addToast } = useToast();
  const { teams, isLoading, selectTeam, reloadTeams } = useTeam();
  const navigate = useNavigate();

  // 'new' = create form, a team = rename form, null = closed
  const [formTarget, setFormTarget] = useState<TeamSummary | 'new' | null>(null);
  const [adminsTarget, setAdminsTarget] = useState<TeamSummary | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ team: TeamSummary; mode: RemoveMode } | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<{ name: string }>();

  const openForm = (target: TeamSummary | 'new') => {
    reset({ name: target === 'new' ? '' : target.name });
    setFormTarget(target);
  };

  const run = async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    try {
      await action();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Có lỗi xảy ra!', 'error');
      return false;
    }
    addToast(successMessage, 'success');
    await reloadTeams();
    return true;
  };

  const onSubmitForm = async ({ name }: { name: string }) => {
    if (!formTarget) return;
    const ok =
      formTarget === 'new'
        ? await run(() => teamService.create(name), `Đã tạo đội ${name.trim()}`)
        : await run(() => teamService.rename(formTarget.id, name), 'Đã đổi tên đội');
    if (ok) setFormTarget(null);
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    const { team, mode } = removeTarget;
    setRemoveTarget(null);
    if (mode === 'soft') {
      await run(() => teamService.setActive(team.id, false), `Đã xóa mềm đội ${team.name}`);
    } else {
      await run(() => teamService.deletePermanently(team.id), `Đã xóa vĩnh viễn đội ${team.name}`);
    }
  };

  const handleRestore = async (team: TeamSummary) => {
    setRestoringId(team.id);
    await run(() => teamService.setActive(team.id, true), `Đã khôi phục đội ${team.name}`);
    setRestoringId(null);
  };

  const openTeam = (team: TeamSummary) => {
    selectTeam(team.id);
    navigate('/');
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-white/50">{teams.length} đội trong hệ thống</p>
        <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => openForm('new')}>
          Tạo đội
        </Button>
      </div>

      {isLoading ? (
        <p className="py-10 text-center text-white/40">Đang tải...</p>
      ) : teams.length === 0 ? (
        <p className="py-10 text-center text-white/40">Chưa có đội nào</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {teams.map((team) => (
            <section
              key={team.id}
              aria-label={team.name}
              className="flex flex-col gap-4 p-4 sm:p-5 rounded-2xl bg-gray-900/60 border border-white/10"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-white truncate">{team.name}</h2>
                  <p className="text-xs text-white/40 mt-1">
                    Mã mời: <span className="font-mono text-white/70">{team.inviteCode}</span>
                  </p>
                </div>
                {team.isActive ? (
                  <Badge variant="emerald">Đang hoạt động</Badge>
                ) : (
                  <Badge variant="red">Đã xóa mềm</Badge>
                )}
              </div>

              <div className="flex gap-5 text-sm text-white/60">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> {team.playerCount} cầu thủ
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <UserCog className="w-4 h-4" /> {team.adminCount} quản trị viên
                </span>
              </div>

              <div className="flex flex-wrap gap-2 mt-auto">
                <Button size="sm" leftIcon={<LogIn className="w-4 h-4" />} onClick={() => openTeam(team)}>
                  Vào đội
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<UserCog className="w-4 h-4" />}
                  onClick={() => setAdminsTarget(team)}
                >
                  Quản trị viên
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Pencil className="w-4 h-4" />}
                  onClick={() => openForm(team)}
                >
                  Đổi tên
                </Button>
                {team.isActive ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Ban className="w-4 h-4" />}
                    onClick={() => setRemoveTarget({ team, mode: 'soft' })}
                  >
                    Xóa mềm
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<RotateCcw className="w-4 h-4" />}
                    isLoading={restoringId === team.id}
                    onClick={() => handleRestore(team)}
                  >
                    Khôi phục
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  leftIcon={<Trash2 className="w-4 h-4" />}
                  onClick={() => setRemoveTarget({ team, mode: 'permanent' })}
                >
                  Xóa vĩnh viễn
                </Button>
              </div>
            </section>
          ))}
        </div>
      )}

      <Modal
        isOpen={!!formTarget}
        onClose={() => setFormTarget(null)}
        title={formTarget === 'new' ? 'Tạo đội' : 'Đổi tên đội'}
        size="sm"
      >
        <form onSubmit={handleSubmit(onSubmitForm)} className="space-y-4">
          <Input
            label="Tên đội"
            {...register('name', { validate: (v) => !!v.trim() || 'Vui lòng nhập tên đội' })}
            error={errors.name?.message}
            required
          />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={() => setFormTarget(null)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Lưu
            </Button>
          </div>
        </form>
      </Modal>

      {adminsTarget && (
        <TeamAdminsModal
          team={adminsTarget}
          onClose={() => setAdminsTarget(null)}
          onChanged={reloadTeams}
        />
      )}

      <ConfirmDialog
        isOpen={!!removeTarget}
        title={removeTarget?.mode === 'permanent' ? 'Xóa vĩnh viễn đội?' : 'Xóa mềm đội?'}
        message={
          removeTarget?.mode === 'permanent'
            ? `Toàn bộ dữ liệu của "${removeTarget.team.name}" (${removeTarget.team.playerCount} cầu thủ, trận đấu, thống kê, đóng quỹ và tài khoản) sẽ bị xóa và không khôi phục được.`
            : `Quản trị viên và cầu thủ của "${removeTarget?.team.name}" sẽ không đăng nhập được nữa. Dữ liệu được giữ nguyên và có thể khôi phục.`
        }
        confirmLabel={removeTarget?.mode === 'permanent' ? 'Xóa vĩnh viễn' : 'Xóa mềm'}
        onConfirm={handleRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
};
