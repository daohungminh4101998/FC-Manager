import React, { useState } from 'react';
import clsx from 'clsx';

interface PlayerAvatarProps {
  name: string;
  /** The first letter of the name shows when this is null, still loading or fails to load. */
  src: string | null;
  /** Size, corner radius and text size. */
  className: string;
  /** Leave out the green background, when the parent already has one. */
  bare?: boolean;
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({ name, src, className, bare = false }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  return (
    <span
      aria-hidden
      className={clsx(
        'relative shrink-0 overflow-hidden flex items-center justify-center font-bold',
        !bare && 'bg-gradient-to-br from-emerald-500/20 to-green-500/10 border border-emerald-500/20 text-emerald-400',
        className
      )}
    >
      {name.charAt(0).toUpperCase()}
      {/* Covers the letter once it has loaded. */}
      {src && src !== failedSrc && (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      )}
    </span>
  );
};
