'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { MeZ } from '@ws/shared';
import { Button, Card, ErrorNote, Field, Input } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { keys } from '@/lib/queries';

/** Дозволяємо повертатися лише на внутрішні адреси застосунку. */
function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/setlists';
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ email: '', password: '', name: '', teamName: '' });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isRegister = mode === 'register';

  const update = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const body = isRegister ? form : { email: form.email, password: form.password };
      const me = await api.post(`/auth/${mode}`, body, MeZ);
      queryClient.setQueryData(keys.me, me);
      router.replace(safeNext(search.get('next')));
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <Card className="p-6">
      <h1 className="mb-5 text-xl font-semibold">{isRegister ? 'Реєстрація' : 'Вхід'}</h1>
      <form onSubmit={submit} className="space-y-4">
        {isRegister && (
          <>
            <Field label="Ваше ім'я">
              <Input value={form.name} onChange={update('name')} autoComplete="name" required />
            </Field>
            <Field
              label="Церква або команда"
              hint="Пісні, сетлісти й теми будуть спільними для команди"
            >
              <Input value={form.teamName} onChange={update('teamName')} required />
            </Field>
          </>
        )}
        <Field label="Електронна пошта">
          <Input
            type="email"
            value={form.email}
            onChange={update('email')}
            autoComplete="email"
            required
          />
        </Field>
        <Field label="Пароль" hint={isRegister ? 'Щонайменше 8 символів' : undefined}>
          <Input
            type="password"
            value={form.password}
            onChange={update('password')}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            minLength={isRegister ? 8 : undefined}
            required
          />
        </Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" variant="primary" className="w-full" loading={loading}>
          {isRegister ? 'Створити команду' : 'Увійти'}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-ink-mute">
        {isRegister ? (
          <>
            Вже маєте обліковий запис?{' '}
            <Link href="/login" className="text-accent hover:underline">
              Увійти
            </Link>
          </>
        ) : (
          <>
            Ще не зареєстровані?{' '}
            <Link href="/register" className="text-accent hover:underline">
              Створити команду
            </Link>
          </>
        )}
      </p>
    </Card>
  );
}
