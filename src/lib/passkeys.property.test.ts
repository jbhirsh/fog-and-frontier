import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { deviceName } from './passkeys';

// Any user agent, spoofed or empty, yields a passkey name the menu shows.

const NAMES = ['iPhone', 'iPad', 'Mac', 'Android', 'Windows', 'Chromebook', 'Linux', 'This device'];

describe('deviceName', () => {
  it('is always one of the device names', async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.nat({ max: 10 }), (ua, touch) => {
        expect(NAMES).toContain(deviceName(ua, touch));
      }),
    );
  });
});
