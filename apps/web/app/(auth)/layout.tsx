import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-3">
          <img src="/icon.svg" alt="" className="size-10" />
          <span className="text-xl font-bold tracking-tight">Worship Slides</span>
        </div>
        {children}
      </div>
    </main>
  );
}
