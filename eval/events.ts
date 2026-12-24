// Events (api/_log.ts logEvent) each eval case's resolver logs, told apart by
// async context, which survives awaits, fetches and timers. Timed-out cases keep
// late ones. Each still prints after its case id.

import { AsyncLocalStorage } from 'node:async_hooks';

interface CaseLog {
  id: string;
  events: Record<string, unknown>[];
}

const current = new AsyncLocalStorage<CaseLog>();
let listening = false;

function listen(): void {
  if (listening) return;
  listening = true;
  const info = console.info.bind(console);
  console.info = (...args: unknown[]) => {
    const log = current.getStore();
    if (!log) {
      info(...args);
      return;
    }
    info(`[${log.id}]`, ...args);
    let line: unknown;
    try {
      line = JSON.parse(String(args[0]));
    } catch {
      // Not JSON: `line` stays undefined, so not an event line.
    }
    // Only the parse is guarded: non-object JSON (number, string, null) is
    // detected here, not by a thrown `in`.
    if (line && typeof line === 'object' && 'event' in line) log.events.push(line);
  };
}

/** `call`'s result and the events it logged, under case `id`. */
export async function withEvents<T>(
  id: string,
  call: () => Promise<T>,
): Promise<{ result: T; events: Record<string, unknown>[] }> {
  listen();
  const log: CaseLog = { id, events: [] };
  return { result: await current.run(log, call), events: log.events };
}
