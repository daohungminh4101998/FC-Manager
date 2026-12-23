import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, UserPlus, Zap } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input, Select } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { authService } from '../services/authService';
import { teamService } from '../services/teamService';
import type { Player, Team } from '../types';

interface RegisterFormData {
  username: string;
  password: string;
  confirmPassword: string;
  playerId: string;
}

export const RegisterPage: React.FC = () => {
  const { register: registerAccount } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [availablePlayers, setAvailablePlayers] = useState<Player[]>([]);
  const [inviteCode, setInviteCode] = useState('');
  const [isCheckingCode, setIsCheckingCode] = useState(false);
  // Set once the invite code is accepted; until then no player names are shown.
  const [team, setTeam] = useState<Team | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    resetField,
    formState: { errors },
  } = useForm<RegisterFormData>();

  const password = watch('password');

  const handleCheckCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCheckingCode(true);
    try {
      const found = await teamService.getByInviteCode(inviteCode);
      if (!found) {
        addToast('Mã mời không hợp lệ', 'error');
        return;
      }
      setAvailablePlayers(await authService.getAvailablePlayersForRegistration(found.id));
      setTeam(found);
    } catch {
      addToast('Không thể kiểm tra mã mời. Vui lòng thử lại!', 'error');
    } finally {
      setIsCheckingCode(false);
    }
  };

  const handleChangeCode = () => {
    setTeam(null);
    setAvailablePlayers([]);
    resetField('playerId');
  };

  const onSubmit = async (data: RegisterFormData) => {
    setIsSubmitting(true);
    try {
      await registerAccount({
        role: 'Player',
        username: data.username,
        password: data.password,
        playerId: data.playerId,
        inviteCode,
      });
      addToast('Đăng ký thành công!', 'success');
      navigate('/');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Đăng ký thất bại!', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950 p-4">
      <div className="w-full max-w-md bg-gray-900 border border-white/10 rounded-2xl shadow-2xl p-6 sm:p-8">
        <div className="flex flex-col items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Zap className="w-6 h-6 text-white" />
          </div>
          <div className="text-center">
            <h1 className="text-lg font-bold text-white">⚽ FC Manager</h1>
            <p className="text-xs text-white/40">Tạo tài khoản mới</p>
          </div>
        </div>

        {!team ? (
          <form onSubmit={handleCheckCode} className="space-y-4">
            <Input
              label="Mã mời của đội"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              helperText="Hỏi quản trị viên của đội để lấy mã"
              autoComplete="off"
              required
            />
            <Button
              type="submit"
              className="w-full"
              leftIcon={<ArrowRight className="w-4 h-4" />}
              isLoading={isCheckingCode}
            >
              Tiếp tục
            </Button>
          </form>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-sm text-white truncate">
                Đội: <span className="font-semibold text-emerald-400">{team.name}</span>
              </p>
              <button
                type="button"
                onClick={handleChangeCode}
                className="text-xs text-white/50 hover:text-white shrink-0"
              >
                Đổi mã
              </button>
            </div>

            <Select
              label="Chọn cầu thủ"
              {...register('playerId', { required: 'Vui lòng chọn cầu thủ' })}
              error={errors.playerId?.message}
              required
              options={[
                { value: '', label: availablePlayers.length ? '-- Chọn cầu thủ --' : 'Không còn cầu thủ nào chưa có tài khoản' },
                ...availablePlayers.map((p) => ({ value: p.id, label: `#${p.jerseyNumber} ${p.name}` })),
              ]}
            />

            <Input
              label="Tên đăng nhập"
              {...register('username', {
                required: 'Vui lòng nhập tên đăng nhập',
                minLength: { value: 3, message: 'Tối thiểu 3 ký tự' },
              })}
              error={errors.username?.message}
              required
            />
            <Input
              label="Mật khẩu"
              type="password"
              {...register('password', {
                required: 'Vui lòng nhập mật khẩu',
                minLength: { value: 6, message: 'Tối thiểu 6 ký tự' },
              })}
              error={errors.password?.message}
              required
            />
            <Input
              label="Xác nhận mật khẩu"
              type="password"
              {...register('confirmPassword', {
                required: 'Vui lòng nhập lại mật khẩu',
                validate: (value) => value === password || 'Mật khẩu xác nhận không khớp',
              })}
              error={errors.confirmPassword?.message}
              required
            />

            <Button
              type="submit"
              className="w-full"
              leftIcon={<UserPlus className="w-4 h-4" />}
              isLoading={isSubmitting}
            >
              Đăng ký
            </Button>
          </form>
        )}

        <p className="text-center text-sm text-white/40 mt-6">
          Đã có tài khoản?{' '}
          <Link to="/login" className="text-emerald-400 hover:text-emerald-300 font-medium">
            Đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
};
