import React from 'react';
import { ReceiptText } from 'lucide-react';
import { ImagePicker } from '../ui/ImagePicker';
import { useProofUrl } from './useProofUrl';
import type { ImageChange } from '../../types';

interface ProofPickerProps {
  label: string;
  /** The saved image, when editing something that has one. */
  savedPath: string | null;
  value: ImageChange;
  onChange: (value: ImageChange) => void;
  disabled?: boolean;
}

/** Picks the image that backs up a payment or an expense. Both live in the "payment-proofs" bucket. */
export const ProofPicker: React.FC<ProofPickerProps> = ({ label, savedPath, value, onChange, disabled }) => {
  const saved = useProofUrl(savedPath);

  return (
    <ImagePicker
      label={label}
      value={value}
      onChange={onChange}
      hasSaved={!!savedPath}
      savedUrl={saved.url}
      renderPreview={(url) =>
        url ? (
          <img src={url} alt={label} className="w-16 h-20 shrink-0 rounded-lg object-cover border border-white/10" />
        ) : (
          <span className="w-16 h-20 shrink-0 rounded-lg border border-dashed border-white/15 flex items-center justify-center text-white/30">
            <ReceiptText className="w-6 h-6" />
          </span>
        )
      }
      disabled={disabled}
    />
  );
};
