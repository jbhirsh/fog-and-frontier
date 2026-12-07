import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

// local-build.test.ts runs a stand-in vite for real; these stand in for the
// OS and node's child processes, to see what local-build asks of them.
const mocks = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  spawn: vi.fn(),
  listenError: null as Error | null,
  port: 4321,
}));
vi.mock('node:child_process', () => ({ execFileSync: mocks.execFileSync, spawn: mocks.spawn }));
// A stand-in TCP server, so no test opens a real port: it listens on the
// port the test names, or the OS refuses it with listenError.
vi.mock('node:net', () => ({
  createServer: () => {
    const server = Object.assign(new EventEmitter(), {
      listen: (_port: number, listening: () => void) => {
        const error = mocks.listenError;
        // The OS refuses the listen: an 'error' event, and no callback.
        queueMicrotask(() => (error ? server.emit('error', error) : listening()));
        return server;
      },
      address: () => ({ address: '::', family: 'IPv6', port: mocks.port }),
      close: (closed: () => void) => {
        queueMicrotask(closed);
        return server;
      },
    });
    return server;
  },
}));

const { build, freePort, serve } = await import('./local-build.ts');

afterEach(() => {
  mocks.listenError = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('freePort', () => {
  it('gives the port the OS chose', async () => {
    await expect(freePort()).resolves.toBe(4321);
  });

  it('fails when the OS won’t give a port', async () => {
    mocks.listenError = new Error('EACCES');
    await expect(freePort()).rejects.toThrow('EACCES');
  });
});

describe('build', () => {
  it('shows vite’s errors, and nothing else of its output', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    build('/root', '/app', '/out', 'test');
    expect(mocks.execFileSync).toHaveBeenCalledWith(
      process.execPath,
      expect.any(Array),
      expect.objectContaining({ stdio: ['ignore', 'ignore', 'inherit'] }),
    );
  });
});

describe('serve', () => {
  /** A vite preview stand-in that says nothing until the test makes it. */
  function child() {
    const server = Object.assign(new EventEmitter(), { stdout: new EventEmitter() });
    mocks.spawn.mockReturnValueOnce(server);
    return server;
  }

  it('reads vite’s output, shows its errors, and gives it no input', async () => {
    const server = child();
    const served = serve('/root', '/app', '/out', []);
    await vi.waitFor(() => expect(mocks.spawn).toHaveBeenCalled());
    expect(mocks.spawn).toHaveBeenCalledWith(
      process.execPath,
      expect.any(Array),
      expect.objectContaining({ stdio: ['ignore', 'pipe', 'inherit'] }),
    );
    server.stdout.emit('data', Buffer.from('  ➜  Local:   http://localhost:1/'));
    await expect(served).resolves.toMatch(/^http:\/\/localhost:\d+$/);
  });

  it('leaves no timer behind once vite answers, or exits', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    for (const settle of [
      (server: ReturnType<typeof child>) => server.stdout.emit('data', Buffer.from('Local:')),
      (server: ReturnType<typeof child>) => server.emit('exit', 1),
    ]) {
      mocks.spawn.mockClear();
      const server = child();
      const served = serve('/root', '/app', '/out', []);
      await vi.waitFor(() => expect(mocks.spawn).toHaveBeenCalled());
      expect(vi.getTimerCount()).toBe(1);
      settle(server);
      await served.catch(() => {});
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});
