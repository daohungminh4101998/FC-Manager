import React, { useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import type { PlayerAccount } from '../../types';
import { accountService } from '../../services/accountService';
import { useToast } from '../../contexts/ToastContext';
import { randomCode } from '../../utils/randomCode';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

// No 0/o, 1/i/l — the password gets retyped from a chat message.
const PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const PASSWORD_LENGTH = 10;

interface ResetPasswordDialogProps {
  account: PlayerAccount;
  playerName: string;
  onClose: () => void;
}

/** Gives a player a temporary password, shown once so the admin can pass it on. */
export const ResetPasswordDialog: React.FC<ResetPasswordDialogProps> = ({ account, playerName, onClose }) => {
  const { addToast } = useToast();
  const [password, setPassword] = useState<string | null>(null);
  // A second click would replace the password this dialog is about to show.
  const isResetting = useRef(false);

  const handleReset = async () => {
    if (isResetting.current) return;
    isResetting.current = true;
    const temporary = randomCode(PASSWORD_ALPHABET, PASSWORD_LENGTH);
    try {
      await accountService.resetPassword(account.id, temporary);
      setPassword(temporary);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Có lỗi xảy ra!', 'error');
      onClose();
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password ?? '');
      addToast('Đã sao chép mật khẩu tạm', 'success');
    } catch {
      addToast('Không sao chép được, hãy chọn và sao chép thủ công', 'warning');
    }
  };

  if (password === null) {
    return (
      <ConfirmDialog
        isOpen
        title="Đặt lại mật khẩu?"
        message={`${playerName} (${account.username}) sẽ bị đăng xuất và cần mật khẩu tạm từ bạn để đăng nhập lại.`}
        confirmLabel="Đặt lại"
        onConfirm={handleReset}
        onCancel={onClose}
      />
    );
  }

  return (
    <Modal isOpen onClose={onClose} title="Mật khẩu tạm" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-white/60">
          Gửi riêng cho {playerName}. Mật khẩu chỉ hiện một lần và phải đổi ở lần đăng nhập tới.
        </p>
        <dl className="space-y-2 rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-white/40">Tên đăng nhập</dt>
            <dd className="text-white break-all">{account.username}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-white/40">Mật khẩu tạm</dt>
            <dd className="font-mono font-semibold tracking-wider text-emerald-400">{password}</dd>
          </div>
        </dl>
        <div className="flex gap-3 justify-end">
          <Button variant="secondary" leftIcon={<Copy className="w-4 h-4" />} onClick={handleCopy}>
            Sao chép
          </Button>
          <Button onClick={onClose}>Xong</Button>
        </div>
      </div>
    </Modal>
  );
};
