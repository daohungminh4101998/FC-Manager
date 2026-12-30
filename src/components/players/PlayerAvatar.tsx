import React, { useState } from 'react';
import clsx from 'clsx';

interface PlayerAvatarProps {
  name: string;
  /** null, or an image that fails to load, shows the first letter of the name. */
  src: string | null;
  /** Size, corner radius and text size. */
  className: string;
  /** Leave out the green background, when the parent already has one. */
  bare?: boolean;
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({ name, src, className, bare = false }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const classes = clsx(
    'shrink-0',
    !bare && 'bg-gradient-to-br from-emerald-500/20 to-green-500/10 border border-emerald-500/20 text-emerald-400',
    className
  );

  if (src && src !== failedSrc) {
    return <img src={src} alt="" loading="lazy" className={clsx('object-cover', classes)} onError={() => setFailedSrc(src)} />;
  }
  return <span className={clsx('flex items-center justify-center font-bold', classes)}>{name.charAt(0).toUpperCase()}</span>;
};
