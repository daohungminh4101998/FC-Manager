import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { ImageChange, Player, PlayerFormData, Position } from '../../types';
import { imageService } from '../../services/imageService';
import { useToast } from '../../contexts/ToastContext';
import { Button } from '../ui/Button';
import { Input, Select } from '../ui/FormControls';
import { ImagePicker } from '../ui/ImagePicker';
import { Modal } from '../ui/Modal';
import { PlayerAvatar } from './PlayerAvatar';

const POSITIONS: { value: Position; label: string }[] = [
  { value: 'GK', label: 'Thủ môn (GK)' },
  { value: 'DEF', label: 'Hậu vệ (DEF)' },
  { value: 'MID', label: 'Tiền vệ (MID)' },
  { value: 'FWD', label: 'Tiền đạo (FWD)' },
];

interface PlayerFormModalProps {
  title: string;
  submitLabel: string;
  /** Leave out to start with an empty form. */
  player?: Player;
  /** Saves and closes the form. If it throws, the form stays open and shows the message. */
  onSave: (data: PlayerFormData, avatar: ImageChange) => Promise<void>;
  onClose: () => void;
}

/** Mount it to open it: the form takes its starting values from `player` once. */
export const PlayerFormModal: React.FC<PlayerFormModalProps> = ({ title, submitLabel, player, onSave, onClose }) => {
  const { addToast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [avatar, setAvatar] = useState<ImageChange>(undefined);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<PlayerFormData>({
    defaultValues: {
      name: player?.name ?? '',
      jerseyNumber: player?.jerseyNumber,
      position: player?.position ?? 'GK',
      phone: player?.phone || '',
    },
  });

  const onSubmit = async (data: PlayerFormData) => {
    setIsSubmitting(true);
    try {
      await onSave({ ...data, jerseyNumber: Number(data.jerseyNumber) }, avatar);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Có lỗi xảy ra!', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Closing while saving would look like a cancel, but the changes are already on their way.
  const handleClose = () => {
    if (!isSubmitting) onClose();
  };

  return (
    <Modal isOpen onClose={handleClose} title={title}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <ImagePicker
          label="Ảnh đại diện"
          value={avatar}
          onChange={setAvatar}
          hasSaved={!!player?.avatarPath}
          savedUrl={imageService.getAvatarUrl(player?.avatarPath)}
          renderPreview={(url) => (
            <PlayerAvatar name={watch('name') || '?'} src={url} className="w-16 h-16 rounded-2xl text-2xl" />
          )}
          disabled={isSubmitting}
        />
        <Input
          label="Họ tên"
          required
          placeholder="Nguyễn Văn A"
          {...register('name', { required: 'Vui lòng nhập họ tên' })}
          error={errors.name?.message}
        />
        <Input
          label="Số áo"
          required
          type="number"
          min={1}
          max={99}
          placeholder="10"
          {...register('jerseyNumber', {
            required: 'Vui lòng nhập số áo',
            min: { value: 1, message: 'Số áo tối thiểu là 1' },
            max: { value: 99, message: 'Số áo tối đa là 99' },
          })}
          error={errors.jerseyNumber?.message}
        />
        <Select
          label="Vị trí"
          required
          options={POSITIONS}
          {...register('position', { required: true })}
        />
        <Input
          label="Số điện thoại"
          type="tel"
          placeholder="09xxxxxxxx (không bắt buộc)"
          {...register('phone')}
        />
        <div className="flex gap-3 justify-end pt-2">
          <Button variant="secondary" type="button" onClick={handleClose} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
