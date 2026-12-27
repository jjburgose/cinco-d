'use client';

import { useEffect, useMemo, useState } from 'react';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-14 w-14 text-base',
  xl: 'h-[88px] w-[88px] text-2xl',
};

function computeInitials(fullName: string | null | undefined, email?: string | null): string {
  const clean = (fullName ?? '').trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  const mail = (email ?? '').trim();
  if (mail) return mail.slice(0, 2).toUpperCase();
  return '5D';
}

interface UserAvatarProps {
  fileId: string | null | undefined;
  token: string | null | undefined;
  fullName?: string | null;
  email?: string | null;
  size?: AvatarSize;
  className?: string;
  refreshKey?: number;
}

export function UserAvatar({
  fileId,
  token,
  fullName,
  email,
  size = 'sm',
  className = '',
  refreshKey = 0,
}: UserAvatarProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const initials = useMemo(() => computeInitials(fullName, email), [fullName, email]);

  useEffect(() => {
    if (!fileId || !token) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setFailed(false);

    fetch(`/api/auth/avatars/${fileId}`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setObjectUrl(null);
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [fileId, token, refreshKey]);

  const sizeClass = SIZE_CLASSES[size];

  if (fileId && objectUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={objectUrl}
        alt={fullName || email || 'Foto de perfil'}
        className={`shrink-0 rounded-full border border-slate-200 object-cover ${sizeClass} ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-extrabold text-white shadow-sm ${sizeClass} ${className}`}
      style={{ backgroundColor: 'var(--brand-primary)' }}
    >
      {initials}
    </div>
  );
}
