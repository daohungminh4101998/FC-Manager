import { useEffect, useState } from 'react';
import { imageService } from '../../services/imageService';

/** Downloads a payment proof for an <img>. Both are null while it loads, or without a path. */
export function useProofUrl(path: string | null): { url: string | null; error: string | null } {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });

  useEffect(() => {
    if (!path) return;
    let isCurrent = true;
    let url: string | null = null;
    imageService
      .downloadProof(path)
      .then((blob) => {
        if (!isCurrent) return;
        url = URL.createObjectURL(blob);
        setState({ url, error: null });
      })
      .catch((err: Error) => {
        if (isCurrent) setState({ url: null, error: err.message });
      });
    return () => {
      isCurrent = false;
      if (url) URL.revokeObjectURL(url);
      setState({ url: null, error: null });
    };
  }, [path]);

  return state;
}
