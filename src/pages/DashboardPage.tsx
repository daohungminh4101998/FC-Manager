import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Calendar, Goal, Handshake, ChevronRight, Trophy, Activity, Flame, CircleDollarSign, ClipboardList } from 'lucide-react';
import { playerService } from '../services/playerService';
import { matchService } from '../services/matchService';
import { performanceService } from '../services/performanceService';
import { fundService } from '../services/fundService';
import { FundTotals } from '../components/contributions/FundTotals';
import type { FundSummary, Player, Match, MatchResult } from '../types';
import dayjs from 'dayjs';
import { useToast } from '../contexts/ToastContext';
import { useTeamId } from '../contexts/TeamContext';
import { Badge } from '../components/ui/Badge';
import { VenueLink } from '../components/ui/VenueLink';
import { getMatchTitle } from '../utils/match';

type BadgeVariant = 'emerald' | 'blue' | 'amber' | 'red' | 'purple' | 'gray';

const resultMeta: Record<MatchResult, { label: string; variant: BadgeVariant }> = {
  Win: { label: 'Thắng', variant: 'emerald' },
  Draw: { label: 'Hoà', variant: 'amber' },
  Loss: { label: 'Thua', variant: 'red' },
};

const cardClass = 'bg-gray-900/60 border border-white/10 rounded-2xl p-4';
const cardHeaderClass = 'flex items-center justify-between gap-3 mb-3 sm:mb-4';
const moreLinkClass = 'text-xs text-emerald-400 hover:text-emerald-300 whitespace-nowrap';

interface StatsCard {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  bg: string;
  border: string;
  to: string;
}

