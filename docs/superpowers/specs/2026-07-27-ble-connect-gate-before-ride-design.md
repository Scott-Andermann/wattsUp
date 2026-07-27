# wattsUp — BLE Connect Gate Before Ride (Design)

**Date:** 2026-07-27  
**Status:** Approved  
**Scope:** Block navigation to `/ride` until a trainer is connected; show an in-screen connect modal on the launcher screen.

## Goal

When the rider tries to start a ride (or FTP test), require an active BLE trainer connection first. If disconnected, open a connection modal on the current screen so they can pair without navigating to Settings. On successful connect, automatically continue to `/ride` with the intended params. Cancel leaves them where they were.

## Non-Goals

- No “continue without trainer” / skip path
- No new Expo Router connect route
- No change to Settings → Devices pairing flow (still the full inline panel)
- No change to mid-ride reconnect / auto-connect behavior on `/ride`
- No HR strap pairing in this modal

## Decisions

| Topic | Choice |
|---|---|
| When to check | Before navigating to `/ride` (block on launcher) |
| If disconnected | In-screen connect modal; stay on current screen |
| If already connected | Immediate `router.push('/ride', params)` — no modal flash |
| After connect success | Auto-navigate to `/ride` with pending params |
| Dismiss without connect | Cancel closes modal; clear pending params; stay put |
| Skip / ride without trainer | Not allowed |
| Entry points | Every path that opens `/ride` (Home Start ride + FTP test today; future launchers reuse the same gate) |
| Connect UI body | Reuse existing `DevicesPanel` inside the modal |
| Connection check | `useTrainer().status === 'connected'` |

## Behavior

Any UI that would open `/ride` goes through a shared gate instead of calling `router.push` directly:

1. Caller invokes `requestRide(params)`.
2. If `status === 'connected'` → push `/ride` with `params` immediately.
3. If not → open the connect modal and stash `params` as pending.
4. While the modal is open and `status` becomes `'connected'` → close modal, push `/ride` with pending params, clear pending state (navigate once).
5. On cancel / dismiss → close modal, clear pending params, do not navigate.

## Architecture

```
Home (Start ride / FTP test)
        │
        ▼
useStartRideGate
  - requestRide(params)
  - modalVisible + pendingParams
  - on connected while open → router.push + clear
        │
        ├── connected? → router.push('/ride', params)
        │
        └── else → ConnectTrainerModal
                      │
                      ▼
                 DevicesPanel  (existing scan/connect UI)
                      │
                      ▼
                 useTrainer / SensorRegistry
```

### Modules

| Piece | Responsibility |
|---|---|
| `hooks/useStartRideGate.ts` (name flexible) | Pending params, modal open state, `requestRide` / `cancel`, auto-navigate effect when connected while open |
| `components/devices/ConnectTrainerModal.tsx` | In-screen overlay (dimmed backdrop); title; Cancel; embeds `DevicesPanel` |
| `app/(tabs)/index.tsx` | Replace both `/ride` pushes with `requestRide`; render modal |

Settings continues to render `DevicesPanel` inline. No new stack route.

## Edge cases

| Case | Handling |
|---|---|
| Already connected on tap | Immediate push; no modal |
| Connect fails / BT off / permission denied | Modal stays open; `DevicesPanel` shows existing status/error; user cancels or retries |
| Successful connect | Stop scan via panel unmount cleanup; navigate once with pending params |
| Rapid double-tap Start | Single pending request / one modal; do not stack navigations |
| Web / unsupported BLE | Modal can open with panel’s existing unsupported message; hard gate still blocks `/ride` until `status === 'connected'` (unreachable on web) |

## Testing

**Hook unit tests (primary):**

- Disconnected → `requestRide` opens modal and stores params; does not navigate
- Connected → `requestRide` navigates immediately with params; modal stays closed
- Connect while modal open → navigates once with stored params and clears pending
- Cancel → closes modal, clears pending, does not navigate

**Optional:** light modal test that Cancel invokes `onCancel`. Prefer hook-level coverage if that matches existing patterns.

## Out of scope / follow-ups

- Just Ride / free-ride launchers should call the same gate when those screens gain a Start action
- Extracting a slimmer “connect-only” panel from `DevicesPanel` if the Settings card chrome feels wrong in a modal (not required for v1 if the panel fits)
