import { useEffect, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';

const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');

/**
 * Lets files be dropped on an element: spread `dropProps` on it, and highlight it while `canDrop`.
 * For as long as the component is mounted, files dropped anywhere else on the page are ignored.
 */
export function useFileDrop(onDrop: (files: FileList) => void, disabled = false) {
  const [isDragOver, setIsDragOver] = useState(false);

  // A file dropped next to the element would make the browser open it and lose the whole form.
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

  const dropProps = {
    onDragOver: (e: ReactDragEvent) => {
      if (disabled || !hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setIsDragOver(true);
    },
    onDragLeave: (e: ReactDragEvent) => {
      // Also fires when moving onto something inside the element.
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false);
    },
    onDrop: (e: ReactDragEvent) => {
      setIsDragOver(false);
      if (disabled || !hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer.files.length > 0) onDrop(e.dataTransfer.files);
    },
  };

  return { canDrop: isDragOver && !disabled, dropProps };
}
