import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import type { TeamSummary } from '../types';
import { teamService } from '../services/teamService';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'fc_manager_active_team';

interface TeamContextValue {
  /** The team whose data is on screen. null until the SuperAdmin picks one. */
  team: { id: string; name: string } | null;
  /** Every team, for the SuperAdmin. Empty for everyone else. */
  teams: TeamSummary[];
  isLoading: boolean;
  selectTeam: (id: string) => void;
  reloadTeams: () => Promise<void>;
}

const TeamContext = createContext<TeamContextValue | null>(null);

export const TeamProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isSuperAdmin } = useAuth();
  // The database shows nothing to an account that is still on a temporary password.
  const canLoadTeams = isSuperAdmin && !user?.mustChangePassword;
  const { addToast } = useToast();
  // null = not loaded yet
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));

  const reloadTeams = useCallback(async () => {
    try {
      setTeams(await teamService.getAll());
    } catch (err) {
      console.error('Failed to load teams', err);
      setTeams((prev) => prev ?? []);
      addToast('Không thể tải danh sách đội!', 'error');
    }
  }, [addToast]);

  useEffect(() => {
    if (canLoadTeams) {
      reloadTeams();
    } else {
      setTeams(null);
    }
  }, [canLoadTeams, reloadTeams]);

  const selectTeam = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id);
    setSelectedId(id);
  }, []);

  const value = useMemo<TeamContextValue>(() => {
    let team: TeamContextValue['team'] = null;
    if (isSuperAdmin) {
      const selected = teams?.find((t) => t.id === selectedId);
      team = selected ? { id: selected.id, name: selected.name } : null;
    } else if (user?.teamId) {
      team = { id: user.teamId, name: user.teamName ?? '' };
    }

    return {
      team,
      teams: teams ?? [],
      isLoading: isSuperAdmin && teams === null,
      selectTeam,
      reloadTeams,
    };
  }, [user, isSuperAdmin, teams, selectedId, selectTeam, reloadTeams]);

  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
};

export const useTeam = (): TeamContextValue => {
  const ctx = useContext(TeamContext);
  if (!ctx) throw new Error('useTeam must be used inside TeamProvider');
  return ctx;
};

/** The current team's id, for pages rendered inside <TeamScope>. */
export const useTeamId = (): string => {
  const { team } = useTeam();
  if (!team) throw new Error('useTeamId must be used inside TeamScope');
  return team.id;
};
