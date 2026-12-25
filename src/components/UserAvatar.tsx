import { useEffect, useState } from 'react';

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  sizeClass?: string;
  textClass?: string;
}

export function UserAvatar({
  src,
  name,
  sizeClass = 'w-9 h-9',
  textClass = 'text-xs',
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = typeof src === 'string' ? src.trim() : '';
  const initial = (name?.trim() || 'U').charAt(0).toUpperCase();

  if (cleanSrc && !failed) {
    return (
      <img
        src={cleanSrc}
        alt={name || 'User avatar'}
        referrerPolicy="no-referrer"
        crossOrigin="anonymous"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[var(--lc-border-strong)] shrink-0 bg-[var(--lc-soft-bg)]`}
      />
    );
  }

  return (
    <div
      aria-label={name || 'User avatar'}
      className={`${sizeClass} ${textClass} rounded-full bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] font-bold flex items-center justify-center border border-[var(--lc-border-strong)] shrink-0 select-none`}
    >
      {initial}
    </div>
  );
}
