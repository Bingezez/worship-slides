'use client';

import { useEffect, useRef } from 'react';
import { isTyping, keyToCommand, type Command } from '@/lib/control-keys';

/** Гарячі клавіші пульта (розділ 11.4). Не спрацьовують під час введення тексту. */
export function Hotkeys({
  onCommand,
  enabled = true,
}: {
  onCommand: (command: Command) => void;
  enabled?: boolean;
}) {
  const handler = useRef(onCommand);
  handler.current = onCommand;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const command = keyToCommand(event);
      if (!command) return;
      // Ctrl+K працює звідусіль; решта — лише поза полями введення.
      if (command.type !== 'search' && isTyping(event.target)) return;
      event.preventDefault();
      handler.current(command);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);

  return null;
}
