import { headers } from 'next/headers';

export default async function PublicPortalPage() {
  const headerList = await headers();
  const host = headerList.get('host') ?? 'localhost:3100';

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <span
          className="inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold text-white"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          CINCO D (5D) · Infraestructura Fase 2
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900">
          Plataforma SaaS Multi-Tenant de Gestión Escolar
        </h1>
        <p className="mt-3 text-slate-600">
          Host recibido desde reverse proxy Apache / servidor:{' '}
          <code className="rounded bg-slate-100 px-2 py-0.5 text-sm font-mono text-slate-800">
            {host}
          </code>
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Frontend</p>
            <p className="mt-1 font-semibold text-slate-900">Next.js App Router (:3100)</p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Backend</p>
            <p className="mt-1 font-semibold text-slate-900">NestJS REST /api (:4100)</p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
            <p className="text-xs font-medium uppercase text-slate-500">Persistencia</p>
            <p className="mt-1 font-semibold text-slate-900">db_cincod + db_cincod_&#123;slug&#125;</p>
          </div>
        </div>
      </div>
    </main>
  );
}