export const DashboardPage: React.FC = () => {
  const [stats, setStats] = useState({
    totalPlayers: 0,
    totalMatches: 0,
    totalGoals: 0,
    totalAssists: 0,
  });
  const [players, setPlayers] = useState<Player[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [fundSummary, setFundSummary] = useState<FundSummary | null>(null);
  const { addToast } = useToast();
  const teamId = useTeamId();

  useEffect(() => {
    // Loaded together with the rest so it doesn't push the page down later. It handles its own
    // error: the rest still shows without it.
    const loadFundSummary = async () => {
      try {
        setFundSummary(await fundService.getSummary(teamId));
      } catch (err) {
        console.error('Failed to load fund summary', err);
        addToast('Không thể tải số quỹ của đội!', 'error');
      }
    };

    const load = async () => {
      try {
        setLoading(true);
        const [ps, ms, perfs] = await Promise.all([
          playerService.getActive(teamId),
          matchService.getAll(teamId),
          performanceService.getAllPerformances(teamId),
          loadFundSummary(),
        ]);

        const totalGoals = perfs.reduce((sum, p) => sum + p.goals, 0);
        const totalAssists = perfs.reduce((sum, p) => sum + p.assists, 0);

        setStats({
          totalPlayers: ps.length,
          totalMatches: ms.length,
          totalGoals,
          totalAssists,
        });
        setPlayers(ps);
        setMatches(ms);
      } catch (err) {
        console.error('Failed to load dashboard data', err);
        addToast('Không thể tải dữ liệu tổng quan!', 'error');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [teamId]);

  const statCards: StatsCard[] = [
    {
      label: 'Tổng cầu thủ',
      value: stats.totalPlayers,
      icon: Users,
      color: 'text-emerald-400',
      bg: 'bg-emerald-500/10',
      border: 'border-emerald-500/20',
      to: '/players',
    },
    {
      label: 'Tổng trận đấu',
      value: stats.totalMatches,
      icon: Calendar,
      color: 'text-blue-400',
      bg: 'bg-blue-500/10',
      border: 'border-blue-500/20',
      to: '/matches',
    },
    {
      label: 'Tổng bàn thắng',
      value: stats.totalGoals,
      icon: Goal,
      color: 'text-amber-400',
      bg: 'bg-amber-500/10',
      border: 'border-amber-500/20',
      to: '/statistics',
    },
    {
      label: 'Tổng kiến tạo',
      value: stats.totalAssists,
      icon: Handshake,
      color: 'text-purple-400',
      bg: 'bg-purple-500/10',
      border: 'border-purple-500/20',
      to: '/statistics',
    },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  const nextMatch = matches.find((m) => dayjs(m.date).isAfter(dayjs()));
  const recentMatches = matches.filter((m) => !dayjs(m.date).isAfter(dayjs())).slice(0, 4);
  const matchesWithResult = matches.filter((m) => m.result);
  const winCount = matchesWithResult.filter((m) => m.result === 'Win').length;
  const winRate = matchesWithResult.length > 0
    ? Math.round((winCount / matchesWithResult.length) * 1000) / 10
    : 0;
  const last5Results = matchesWithResult.slice(0, 5);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Greeting. The date is only here where the header has no room for it. */}
      <div className="flex items-center gap-3 p-4 bg-linear-to-r from-emerald-500/10 to-green-500/5 border border-emerald-500/15 rounded-2xl">
        <div className="w-8 h-8 rounded-xl bg-linear-to-br from-emerald-400 to-green-600 flex items-center justify-center shrink-0">
          <Trophy className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-semibold text-white">Chào mừng đến FC Manager! ⚽</h2>
          <p className="sm:hidden text-white/50 text-xs">{dayjs().format('dddd, DD/MM/YYYY')}</p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className={`group flex items-center gap-3 sm:gap-4 p-3 sm:p-4 rounded-2xl border ${card.bg} ${card.border}
                hover:scale-[1.02] transition-all duration-200 cursor-pointer`}
            >
              <div
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl ${card.bg} ${card.border} border flex items-center justify-center shrink-0`}
              >
                <Icon className={`w-5 h-5 ${card.color}`} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-2xl sm:text-3xl leading-tight font-bold text-white">{card.value}</p>
                <p className="text-xs text-white/50">{card.label}</p>
              </div>
              <ChevronRight className="hidden sm:block w-4 h-4 text-white/20 group-hover:text-white/50 transition-colors" />
            </Link>
          );
        })}
      </div>

      {/* Team fund */}
      {fundSummary && (
        <div className={cardClass}>
          <div className={cardHeaderClass}>
            <div className="flex items-center gap-2">
              <CircleDollarSign className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">Quỹ của đội</h3>
            </div>
            <Link to="/contributions" className={moreLinkClass}>
              Xem chi tiết
            </Link>
          </div>
          <FundTotals summary={fundSummary} flat />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-5">
        {/* As tall as the recent matches beside it: the next match takes up what is left. */}
        <div className="flex flex-col gap-4 sm:gap-5">
          {/* Upcoming Match */}
          <div className={`${cardClass} flex-1 flex flex-col`}>
            <div className={cardHeaderClass}>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">Trận tiếp theo</h3>
              </div>
            </div>
            {nextMatch ? (
              <>
                <div className="flex-1 flex flex-col items-center justify-center text-center py-2">
                  {nextMatch.type !== 'Internal' && <p className="text-xs text-white/40 mb-1">VS</p>}
                  <p className="text-xl font-bold text-white mb-2">
                    {nextMatch.type === 'Internal' ? getMatchTitle(nextMatch) : nextMatch.opponent}
                  </p>
                  <div className="space-y-1">
                    <p className="text-sm text-emerald-400 font-medium">
                      📅 {dayjs(nextMatch.date).format('DD/MM/YYYY')}
                    </p>
                    <p className="text-xs text-white/50">
                      📍 <VenueLink venue={nextMatch.venue} locationUrl={nextMatch.locationUrl} />
                    </p>
                  </div>
                  {nextMatch.note && <p className="text-xs text-white/30 mt-2 italic">{nextMatch.note}</p>}
                </div>
                <Link
                  to={`/attendance`}
                  className="mt-3 w-full flex items-center justify-center gap-2 py-2 rounded-xl
                    bg-emerald-500/15 border border-emerald-500/20 text-emerald-400 text-sm font-medium
                    hover:bg-emerald-500/25 transition-colors"
                >
                  Điểm danh ngay
                </Link>
              </>
            ) : (
              <p className="flex-1 flex items-center justify-center py-6 text-white/30 text-sm">Chưa có lịch trận sắp tới</p>
            )}
          </div>

          {/* Recent Form */}
          {matchesWithResult.length > 0 && (
            <div className={cardClass}>
              <div className={cardHeaderClass}>
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-red-400" />
                  <h3 className="text-sm font-semibold text-white">Phong độ gần đây</h3>
                </div>
                <p className="text-xs text-white/40">
                  Tỷ lệ thắng <span className="ml-1 text-base font-bold text-emerald-400">{winRate}%</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {last5Results.map((m) => (
                  <Badge key={m.id} variant={resultMeta[m.result!].variant} size="sm">
                    {resultMeta[m.result!].label}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Recent Matches */}
        <div className={`${cardClass} xl:col-span-2 flex flex-col`}>
          <div className={cardHeaderClass}>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-semibold text-white">Trận đã đấu</h3>
            </div>
            <Link to="/matches" className={moreLinkClass}>
              Xem tất cả
            </Link>
          </div>
          {recentMatches.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-6 text-white/30 text-sm">
              Chưa có trận đấu nào
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentMatches.map((match) => (
                <div
                  key={match.id}
                  className="flex items-center gap-3 sm:gap-4 p-3 rounded-xl bg-white/3 border border-white/5 hover:border-white/10 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex flex-col items-center justify-center shrink-0">
                    <span className="text-xs font-bold text-blue-400 leading-none">
                      {dayjs(match.date).format('DD')}
                    </span>
                    <span className="text-[10px] text-blue-400/60 leading-none">
                      T{dayjs(match.date).format('M')}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-white truncate">{getMatchTitle(match)}</p>
                      {match.type === 'Internal' && <Badge variant="blue" size="sm">Nội bộ</Badge>}
                      {match.result && (
                        <Badge variant={resultMeta[match.result].variant} size="sm">
                          {resultMeta[match.result].label}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-white/40 truncate">
                      📍 <VenueLink venue={match.venue} locationUrl={match.locationUrl} />
                    </p>
                  </div>
                  <Link
                    to={`/attendance`}
                    title="Xem điểm danh"
                    aria-label="Xem điểm danh"
                    className="shrink-0 flex items-center justify-center w-9 h-9 sm:w-auto sm:h-auto rounded-lg text-xs text-emerald-400 hover:text-emerald-300 whitespace-nowrap"
                  >
                    <ClipboardList className="w-4 h-4 sm:hidden" />
                    <span className="hidden sm:inline">Xem điểm danh</span>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Players */}
      <div className={cardClass}>
        <div className={cardHeaderClass}>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">Cầu thủ</h3>
          </div>
          <Link to="/players" className={moreLinkClass}>
            Xem tất cả
          </Link>
        </div>
        {players.length === 0 ? (
          <p className="py-6 text-center text-white/30 text-sm">Chưa có cầu thủ nào</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {players.slice(0, 6).map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-white/3 border border-white/5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                  <span className="text-xs font-bold text-emerald-400">{p.jerseyNumber}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white truncate">{p.name}</p>
                  <p className="text-xs text-white/40">{p.position}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
