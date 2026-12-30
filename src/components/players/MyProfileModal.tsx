import React, { useEffect, useState } from 'react';
import type { ImageChange, Player, PlayerFormData } from '../../types';
import { imageService } from '../../services/imageService';
import { playerService } from '../../services/playerService';
import { useToast } from '../../contexts/ToastContext';
import { Modal } from '../ui/Modal';
import { PlayerFormModal } from './PlayerFormModal';

const TITLE = 'Hồ sơ của tôi';

interface MyProfileModalProps {
  /** The logged-in player's own id. Only used to show the profile; saving ignores it. */
  playerId: string;
  teamId: string;
  onSaved: () => void;
  onClose: () => void;
}

/** Lets a player edit their own profile. */
export const MyProfileModal: React.FC<MyProfileModalProps> = ({ playerId, teamId, onSaved, onClose }) => {
  const { addToast } = useToast();
  const [player, setPlayer] = useState<Player | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    playerService
      .getById(playerId)
      .then((data) => {
        if (isCurrent) setPlayer(data ?? null);
      })
      .catch((err) => {
        console.error('Failed to load own profile', err);
        if (isCurrent) setHasFailed(true);
      });
    return () => {
      isCurrent = false;
    };
  }, [playerId]);

  const handleSave = async (data: PlayerFormData, avatar: ImageChange) => {
    await imageService.save('avatars', teamId, avatar, player?.avatarPath, (avatarPath) =>
      playerService.updateMyProfile(data, avatarPath)
    );
    addToast('Cập nhật hồ sơ thành công!', 'success');
    onSaved();
  };

  if (!player) {
    return (
      <Modal isOpen onClose={onClose} title={TITLE}>
        <p className="py-6 text-center text-sm text-white/40">
          {hasFailed ? 'Không tải được hồ sơ. Vui lòng thử lại!' : 'Đang tải...'}
        </p>
      </Modal>
    );
  }

  return <PlayerFormModal title={TITLE} submitLabel="Cập nhật" player={player} onSave={handleSave} onClose={onClose} />;
};
