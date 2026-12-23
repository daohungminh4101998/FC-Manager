import React from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

interface ChangePasswordFormData {
  newPassword: string;
  confirmPassword: string;
}

export const ChangePasswordPage: React.FC = () => {
  const { user, isSuperAdmin, changePassword, logout } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const isForced = !!user?.mustChangePassword;

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordFormData>();

  const newPassword = watch('newPassword');

  const onSubmit = async (data: ChangePasswordFormData) => {
    try {
      await changePassword(data.newPassword);
      addToast('Đổi mật khẩu thành công!', 'success');
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from ?? (isSuperAdmin ? '/teams' : '/'), { replace: true });
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Đổi mật khẩu thất bại!', 'error');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950 p-4">
      <div className="w-full max-w-md bg-gray-900 border border-white/10 rounded-2xl shadow-2xl p-6 sm:p-8">
        <div className="flex flex-col items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <KeyRound className="w-6 h-6 text-white" />
          </div>
          <div className="text-center">
            <h1 className="text-lg font-bold text-white">Đổi mật khẩu</h1>
            <p className="text-xs text-white/40">
              {isForced
                ? 'Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu của riêng bạn để tiếp tục'
                : `Tài khoản ${user?.username ?? ''}`}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <Input
            label="Mật khẩu mới"
            type="password"
            autoComplete="new-password"
            {...register('newPassword', {
              required: 'Vui lòng nhập mật khẩu mới',
              minLength: { value: 6, message: 'Tối thiểu 6 ký tự' },
            })}
            error={errors.newPassword?.message}
            required
          />
          <Input
            label="Xác nhận mật khẩu"
            type="password"
            autoComplete="new-password"
            {...register('confirmPassword', {
              required: 'Vui lòng nhập lại mật khẩu',
              validate: (value) => value === newPassword || 'Mật khẩu xác nhận không khớp',
            })}
            error={errors.confirmPassword?.message}
            required
          />
          <Button
            type="submit"
            className="w-full"
            leftIcon={<KeyRound className="w-4 h-4" />}
            isLoading={isSubmitting}
          >
            Lưu mật khẩu
          </Button>
        </form>

        <p className="text-center text-sm mt-6">
          <button
            type="button"
            onClick={isForced ? logout : () => navigate(-1)}
            className="text-white/40 hover:text-white"
          >
            {isForced ? 'Đăng xuất' : 'Quay lại'}
          </button>
        </p>
      </div>
    </div>
  );
};
