'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { Me, Role } from '@ws/shared';
import { ApiError } from './api';
import { useMe } from './queries';

/** Поточний користувач; якщо сесії немає — перенаправляє на вхід. */
export function useRequireAuth(): { me: Me | null; loading: boolean; error: string | null } {
  const router = useRouter();
  const pathname = usePathname();
  const query = useMe();
  const unauthorized = query.error instanceof ApiError && query.error.status === 401;

  useEffect(() => {
    if (unauthorized) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [unauthorized, router, pathname]);

  return {
    me: query.data ?? null,
    loading: query.isLoading || unauthorized,
    error: query.error && !unauthorized ? query.error.message : null,
  };
}

/** Ролі, що можуть змінювати вміст (розділ 13.1). */
export const canEdit = (role: Role | undefined): boolean => role === 'ADMIN' || role === 'EDITOR';
