import { NextRequest, NextResponse } from 'next/server';

const BACKEND_ORIGIN = `http://127.0.0.1:${process.env.BACKEND_PORT || '4100'}`;

async function proxyToBackend(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await context.params;
  const search = request.nextUrl.search;
  const targetUrl = `${BACKEND_ORIGIN}/api/${path.join('/')}${search}`;

  const forwardHeaders = new Headers();
  const originalHost = request.headers.get('host');
  if (originalHost) {
    forwardHeaders.set('x-forwarded-host', originalHost);
  }
  forwardHeaders.set('x-forwarded-proto', request.nextUrl.protocol.replace(':', ''));

  const passthroughHeaders = [
    'accept',
    'authorization',
    'content-type',
    'cookie',
    'x-request-id',
    'x-tenant-slug',
  ];
  for (const headerName of passthroughHeaders) {
    const val = request.headers.get(headerName);
    if (val) {
      forwardHeaders.set(headerName, val);
    }
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers: forwardHeaders,
    body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
    redirect: 'manual',
    cache: 'no-store',
  });

  const responseHeaders = new Headers();
  const forwardResponseHeaderNames = [
    'content-type',
    'content-disposition',
    'content-length',
    'cache-control',
    'location',
    'x-content-type-options',
    'x-document-verification-code',
    'x-document-sha256',
  ];
  for (const headerName of forwardResponseHeaderNames) {
    const value = upstream.headers.get(headerName);
    if (value) {
      responseHeaders.set(headerName, value);
    }
  }
  const contentType = upstream.headers.get('content-type');

  // Preservar múltiples cookies HttpOnly (ej. Refresh Token rotativo)
  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    responseHeaders.append('set-cookie', cookie);
  }

  // Streaming directo para Server-Sent Events (SSE) sin esperar cierre del cuerpo
  if (contentType && contentType.includes('text/event-stream')) {
    responseHeaders.set('cache-control', 'no-cache, no-transform');
    responseHeaders.set('connection', 'keep-alive');
    responseHeaders.set('x-accel-buffering', 'no');
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  const responseBody = await upstream.arrayBuffer();
  return new NextResponse(responseBody, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxyToBackend;
export const POST = proxyToBackend;
export const PUT = proxyToBackend;
export const PATCH = proxyToBackend;
export const DELETE = proxyToBackend;
export const OPTIONS = proxyToBackend;
