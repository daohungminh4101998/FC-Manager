import React, { useState } from 'react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  /** If it returns a promise, both buttons stay locked until that settles. */
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  children?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Xóa',
  onConfirm,
  onCancel,
  children,
}) => {
  const [isConfirming, setIsConfirming] = useState(false);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    setIsConfirming(true);
    try {
      await onConfirm();
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={isConfirming ? undefined : onCancel} />
      <div className="relative w-full sm:max-w-sm bg-gray-900 border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl p-6 animate-modal-in">
        <h3 className="text-lg font-semibold text-white mb-2">{title}</h3>
        <p className="text-sm text-white/60 mb-6">{message}</p>
        {children}
        <div className="flex flex-col-reverse sm:flex-row gap-3 sm:justify-end">
          <button
            onClick={onCancel}
            disabled={isConfirming}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm rounded-lg bg-white/10 hover:bg-white/15
              text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Hủy
          </button>
          <button
            onClick={handleConfirm}
            disabled={isConfirming}
            className="inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-[44px] px-4 py-2.5 text-sm
              rounded-lg bg-red-500 hover:bg-red-400 text-white transition-colors active:scale-95
              disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {isConfirming && (
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            )}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
