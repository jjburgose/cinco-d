'use client';

import { useEffect, useState } from 'react';

interface AuthenticatedSignatureImageProps {
  fileId: string | null | undefined;
  token: string;
  alt?: string;
  className?: string;
  refreshKey?: number;
}

export function AuthenticatedSignatureImage({
  fileId,
  token,
  alt = 'Firma digital',
  className = 'max-h-12 max-w-[160px] object-contain',
  refreshKey = 0,
}: AuthenticatedSignatureImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!fileId || !token) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setFailed(false);

    fetch(`/api/signatures/files/${fileId}`, {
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

  if (!fileId || failed) return null;
  if (!objectUrl) {
    return (
      <div className="h-10 w-28 animate-pulse rounded bg-slate-100" aria-label="Cargando firma" />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={objectUrl} alt={alt} className={className} />
  );
}
