import type { ApiErrorResponse, ApiSuccessResponse } from '@cincod/shared-types';

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: Array<{ field?: string; message: string }>;

  constructor(
    code: string,
    message: string,
    status: number,
    details?: Array<{ field?: string; message: string }>,
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    isFormData?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body && !options.isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body
      ? options.isFormData
        ? (options.body as FormData)
        : JSON.stringify(options.body)
      : undefined,
    cache: 'no-store',
  });

  const json = (await res.json().catch(() => null)) as
    | ApiSuccessResponse<T>
    | ApiErrorResponse
    | null;

  if (!res.ok || !json || !json.success) {
    const errObj = json && !json.success ? json.error : null;
    throw new ApiClientError(
      errObj?.code ?? 'HTTP_ERROR',
      errObj?.message ?? `Error HTTP ${res.status}`,
      res.status,
      errObj?.details,
    );
  }

  return json.data;
}

export async function apiDownloadBlob(
  path: string,
  options: { token?: string | null } = {},
): Promise<{
  blob: Blob;
  filename: string;
  verificationCode: string | null;
  sha256: string | null;
}> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(path, {
    method: 'GET',
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as ApiErrorResponse | null;
    const errObj = json && !json.success ? json.error : null;
    throw new ApiClientError(
      errObj?.code ?? 'HTTP_ERROR',
      errObj?.message ?? `Error HTTP ${res.status}`,
      res.status,
      errObj?.details,
    );
  }

  const disposition = res.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || 'documento.pdf';

  return {
    blob: await res.blob(),
    filename,
    verificationCode: res.headers.get('x-document-verification-code'),
    sha256: res.headers.get('x-document-sha256'),
  };
}
