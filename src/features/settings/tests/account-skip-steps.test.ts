// The account's skip steps are brought up once: the untouched old 30/10 becomes 15 back / 10 forward, any other pair
// stays, and the marker keeps a pair chosen later. Devices and the Lumio server are simulated as account-sync and the
// server's store do it. Run: pnpm test:settings
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SKIP_STEPS_VERSION, skipStepsUpgrade, type SkipSteps } from '../account-skip-steps.ts'

const DEFAULTS: SkipSteps = { skipForwardSeconds: 10, skipBackSeconds: 15 }
type Settings = Record<string, unknown>

/** The server's store: a PATCH merges (null removes a key), GET returns the whole copy and when it was saved. */
function server(initial?: Settings) {
  let data: Settings = { ...initial }
  let updated = initial ? 1 : 0
  return {
    get: () => ({ data: { ...data }, updated }),
    patch(patch: Settings) {
      data = { ...data }
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete data[key]
        else data[key] = value
      }
      updated++
    },
    get data() {
      return data
    },
  }
}

/** A current device connecting (account-sync + applyAccountSettings): its local copy is already migrated. */
function connect(account: ReturnType<typeof server>, local: Settings = { ...DEFAULTS, skipStepsVersion: SKIP_STEPS_VERSION }) {
  const { data, updated } = account.get()
  if (updated === 0) {
    // Never saved for this account: this device's choices become the account's.
    account.patch(local)
    return local
  }
  const upgrade = skipStepsUpgrade(data, DEFAULTS)
  const next = { ...local, ...data, ...upgrade }
  if (upgrade) account.patch(upgrade)
  return next
}

/** A 0.1.29 client: knows no marker, sends only what it changes. */
function oldClientChanges(account: ReturnType<typeof server>, patch: Settings) {
  account.patch(patch)
}

const steps = (settings: Settings) => [settings.skipBackSeconds, settings.skipForwardSeconds]

test('an account with the untouched 30/10 and no marker gets the new steps once, and the marker', () => {
  const account = server({ skipForwardSeconds: 30, skipBackSeconds: 10, subtitleSize: 'large' })
  const device = connect(account)
  assert.deepEqual(steps(device), [15, 10])
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
  assert.deepEqual(steps(account.data), [15, 10])
  // Other settings are untouched.
  assert.equal(account.data.subtitleSize, 'large')
})

test('30/10 with the marker was chosen: it stays', () => {
  const account = server({ skipForwardSeconds: 30, skipBackSeconds: 10, skipStepsVersion: SKIP_STEPS_VERSION })
  assert.equal(skipStepsUpgrade(account.data, DEFAULTS), null)
  assert.deepEqual(steps(connect(account)), [10, 30])
  assert.deepEqual(steps(account.data), [10, 30])
})

test('another pair without the marker (15 forward / 10 back) stays and only gets the marker', () => {
  const account = server({ skipForwardSeconds: 15, skipBackSeconds: 10 })
  assert.deepEqual(skipStepsUpgrade(account.data, DEFAULTS), { skipStepsVersion: SKIP_STEPS_VERSION })
  assert.deepEqual(steps(connect(account)), [10, 15])
  assert.deepEqual(steps(account.data), [10, 15])
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
})

test('no account copy yet: the device uploads its own, with the marker', () => {
  const account = server()
  const device = connect(account)
  assert.deepEqual(steps(device), [15, 10])
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
  // The next device takes it over unchanged.
  assert.equal(skipStepsUpgrade(account.data, DEFAULTS), null)
})

test('an account copy without skip steps at all only gets the marker', () => {
  const account = server({ subtitleSize: 'large' })
  assert.deepEqual(skipStepsUpgrade(account.data, DEFAULTS), { skipStepsVersion: SKIP_STEPS_VERSION })
})

test('two devices one after the other: the first upgrades, the second takes it over without upgrading again', () => {
  const account = server({ skipForwardSeconds: 30, skipBackSeconds: 10 })
  let patches = 0
  const counted = { ...account, get: account.get, patch: (patch: Settings) => (patches++, account.patch(patch)) }
  connect(counted as typeof account)
  assert.equal(patches, 1)
  const second = connect(counted as typeof account)
  assert.equal(patches, 1)
  assert.deepEqual(steps(second), [15, 10])
  // The user then chooses 30/10 on the second device: the first keeps it on its next connect.
  account.patch({ skipForwardSeconds: 30, skipBackSeconds: 10 })
  assert.deepEqual(steps(connect(account)), [10, 30])
})

test('an old client writing settings back keeps the marker and brings no 30/10 back', () => {
  const account = server({ skipForwardSeconds: 30, skipBackSeconds: 10 })
  connect(account)
  // The 0.1.29 client changes other settings: only those keys go up, the marker stays.
  oldClientChanges(account, { subtitleSize: 'small' })
  oldClientChanges(account, { playbackRate: 1.25 })
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
  assert.deepEqual(steps(account.data), [15, 10])
  // The new device reconnects again and again: no upgrade, no loop.
  for (let i = 0; i < 3; i++) assert.deepEqual(steps(connect(account)), [15, 10])
  // The old client sets 30/10 on purpose: it stays, since the marker is there.
  oldClientChanges(account, { skipForwardSeconds: 30, skipBackSeconds: 10 })
  assert.deepEqual(steps(connect(account)), [10, 30])
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
})

test('a marker removed (null) is set again once, without touching a chosen pair other than 30/10', () => {
  const account = server({ skipForwardSeconds: 20, skipBackSeconds: 5, skipStepsVersion: SKIP_STEPS_VERSION })
  account.patch({ skipStepsVersion: null })
  assert.deepEqual(steps(connect(account)), [5, 20])
  assert.equal(account.data.skipStepsVersion, SKIP_STEPS_VERSION)
})
