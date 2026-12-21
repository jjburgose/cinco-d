'use client';

import { useParams } from 'next/navigation';
import { PublicDocumentVerifier } from '@/components/documents/public-document-verifier';

export default function VerifyDocumentByCodePage() {
  const params = useParams<{ code: string }>();
  const rawCode = typeof params?.code === 'string' ? decodeURIComponent(params.code) : '';
  return <PublicDocumentVerifier initialCode={rawCode} />;
}
