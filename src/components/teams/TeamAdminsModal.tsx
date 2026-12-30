import React, { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { KeyRound, Lock, LockOpen, Trash2, UserPlus } from 'lucide-react';
import type { AdminAccount, Team } from '../../types';
import { accountService } from '../../services/accountService';
import { useToast } from '../../contexts/ToastContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/FormControls';
import { Modal } from '../ui/Modal';

interface TeamAdminsModalProps {
  team: Team;
  onClose: () => void;
  /** Called after an admin is added or removed, so the team list can refresh its counts. */
  onChanged: () => void;
}

interface NewAdminForm {
  username: string;
  password: string;
}

const PASSWORD_RULES = {
  required: 'Vui lòng nhập mật khẩu',
  minLength: { value: 6, message: 'Tối thiểu 6 ký tự' },
};

export const TeamAdminsModal: React.FC<TeamAdminsModalProps> = ({ team, onClose, onChanged }) => {
  const { addToast } = useToast();
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminAccount | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const createForm = useForm<NewAdminForm>();
  const resetForm = useForm<{ newPassword: string }>();

  const load = useCallback(async () => {
    try {
      setAdmins(await accountService.getAdmins(team.id));
    } catch {
      setAdmins((prev) => prev ?? []);
      addToast('Không thể tải danh sách quản trị viên!', 'error');
    }
  }, [team.id, addToast]);

  useEffect(() => { load(); }, [load]);

  // Returns whether the action succeeded, so callers know when to close or reset a form.
  const run = async (action: () => Promise<unknown>, successMessage: string): Promise<boolean> => {
    try {
      await action();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Có lỗi xảy ra!', 'error');
      return false;
    }
    addToast(successMessage, 'success');
    await load();
    return true;
  };

  const handleCreate = async (data: NewAdminForm) => {
    const ok = await run(
      () => accountService.createAdmin(team.id, data.username, data.password),
      `Đã tạo quản trị viên ${data.username.trim()}`
    );
    if (ok) {
      createForm.reset({ username: '', password: '' });
      onChanged();
    }
  };

  const handleResetPassword = async ({ newPassword }: { newPassword: string }) => {
    if (!resetTarget) return;
    const ok = await run(
      () => accountService.resetPassword(resetTarget.id, newPassword),
      `Đã đặt lại mật khẩu cho ${resetTarget.username}`
    );
    if (ok) setResetTarget(null);
  };

  const handleToggleActive = async (admin: AdminAccount) => {
    setTogglingId(admin.id);
    await run(
      () => accountService.setActive(admin.id, !admin.isActive),
      admin.isActive ? `Đã khóa ${admin.username}` : `Đã mở khóa ${admin.username}`
    );
    setTogglingId(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    const ok = await run(() => accountService.delete(target.id), `Đã xóa tài khoản ${target.username}`);
    if (ok) onChanged();
  };

  return (
    <>
      <Modal isOpen onClose={onClose} title={`Quản trị viên — ${team.name}`} size="lg">
        <div className="space-y-6">
          {admins === null ? (
            <p className="py-4 text-center text-sm text-white/40">Đang tải...</p>
          ) : admins.length === 0 ? (
            <p className="py-4 text-center text-sm text-white/40">Đội này chưa có quản trị viên</p>
          ) : (
            <ul className="divide-y divide-white/5 border border-white/10 rounded-xl">
              {admins.map((admin) => (
                <li key={admin.id} className="p-3 sm:px-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="text-sm font-medium text-white truncate">{admin.username}</span>
                      {!admin.isActive && <Badge variant="red" size="sm">Đã khóa</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                        onClick={() => {
                          resetForm.reset({ newPassword: '' });
                          setResetTarget(resetTarget?.id === admin.id ? null : admin);
                        }}
                      >
                        Mật khẩu
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={
                          admin.isActive ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />
                        }
                        isLoading={togglingId === admin.id}
                        onClick={() => handleToggleActive(admin)}
                      >
                        {admin.isActive ? 'Khóa' : 'Mở khóa'}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                        onClick={() => setDeleteTarget(admin)}
                      >
                        Xóa
                      </Button>
                    </div>
                  </div>

                  {resetTarget?.id === admin.id && (
                    <form
                      onSubmit={resetForm.handleSubmit(handleResetPassword)}
                      className="flex flex-col sm:flex-row sm:items-start gap-2"
                    >
                      <div className="flex-1">
                        <Input
                          aria-label={`Mật khẩu mới cho ${admin.username}`}
                          placeholder="Mật khẩu mới"
                          autoComplete="off"
                          {...resetForm.register('newPassword', PASSWORD_RULES)}
                          error={resetForm.formState.errors.newPassword?.message}
                        />
                      </div>
                      <Button type="submit" isLoading={resetForm.formState.isSubmitting}>
                        Lưu mật khẩu
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={createForm.handleSubmit(handleCreate)} className="space-y-3">
            <h3 className="text-sm font-semibold text-white">Thêm quản trị viên</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <Input
                label="Tên đăng nhập"
                autoComplete="off"
                {...createForm.register('username', {
                  required: 'Vui lòng nhập tên đăng nhập',
                  validate: (v) => v.trim().length >= 3 || 'Tối thiểu 3 ký tự',
                })}
                error={createForm.formState.errors.username?.message}
              />
              {/* Visible on purpose: the super admin has to pass it on to the new admin. */}
              <Input
                label="Mật khẩu"
                autoComplete="off"
                {...createForm.register('password', PASSWORD_RULES)}
                error={createForm.formState.errors.password?.message}
              />
            </div>
            <Button
              type="submit"
              leftIcon={<UserPlus className="w-4 h-4" />}
              isLoading={createForm.formState.isSubmitting}
            >
              Tạo tài khoản
            </Button>
          </form>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Xóa tài khoản quản trị?"
        message={`Tài khoản "${deleteTarget?.username}" sẽ bị xóa vĩnh viễn. Dữ liệu của đội không bị ảnh hưởng.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};
