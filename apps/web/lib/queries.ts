'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  BibleTranslationZ,
  ServiceProfileZ,
  MediaZ,
  MemberZ,
  MeZ,
  SetlistSummaryZ,
  SetlistZ,
  SongListZ,
  SongZ,
  ThemeZ,
} from '@ws/shared';
import { api, ApiError } from './api';

export const keys = {
  me: ['me'] as const,
  songs: (params: { q: string; tag: string; page: number }) => ['songs', params] as const,
  songsAll: ['songs'] as const,
  song: (id: string) => ['song', id] as const,
  themes: ['themes'] as const,
  media: ['media'] as const,
  setlists: ['setlists'] as const,
  setlist: (id: string) => ['setlist', id] as const,
  members: ['members'] as const,
  bible: ['bible'] as const,
  profiles: ['profiles'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => api.get('/auth/me', MeZ),
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
    staleTime: 60_000,
  });
}

export function useSongs(params: { q: string; tag: string; page: number }) {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.tag) search.set('tag', params.tag);
  if (params.page > 1) search.set('page', String(params.page));
  return useQuery({
    queryKey: keys.songs(params),
    queryFn: () => api.get(`/songs?${search}`, SongListZ),
    placeholderData: (previous) => previous,
  });
}

export function useSong(id: string | null) {
  return useQuery({
    queryKey: keys.song(id ?? ''),
    queryFn: () => api.get(`/songs/${id}`, SongZ),
    enabled: Boolean(id),
  });
}

export function useThemes() {
  return useQuery({ queryKey: keys.themes, queryFn: () => api.get('/themes', z.array(ThemeZ)) });
}

export function useBibleTranslations() {
  return useQuery({
    queryKey: keys.bible,
    queryFn: () => api.get('/bible/translations', z.array(BibleTranslationZ)),
  });
}

export function useProfiles() {
  return useQuery({
    queryKey: keys.profiles,
    queryFn: () => api.get('/profiles', z.array(ServiceProfileZ)),
  });
}

export function useMedia() {
  return useQuery({ queryKey: keys.media, queryFn: () => api.get('/media', z.array(MediaZ)) });
}

export function useSetlists() {
  return useQuery({
    queryKey: keys.setlists,
    queryFn: () => api.get('/setlists', z.array(SetlistSummaryZ)),
  });
}

export function useSetlist(id: string) {
  return useQuery({
    queryKey: keys.setlist(id),
    queryFn: () => api.get(`/setlists/${id}`, SetlistZ),
  });
}

export function useMembers(enabled: boolean) {
  return useQuery({
    queryKey: keys.members,
    queryFn: () => api.get('/team/members', z.array(MemberZ)),
    enabled,
  });
}
