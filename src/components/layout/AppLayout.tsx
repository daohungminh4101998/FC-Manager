import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { MyProfileModal } from '../players/MyProfileModal';
import { useAuth } from '../../contexts/AuthContext';

export const AppLayout: React.FC = () => {
  const { user } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  // Goes up when the player saves their profile. TeamScope reloads the open page with it.
  const [profileVersion, setProfileVersion] = useState(0);

  const handleProfileSaved = () => {
    setProfileOpen(false);
    setProfileVersion((v) => v + 1);
  };

  return (
    <div className="flex h-screen bg-gray-950 overflow-hidden">
      <Sidebar mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header onMenuClick={() => setMobileNavOpen(true)} onProfileClick={() => setProfileOpen(true)} />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6">
          <Outlet context={profileVersion} />
        </main>
      </div>
      {/* Not inside Header: its backdrop blur would trap the modal's fixed position. */}
      {profileOpen && user?.playerId && (
        <MyProfileModal
          playerId={user.playerId}
          onSaved={handleProfileSaved}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </div>
  );
};
