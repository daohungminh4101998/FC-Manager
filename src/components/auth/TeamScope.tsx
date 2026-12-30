import React from 'react';
import { Navigate, Outlet, useOutletContext } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useTeam } from '../../contexts/TeamContext';

/**
 * Wraps every route that shows one team's data. Guarantees a current team
 * exists, and remounts the page when it changes so no state (selected match,
 * open modal, half-filled form) carries over from the previous team. Also
 * remounts it when the player saves their own profile, to show the new details.
 */
export const TeamScope: React.FC = () => {
  const { isSuperAdmin } = useAuth();
  const { team, isLoading } = useTeam();
  const profileVersion = useOutletContext<number>();

  if (isLoading) {
    return <p className="py-10 text-center text-white/40">Đang tải...</p>;
  }

  if (!team) {
    return <Navigate to={isSuperAdmin ? '/teams' : '/login'} replace />;
  }

  return (
    <React.Fragment key={`${team.id}:${profileVersion}`}>
      <Outlet />
    </React.Fragment>
  );
};
