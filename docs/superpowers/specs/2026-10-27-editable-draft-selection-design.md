# Editable draft selection

## Problem

The first tap currently commits a draft card and disables every choice. Riders need to change their choice while considering an offer.

## Goals

- Keep the selected card editable until the timer expires or Ready is tapped.
- Commit exactly one card: the latest selection, or the first offer if no selection was made.
- Lock immediately on Ready, retaining the existing transition of at most five seconds.
- Keep the hand preview in sync with the pending selection, including duplicate counts.
- Keep previous cards intact when changing a selection, including consumed cards.

## Non-goals

Changing offers, card effects, draft duration, or trainer transition timing.

## Design

Store the pending selection in the draft phase's existing `picked` field. Add `locked` to that phase, initially false. Picking changes only `picked`; committed `cards` stay unchanged. Ready adds the selected card once and sets `locked`, even within the final five seconds. Expiry adds the pending selection (or first offer) only if Ready has not already committed it. Locked selections reject further picks and Ready actions.

The panel receives `locked`, enables choices while unlocked, and includes the pending selection in its hand preview until committed. Ready becomes disabled after locking. A natural countdown remains editable through its final seconds.

## Rejected alternatives

- Inferring lock from time remaining: this would prevent changes in the final five seconds without Ready.
- Replacing a provisional entry in committed cards: this conflates a pending choice with the cards actually owned, especially when ending a run mid-draft.
