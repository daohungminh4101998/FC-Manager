import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, RefreshCw } from 'lucide-react';
import { teamService } from '../../services/teamService';
import { useToast } from '../../contexts/ToastContext';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';

/** Shows the team's invite code, which players need to register an account. */
export const InviteCodeCard: React.FC<{ teamId: string }> = ({ teamId }) => {
  const { addToast } = useToast();
  const [code, setCode] = useState<string | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  useEffect(() => {
    teamService
      .getById(teamId)
      .then((team) => setCode(team?.inviteCode ?? null))
      .catch(() => addToast('Không thể tải mã mời!', 'error'));
  }, [teamId, addToast]);

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      addToast('Đã sao chép mã mời', 'success');
    } catch {
      addToast('Không sao chép được, hãy chọn và sao chép mã thủ công', 'warning');
    }
  };

  const handleRegenerate = async () => {
    setIsConfirmOpen(false);
    try {
      const team = await teamService.regenerateInviteCode(teamId);
      setCode(team.inviteCode);
      addToast('Đã đổi mã mời', 'success');
    } catch {
      addToast('Không thể đổi mã mời!', 'error');
    }
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 rounded-2xl bg-gray-900/60 border border-white/10">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <KeyRound className="w-5 h-5 text-emerald-400 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm text-white">
            Mã mời: <span className="font-mono font-semibold tracking-wider">{code ?? '...'}</span>
          </p>
          <p className="text-xs text-white/40">Gửi mã này cho cầu thủ để họ tự đăng ký tài khoản</p>
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Copy className="w-4 h-4" />}
          onClick={handleCopy}
          disabled={!code}
        >
          Sao chép
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RefreshCw className="w-4 h-4" />}
          onClick={() => setIsConfirmOpen(true)}
          disabled={!code}
        >
          Đổi mã
        </Button>
      </div>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Đổi mã mời?"
        message="Mã hiện tại sẽ không dùng được nữa. Tài khoản đã đăng ký không bị ảnh hưởng."
        confirmLabel="Đổi mã"
        onConfirm={handleRegenerate}
        onCancel={() => setIsConfirmOpen(false)}
      />
    </div>
  );
};
