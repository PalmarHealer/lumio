/**
 * The account's copy of the settings is stored whole on the Lumio server and has no settingsVersion: saved before the
 * new skip steps, its untouched 30 s forward / 10 s back would undo a device's own migration on every connect. This is
 * the one-time upgrade of that copy (kept apart from local-settings so it can be tested on its own).
 */

/** 2 = 15 s back and 10 s forward instead of 10 and 30. */
export const SKIP_STEPS_VERSION = 2

export type SkipSteps = { skipForwardSeconds: number; skipBackSeconds: number }

/**
 * What the account's copy needs to be brought up to the current skip steps: null when it already is (it carries the
 * marker). Otherwise the marker, and the new steps when it still holds the untouched old pair; any other pair stays.
 * The caller applies it here and sends it up, so the account carries the marker from then on and a pair chosen later
 * (30/10 too) stays on every device.
 */
export function skipStepsUpgrade(account: Record<string, unknown>, defaults: SkipSteps): (Partial<SkipSteps> & { skipStepsVersion: number }) | null {
  const version = typeof account.skipStepsVersion === 'number' ? account.skipStepsVersion : 1
  if (version >= SKIP_STEPS_VERSION) return null
  const untouched = account.skipForwardSeconds === 30 && account.skipBackSeconds === 10
  return {
    ...(untouched ? { skipForwardSeconds: defaults.skipForwardSeconds, skipBackSeconds: defaults.skipBackSeconds } : {}),
    skipStepsVersion: SKIP_STEPS_VERSION,
  }
}
