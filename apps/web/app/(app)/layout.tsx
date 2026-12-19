'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Image as ImageIcon,
  LogOut,
  Music,
  Palette,
  Settings,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { ROLE_LABELS } from '@ws/shared';
import { ErrorNote, PageLoading } from '@/components/ui';
import { api } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/setlists', label: 'Служіння', icon: CalendarDays },
  { href: '/songs', label: 'Пісні', icon: Music },
  { href: '/themes', label: 'Теми', icon: Palette },
  { href: '/media', label: 'Медіа', icon: ImageIcon },
  { href: '/settings', label: 'Налаштування', icon: Settings },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { me, loading, error } = useRequireAuth();

  async function logout() {
    await api.post('/auth/logout').catch(() => undefined);
    queryClient.clear();
    router.replace('/login');
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <Link
            href="/setlists"
            className="mr-3 flex shrink-0 items-center gap-2 font-bold tracking-tight"
          >
            <img src="/icon.svg" alt="" className="size-7" />
            <span className="hidden sm:inline">Worship Slides</span>
          </Link>
          <nav
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
            aria-label="Розділи"
          >
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors',
                    active
                      ? 'bg-raised font-medium text-ink'
                      : 'text-ink-mute hover:bg-raised hover:text-ink',
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  <span className="hidden md:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          {me && (
            <Menu.Root>
              <Menu.Trigger
                className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-soft hover:bg-raised"
                aria-label="Обліковий запис"
              >
                <UserRound className="size-4" aria-hidden />
                <span className="hidden max-w-40 truncate sm:inline">{me.team.name}</span>
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-60 rounded-xl border border-line bg-raised p-1.5 shadow-2xl"
                >
                  <div className="px-2.5 py-2 text-sm">
                    <div className="truncate font-medium">{me.user.name ?? me.user.email}</div>
                    <div className="truncate text-ink-mute">{me.user.email}</div>
                    <div className="mt-1 text-xs text-ink-mute">{ROLE_LABELS[me.role]}</div>
                  </div>
                  <Menu.Separator className="my-1 h-px bg-line" />
                  <Menu.Item
                    onSelect={logout}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-line"
                  >
                    <LogOut className="size-4" aria-hidden /> Вийти
                  </Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {error ? <ErrorNote>{error}</ErrorNote> : loading || !me ? <PageLoading /> : children}
      </main>
    </div>
  );
}
