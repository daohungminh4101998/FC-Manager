import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, User, KeyRound, LogOut, Menu, Pencil } from 'lucide-react';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';
import { useAuth } from '../../contexts/AuthContext';
import { useTeam } from '../../contexts/TeamContext';
import { Badge } from '../ui/Badge';
import { PlayerAvatar } from '../players/PlayerAvatar';

dayjs.locale('vi');

const pageTitles: Record<string, { title: string; desc: string }> = {
  '/': { title: 'Dashboard', desc: 'Tổng quan hệ thống' },
  '/players': { title: 'Quản lý cầu thủ', desc: 'Danh sách và thông tin cầu thủ' },
  '/matches': { title: 'Quản lý trận đấu', desc: 'Lịch thi đấu và kết quả' },
  '/attendance': { title: 'Điểm danh', desc: 'Quản lý điểm danh theo trận' },
  '/statistics': { title: 'Thống kê', desc: 'Thống kê hiệu suất cầu thủ' },
  '/contributions': { title: 'Đóng quỹ', desc: 'Các đợt thu của đội' },
  '/teams': { title: 'Quản lý đội', desc: 'Các đội bóng và tài khoản quản trị' },
  '/performance': { title: 'Cập nhật sau trận', desc: 'Nhập bàn thắng và kiến tạo' },
};

const roleLabels: Record<string, string> = {
  SuperAdmin: 'Quản trị hệ thống',
  Admin: 'Quản trị viên',
  User: 'Người xem',
  Player: 'Cầu thủ',
};

const avatarClass =
  'w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center text-white text-sm font-bold shadow-lg shadow-emerald-500/20 shrink-0';

interface HeaderProps {
  onMenuClick: () => void;
  onProfileClick: () => void;
  /** The logged-in player's avatar, if they have one. */
  avatarUrl: string | null;
}

export const Header: React.FC<HeaderProps> = ({ onMenuClick, onProfileClick, avatarUrl }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isSuperAdmin, logout } = useAuth();
  const { team, teams, selectTeam } = useTeam();
  const matchedKey = Object.keys(pageTitles).find((key) => {
    if (key === '/') return location.pathname === '/';
    return location.pathname.startsWith(key);
  });
  const pageInfo = pageTitles[matchedKey || '/'] || pageTitles['/'];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleTeamChange = (teamId: string) => {
    selectTeam(teamId);
    // The current URL may point at a match or contribution of the previous team.
    navigate('/');
  };

  return (
    <header className="h-16 flex items-center justify-between gap-2 px-3 sm:px-6 border-b border-white/5 bg-gray-900/50 backdrop-blur-sm shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={onMenuClick}
          className="lg:hidden w-10 h-10 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-all"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-white truncate">{pageInfo.title}</h1>
          <p className="text-xs text-white/40 truncate hidden xs:block">{pageInfo.desc}</p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        {isSuperAdmin && teams.length > 0 && (
          <select
            aria-label="Chọn đội"
            value={team?.id ?? ''}
            onChange={(e) => handleTeamChange(e.target.value)}
            className="w-28 sm:w-44 px-2.5 py-2 rounded-xl text-sm text-white bg-gray-800 border border-white/10 truncate focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          >
            <option value="" disabled>
              Chọn đội
            </option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.isActive ? t.name : `${t.name} (đã xóa mềm)`}
              </option>
            ))}
          </select>
        )}
        {!isSuperAdmin && team && (
          <span className="hidden sm:block">
            <Badge variant="emerald">{team.name}</Badge>
          </span>
        )}
        <div className="text-right hidden sm:block">
          <p className="text-xs text-white/60 capitalize">
            {dayjs().format('dddd, DD/MM/YYYY')}
          </p>
        </div>
        <div className="relative hidden xs:block">
          <button className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-all">
            <Bell className="w-4 h-4" />
          </button>
        </div>
        {user && (
          <div className="text-right hidden sm:block">
            <p className="text-xs font-medium text-white">{user.username}</p>
            <p className="text-[10px] text-white/40">{roleLabels[user.role]}</p>
          </div>
        )}
        {/* Only players have a profile to edit. */}
        {user?.playerId ? (
          <button
            onClick={onProfileClick}
            title="Hồ sơ của tôi"
            className={`${avatarClass} group relative hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-all`}
          >
            <PlayerAvatar
              bare
              name={user.username}
              src={avatarUrl}
              className="w-full h-full rounded-xl group-hover:hidden group-focus-visible:hidden"
            />
            <Pencil className="w-4 h-4 hidden group-hover:block group-focus-visible:block" />
            {/* Touch screens can't hover, so they always show a small pencil. */}
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-md bg-gray-900 border border-white/20 hidden [@media(hover:none)]:flex items-center justify-center">
              <Pencil className="w-2.5 h-2.5 text-emerald-400" />
            </span>
          </button>
        ) : (
          <div className={avatarClass}>{user ? user.username.charAt(0).toUpperCase() : '?'}</div>
        )}
        {user && (
          <Link
            to="/change-password"
            title="Đổi mật khẩu"
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all shrink-0"
          >
            <KeyRound className="w-4 h-4" />
          </Link>
        )}
        {user ? (
          <button
            onClick={handleLogout}
            title="Đăng xuất"
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-red-400 hover:bg-red-500/10 transition-all shrink-0"
          >
            <LogOut className="w-4 h-4" />

          </button>
        ) : (
          <Link
            to="/login"
            title="Đăng nhập"
            className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all shrink-0"
          >
            <User className="w-4 h-4" />
          </Link>
        )}
      </div>
    </header>
  );
};
