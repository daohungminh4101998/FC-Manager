import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useProofUrl } from './useProofUrl';

interface ProofViewerProps {
  path: string;
  /** Whose payment it is, shown above the image. */
  title: string;
  onClose: () => void;
}

/** Shows a payment proof over the whole screen. Clicking the image switches to its full size. */
export const ProofViewer: React.FC<ProofViewerProps> = ({ path, title, onClose }) => {
  const { url, error } = useProofUrl(path);
  const [isFullSize, setIsFullSize] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 px-4 py-3 shrink-0">
        <p className="text-sm font-medium text-white truncate">{title}</p>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label="Đóng"
          className="w-10 h-10 shrink-0 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-white hover:bg-white/20 transition-all"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto flex p-3 sm:p-6" onClick={onClose}>
        {url ? (
          // m-auto instead of centering the parent, which would cut off the top of a tall image.
          <img
            src={url}
            alt={title}
            onClick={(e) => {
              e.stopPropagation();
              setIsFullSize(!isFullSize);
            }}
            className={clsx('m-auto', isFullSize ? 'max-w-none cursor-zoom-out' : 'max-w-full max-h-full object-contain cursor-zoom-in')}
          />
        ) : (
          <p className={clsx('m-auto text-sm', error ? 'text-red-400' : 'text-white/50')}>{error ?? 'Đang tải ảnh...'}</p>
        )}
      </div>
    </div>
  );
};
