import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { ImageChange } from '../../types';
import { getImageProblem, IMAGE_ACCEPT } from '../../utils/image';
import { Button } from './Button';

interface ImagePickerProps {
  label: string;
  value: ImageChange;
  onChange: (value: ImageChange) => void;
  /** Whether an image is already saved, so that removing it means something. */
  hasSaved: boolean;
  /** The saved image; null while it loads or if there is none. */
  savedUrl: string | null;
  /** Draws the image as it will look once saved, or a placeholder when there is none. */
  renderPreview: (url: string | null) => React.ReactNode;
  disabled?: boolean;
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');

/**
 * Picks, replaces or removes one optional image, by button or by dropping a file on it.
 * Nothing is uploaded until the form is saved.
 */
export const ImagePicker: React.FC<ImagePickerProps> = ({
  label,
  value,
  onChange,
  hasSaved,
  savedUrl,
  renderPreview,
  disabled,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  useEffect(() => {
    if (!value) return;
    const url = URL.createObjectURL(value);
    setFileUrl(url);
    return () => {
      setFileUrl(null);
      URL.revokeObjectURL(url);
    };
  }, [value]);

  // A file dropped next to the picker would make the browser open it and lose the whole form.
  useEffect(() => {
    const refuseFiles = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuseFiles);
    window.addEventListener('drop', refuseFiles);
    return () => {
      window.removeEventListener('dragover', refuseFiles);
      window.removeEventListener('drop', refuseFiles);
    };
  }, []);

  const pickFile = (file: File) => {
    const problem = getImageProblem(file);
    setError(problem);
    if (!problem) onChange(file);
  };

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Otherwise picking the same file again would not fire a change.
    e.target.value = '';
    if (file) pickFile(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Also fires when moving onto something inside the picker.
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    setIsDragOver(false);
    if (disabled || !hasFiles(e)) return;
    e.preventDefault();
    const { files } = e.dataTransfer;
    if (files.length > 1) setError('Chỉ thả một ảnh thôi.');
    else if (files[0]) pickFile(files[0]);
  };

  const handleRemove = () => {
    setError(null);
    onChange(hasSaved ? null : undefined);
  };

  const hasImage = value ? true : value === undefined && hasSaved;
  const url = value ? fileUrl : hasImage ? savedUrl : null;
  const canDrop = isDragOver && !disabled;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-white/80">{label}</span>
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex items-center gap-3 p-3 rounded-xl border border-dashed transition-colors duration-200
          ${canDrop ? 'border-emerald-500 bg-emerald-500/10' : 'border-white/15'}`}
      >
        {renderPreview(url)}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<ImagePlus className="w-4 h-4 shrink-0" />}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {hasImage ? 'Đổi ảnh' : 'Chọn ảnh'}
          </Button>
          {hasImage && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              leftIcon={<Trash2 className="w-4 h-4 shrink-0" />}
              disabled={disabled}
              onClick={handleRemove}
            >
              Xóa ảnh
            </Button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        aria-label={label}
        tabIndex={-1}
        className="hidden"
        onChange={handleInput}
      />
      {error ? (
        <p role="alert" className="text-xs text-red-400">{error}</p>
      ) : (
        <p className="text-xs text-white/40">
          Không bắt buộc. <span className="hidden pointer-fine:inline">Kéo thả ảnh vào khung hoặc bấm để chọn. </span>
          JPG, PNG hoặc WebP, tối đa 10 MB.
        </p>
      )}
    </div>
  );
};
