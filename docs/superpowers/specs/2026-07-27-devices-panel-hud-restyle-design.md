# wattsUp — DevicesPanel HUD Restyle (Design)

**Date:** 2026-07-27  
**Status:** Approved  
**Scope:** Restyle `DevicesPanel` and Settings to match home / `/ride` HUD language; embed the same panel compactly in `ConnectTrainerModal`.

## Goal

Bring trainer pairing UI into visual parity with the homescreen and ride HUD so Devices no longer reads as legacy Expo template chrome (blue `#007AFF`, `ThemedText` / `ThemedView`, Parallax Settings). Settings becomes a devices-first HUD surface. The connect-before-ride modal reuses the same panel without a duplicate title.

## Non-Goals

- No new shared HUD primitive library (`HudTile`, `HudPrimaryButton`, etc.)
- No Profile screen restyle
- No change to `useTrainer` behavior (scan / connect / disconnect / forget / status)
- No ConnectTrainerModal flow or copy changes beyond passing `compact`
- No HR pairing beyond the existing “Coming soon” placeholder
- No new Settings preferences or account features

## Decisions

| Topic | Choice |
|---|---|
| Depth | Structural rematch to ride patterns (tiles, status dot, yellow CTAs), not token-only paint |
| Settings framing | Devices-first (“Your gear”); Profile + Sign Out secondary |
| Settings chrome | Drop ParallaxScrollView; dark `HUD.bg` page + `HudCard` |
| Dual use | One shared `DevicesPanel`; `compact` omits panel title when modal already titles the sheet |
| Destructive actions | Forget + Sign Out as muted mono text links, not red blocks |
| Visual system | Existing `HUD` / `HUD_MONO` from `constants/hud.ts` |

## Visual language

Reuse the ride / home palette and type roles:

| Role | Token / treatment |
|---|---|
| Page background | `HUD.bg` |
| Card shell | `HudCard` (Settings); modal keeps existing sheet (`HUD.cardTop` + hairline) |
| Accent / primary CTA | `HUD.accent` fill, `HUD.ink` label; 16px radius; ~56px height for full-width primary |
| Labels / status / links | `HUD_MONO` (SpaceMono), uppercase, letter-spaced |
| Titles / device names | Bold sans, `HUD.text` |
| Secondary surfaces | `HUD.surface` + `HUD.hairline` border, 16px radius |
| Secondary buttons | Hairline border, muted fill (`rgba(255,255,255,0.05)`) |
| Errors / bad status | `HUD.over` |
| Status colors | Same as ride `statusColor`: connected → `#4ADE80`; scanning/connecting → `HUD.accent`; everything else → `HUD.over` |

Remove all uses of `ThemedText`, `ThemedView`, and `#007AFF` from touched files.

## DevicesPanel

### API

```ts
type DevicesPanelProps = {
  /** When true, omit the "Devices" title (parent already provides context). */
  compact?: boolean;
};
```

Default `compact={false}` for Settings. Modal passes `compact`.

### Layout (top → bottom)

1. **Header row** (hidden title when `compact`) — mono “Devices” + status label with colored status dot (ride pattern).
2. **Error** — mono line in `HUD.over` when `errorMessage` is set.
3. **Connected tile** — surface + hairline; connected device name; Disconnect (secondary button) + Forget (muted mono link).
4. **Empty state** — muted “No trainer connected” when no `connectedDevice`.
5. **Primary CTA row** — full-width yellow “Scan for trainers” or “Stop scan”; `ActivityIndicator` tinted `HUD.accent` when busy.
6. **Device list** — hairline rows; name + RSSI meta; Connect control (accent or compact primary).
7. **Heart Rate placeholder** — same row chrome, muted “Coming soon”, no action, reduced emphasis.

Unsupported / web: same copy as today, restyled into the HUD card language (no blue card).

Behavior and `useTrainer` wiring stay unchanged. Cleanup `stopScan` on unmount stays.

## Settings (devices-first)

Replace `app/(tabs)/settings.tsx` Parallax + blue profile row with:

```
View (HUD.bg + safe area)
  └─ HudCard
       ├─ kicker: SETTINGS (mono)
       ├─ title: Your gear
       ├─ DevicesPanel            ← primary content
       ├─ Profile row/pill        → router.push('/profile')
       └─ Sign Out                ← centered muted mono link
```

- **Profile:** hairline pill or row; mono label; navigates to existing `/profile`.
- **Sign Out:** same auth `signOut` behavior; presentation matches ride “End ride” link energy (not a red block). Confirm via existing Alert only if already present — do not add new confirm UX unless already there.

No other Settings sections in this pass.

## ConnectTrainerModal

Keep existing backdrop, sheet, kicker (“Before you ride”), title (“Connect your trainer”), Cancel link.

Change: `<DevicesPanel compact />` so the panel does not render a second “Devices” heading.

## Architecture

```
Settings (/settings)                    ConnectTrainerModal
        │                                        │
        ▼                                        ▼
   HudCard page                          existing HUD sheet
        │                                        │
        └──────────► DevicesPanel ◄──────────────┘
                     (compact=false)         (compact=true)
                            │
                            ▼
                       useTrainer
```

### Modules

| Piece | Responsibility |
|---|---|
| `components/devices/DevicesPanel.tsx` | HUD restyle; optional `compact`; all pairing UI |
| `app/(tabs)/settings.tsx` | Devices-first HUD page; Profile + Sign Out chrome |
| `components/devices/ConnectTrainerModal.tsx` | Pass `compact`; no other visual redesign |

## Edge cases

| Case | Handling |
|---|---|
| Web / unsupported BLE | Restyled unsupported message; no scan UI |
| Scanning / connecting | Status accent + spinner; primary becomes Stop scan while scanning; Connect disabled while busy or already connected |
| Error from trainer | Mono `HUD.over` line; panel remains interactive |
| Modal + Settings both mounted | Unchanged; both use same hook/store; `compact` is presentation-only |
| Heart Rate row | Visual placeholder only |

## Testing

- Update any snapshots / text queries if Settings or DevicesPanel copy/structure changes break existing tests.
- `ConnectTrainerModal` test already mocks `DevicesPanel`; ensure `compact` does not require test changes beyond prop if asserted.
- Manual: Settings looks like home/ride; modal scan/connect still works; Sign Out and Profile still navigate/act correctly.

## Success criteria

1. DevicesPanel visually matches home / ride (palette, mono labels, yellow primary, surface tiles, status dot).
2. Settings is a dark HudCard, devices-first screen — not Parallax/blue template.
3. Modal embeds the same panel without a duplicate “Devices” title.
4. Trainer connect behavior unchanged.
