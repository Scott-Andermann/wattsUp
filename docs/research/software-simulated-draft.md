# Software-simulated draft (without cw)

Research for [issue #22](https://github.com/Scott-Andermann/wattsUp/issues/22). Complements
[`ftms-trainer-response.md`](./ftms-trainer-response.md) (measured actuation on a KICKR CORE)
and [`ftms-simulation-mode.md`](./ftms-simulation-mode.md) (what FTMS specifies). This file
answers how shelter can be *felt* through the brake now that decision 7's `cw` path is dead on
this hardware.

Confidence labels match the sibling docs:

- **Specified** — Bluetooth SIG FTMS (or another primary specification).
- **Vendor-documented** — stated by a trainer manufacturer.
- **Observed** — consistent across independent open-source clients / captures, not authoritative.
- **Measured** — from a ride logged in this repo (`ftms-trainer-response.md`).
- **Calculated** — arithmetic on this repo's road model (`game/coursePhysics.ts`).
- **Unknown** — not specified and not measured here.

---

## Summary — practical implications for the racing design

1. **Felt draft should use a speed-scaled grade offset on the actuator we know works, not
   `cw`.** Grade writes are live on the KICKR CORE (**Measured**, coast-down control leg and
   grade-latency phases). `cw` is not (**Measured**, #18). A shelter fraction that saves
   ~30–40 % of aero power at 40 km/h is ~82–110 W in the model (**Calculated**); the
   equivalent grade relief is only **~0.8–1.1 %** at that speed — well inside the linear region
   used for corner spikes and small beside an 8–10 % brake.

2. **Scale the grade offset with \(v^2\)** so climb feel matches aero physics. Decision 5
   already rejected a *fixed* grade offset because one tuned at crit is too strong on a ramp.
   Matching aero watts requires \(\Delta g \propto v^2\): ~0.95 % at 40 km/h for 35 % aero
   shelter, ~0.24 % at 20 km/h (**Calculated**). A fixed −1 % would save ~100 W at crit but
   ~50 W on a climb — the opposite of real drafting.

3. **Keep shelter in the model as a drag / `cw` fraction; write only grade (plus pinned
   `crr`/`cw`) to the trainer.** Gap curve, HUD, bots, and `advanceVirtualSpeed` stay on one
   kernel (decision 2 / #11). The wire no longer carries a drafted `cw`. Written grade =
   terrain + predictive brake spike + draft \(\Delta g(v,\text{shelter})\).

4. **Compose additively with the ~1.7 s lead spike; give spike writes priority; dead-band the
   draft term.** Draft \(\Delta g\) is ~10 % of an 8–10 % spike at crit, so composition is
   numerically safe. Actuation latency (**Measured**: ~1.66 s write→watts, ~2.25 s write→legs)
   applies to draft grade changes too — smooth / hysteresis the offset rather than chasing the
   gap curve tick-by-tick. Share the 4 Hz write budget; suppress byte-identical payloads.

5. **Design for "`cw` ignored" as the default.** There is no FTMS capability bit for `cw`
   (**Specified**, FTMS §4.3 / §4.16.2.18). Do not branch the slice on a future probe. A second
   trainer that honours `cw` would be a later optional fast path, not a reason to resurrect
   decision 7 on this KICKR.

6. **Reject `crr`, ERG, model-only-as-sole-feel, and unmeasured Wahoo 0x45 for the slice.**
   Details below. Hybrid (model always + grade write above a perceptibility dead-band) is the
   practical packaging of (1)–(4).

7. **Scale the written draft term by a tuned gain κ; do not ship pure physics.** #24 measured
   0.75 % as the lowest clearly perceptible grade step and 0.5 % as threshold
   (**Measured**, [`draft-grade-perceptibility.md`](./draft-grade-perceptibility.md)). At κ=1
   the full shelter range at 40 km/h is ~0.95 % — about **one** just-noticeable step — and
   nothing at all below ~33 km/h, so physics-faithful draft is a binary rather than a gradient.
   Write \(\kappa\cdot\Delta g_\text{draft}\) with κ ≈ 1.5–2.0, clamped at ~2 %; keep the model
   half at κ=1 so gap, HUD, bots and virtual speed stay on the one kernel.

---

## Background (why cw is dead here)

Decision 7 ([issue #5](https://github.com/Scott-Andermann/wattsUp/issues/5)) drafted by
modulating `cw` in both `advanceVirtualSpeed` and the FTMS 0x11 write so shelter was felt in
the legs. That path required the trainer to compute an aerodynamic drag term from the `cw`
field.

What is known:

| Claim | Confidence | Source |
|---|---|---|
| FTMS 0x11 carries wind, grade, `crr`, `cw`; server "shall use" the parameters | Specified | FTMS v1.0 §4.16.2.18 |
| No capability bit / range characteristic for whether `cw` affects resistance | Specified | FTMS §4.3 feature bit 13 covers the whole opcode only ([`ftms-simulation-mode.md`](./ftms-simulation-mode.md) §2) |
| On KICKR CORE, open vs draft coasts at `cw` 0.40 / 0.26 are identical (band time and bins); grade control bends the coast | Measured | [`ftms-trainer-response.md`](./ftms-trainer-response.md) coast-down (#18) |
| Grade onset ~1.66 s to watts / ~2.25 s to legs; ~1.7 s lead required for corner spikes | Measured | same file, gradeLatency / design notes |
| Zwift pins `cw`/`crr` and varies only grade | Observed | packet captures cited in [`ftms-simulation-mode.md`](./ftms-simulation-mode.md) §2 |
| Decision 7 does not survive on this hardware | Measured + map | #18 close; #5 decision 7 "AT RISK" note; #11 comment |

Decision 5 already named the fallback if #18 came back negative: **a grade offset**, rejected
during charting only because a fixed offset fails across speed — and called for the drafting
ticket to *solve* that scaling problem rather than avoid it. This research is that answer.

**Non-goal (explicit):** resurrecting decision 7 on this KICKR — modulating written `cw` so
the trainer renders shelter. That actuator was measured dead here. Do not re-run the coast-down
to reopen it (#22 out of scope).

---

## Actuator inventory (what we can write / know works)

From FTMS 0x11 ([`services/ble/ftmsControl.ts`](../../services/ble/ftmsControl.ts);
FTMS §4.16.2.18) and sibling research:

| Field / mode | Encoding | Works on KICKR CORE? | Notes |
|---|---|---|---|
| **Grade** | SINT16 ×0.01 % | **Yes — Measured** | Control coast at 6 % bends decay; latency phases answer timing |
| **`cw`** | UINT8 ×0.01 kg/m | **No — Measured** | Decision 7 dead |
| **`crr`** | UINT8 ×0.0001 | **Unknown** | Same opcode; never isolated on this trainer. FortiusANT notes some Tacx paths re-express `crr` as grade ([`ftms-simulation-mode.md`](./ftms-simulation-mode.md) §4) |
| **Wind speed** | SINT16 ×0.001 m/s | **Unknown** | Spec field; FE-C drag uses \((v+w)\); not probed in #18 |
| **ERG / target power** | opcode 0x05 | Leaves simulation mode | Wrong architecture for grade racing |
| **Wahoo `setSimWindResistance` 0x45** | proprietary, `cw` ×1000 | **Unknown on this unit** | Vendor path exists in open clients ([`ftms-simulation-mode.md`](./ftms-simulation-mode.md) §6); FTMS `cw` already ignored on the same KICKR — do not assume 0x45 is live without a measurement |
| **ANT+ FE-C drafting factor** | Data Page 50 | Unavailable on iOS BLE path | Purpose-built draft field; not in FTMS |

Model side (always available, no trainer):
[`game/coursePhysics.ts`](../../game/coursePhysics.ts) — flat road terms
\(F_\text{drag} = \tfrac12\,c_w\,v^2\), \(F_\text{roll} = m g\,c_{rr}\cos\theta\),
\(F_\text{grav} = m g\sin\theta\), with `SIM_CW_KG_PER_M = 0.4`, `SIM_CRR = 0.004`. There is
not yet a `cwKgPerM` parameter on main; decision 7 still planned to add one.

---

## Physics sizing (crit vs climb)

Assumptions for the tables (**Calculated** unless noted): mass \(m = 85 + 8 = 93\,\mathrm{kg}\)
(coast-down rider mass 85 kg + `BIKE_MASS_KG`); \(c_w = 0.4\,\mathrm{kg/m}\);
\(g = 9.80665\,\mathrm{m/s^2}\); power to overcome a force \(P = F\cdot v\); grade angle
\(\theta = \operatorname{atan}(\mathrm{gradePct}/100)\) as in `advanceVirtualSpeed`.

Aero power \(P_\text{aero} = \tfrac12\,c_w\,v^3\):

| Speed | \(P_\text{aero}\) | 30 % shelter | 35 % | 40 % |
|---|---|---|---|---|
| 40 km/h | 274 W | **82 W** | **96 W** | **110 W** |
| 20 km/h | 34 W | 10 W | 12 W | 14 W |

Rolling at flat, \(c_{rr}=0.004\): 41 W at 40 km/h, 20 W at 20 km/h — so **zeroing `crr`
cannot buy a full 30–40 % aero shelter at crit** (max save ~41 W vs ~82–110 W needed).

Grade delta that removes the same watts (negative grade = shelter):

| Shelter | \(\Delta g\) @ 40 km/h | \(\Delta g\) @ 20 km/h |
|---|---|---|
| 30 % aero | **−0.81 %** | −0.20 % |
| 35 % aero | **−0.95 %** | −0.24 % |
| 40 % aero | **−1.08 %** | −0.27 % |

Closed form for small grades matching fraction \(f\) of aero:
\(\Delta g\% \approx f\cdot 50\cdot c_w\cdot v^2 / (m g)\) — i.e. **\(\propto v^2\)**.

Fixed −1.0 % (the trap decision 5 warned about):

| Speed | Watts relieved by −1 % |
|---|---|
| 40 km/h | ~101 W (≈ 37 % aero — fine) |
| 20 km/h | ~51 W (≈ **150 %** of aero — far too strong) |

Corner spike context (**Measured** / design constraint from #5 / #7): spike ~**8–10 % over
baseline**. At 40 km/h that is ~800–1000 W of retarding power from gravity alone — two orders
above draft relief. Draft \(\Delta g\) is ~**0.1×** the spike step. Lead term ~**1.7 s** is
about the grade actuator, not about `cw`.

---

## Candidate evaluation

### 1. Speed differential in the model only (no trainer write)

**Mechanism.** Reduce effective drag (or raise net accel) inside `advanceVirtualSpeed` from the
#11 shelter fraction; leave 0x11 grade/`cw`/`crr` as today for terrain. Gap / HUD move; legs
do not.

**Magnitude.** Full model effect at crit: ~82–110 W less cost to hold speed (**Calculated**).
Felt resistance: **none** through the brake.

**Composition with grade spike.** Orthogonal — spike writes unchanged. Single-kernel physics
for bots/player preserved.

**Verdict: keep as the model half; reject as the sole feel solution** if the slice still wants
"shelter through the legs" (decision 7's original bar, #5 destination). Acceptable only if the
map explicitly downgrades drafting to a visual/gap mechanic — #5 flagged that as a destination
change, not a silent fallback.

### 2. Negative / reduced grade while sheltered

**Mechanism.** Write
\(\mathrm{grade}_\text{wire} = \mathrm{grade}_\text{terrain} + \Delta g_\text{brake} + \Delta g_\text{draft}(v, s)\)
with \(\Delta g_\text{draft} \le 0\) from shelter \(s\in[0,1]\). Prefer
\(\Delta g_\text{draft} = -s\cdot f_\max\cdot 50\cdot c_w\cdot v^2/(m g)\) (or clamp to the
#11 max shelter × capture) so climb behaviour tracks aero. Pin wire `cw`/`crr` to
`SIM_CW_KG_PER_M` / `SIM_CRR` (Zwift-like constants — **Observed** practice).

**Magnitude.** At 40 km/h and \(s\cdot f_\max = 0.35\): **~0.95 % / ~96 W**. At 20 km/h:
**~0.24 % / ~12 W**. Perceptible as sustained load at crit (**Calculated** watts are large;
**Unknown** whether the trainer dead-bands sub-percent steps — follow-on ride). On an 8 %
ramp the draft term is a small trim on a large climb, which matches real aero vanishing.

**Composition with grade spike.** Additive on one field. Spike dominates. Risks: (a) shared
write rate / lead-term machinery — draft chatter must not starve spike enter/release;
(b) ~1.7 s latency means gap-driven \(\Delta g\) must be low-passed or the legs lag the HUD;
(c) release jitter on the spike (**Measured** spread) already hurts exit sprints — draft
should not amplify grade write traffic in the braking window. Mitigations: dead-band
(**0.5 % ≈ 50 W at 40 km/h** — **Measured**, #24; the ~0.2–0.3 % originally guessed here is
below the bottom of the ladder and would spend write budget on imperceptible changes),
quantize to 0.25 %, suppress identical payloads, **priority to spike**, optionally force
\(\Delta g_\text{draft}=0\) while the predictive brake is armed.

**Verdict: keep — primary felt actuator.** This is decision 5's named fallback with the
speed-scaling problem solved.

### 3. `crr` modulation

**Mechanism.** Lower `crr` on 0x11 while sheltered.

**Magnitude.** Floor is 0 (**Specified** UINT8). Max save at 40 km/h ≈ **41 W** — only ~half
of a 35 % aero shelter. At 20 km/h max save ≈ 20 W (enough for aero there, useless as the
crit actuator). Honouring is **Unknown** on this trainer.

**Composition.** Same opcode as grade; still couples to write budget. Does not remove the need
for a grade path for the missing watts.

**Verdict: reject** for felt draft on this hardware — insufficient headroom even if honoured,
and unmeasured.

### 4. ERG / target-power offset

**Mechanism.** Leave sim mode; lower target watts while drafted.

**Magnitude.** Arbitrary in watts, but fights rider input and course/grade semantics.

**Composition.** Mode switch vs spike-in-sim is hostile; Wahoo clients already pad ERG writes
(~2 s — **Observed**, incyclist) worse than sim write cadence.

**Verdict: reject.** Leaves the race architecture's simulation-grade path.

### 5. Hybrid — model shelter + coarse grade write above threshold

**Mechanism.** Always apply shelter in `advanceVirtualSpeed` (and bots/HUD from #11). Write
\(\Delta g_\text{draft}\) only when \(|\Delta g|\) exceeds a dead-band (and/or when
\(v\) is high enough that aero matters). Below threshold: model + HUD only.

**Magnitude.** Same as (2) when writing; silent when not.

**Composition.** Best packaging of (1)+(2): protects the 4 Hz / lead-term spike channel from
high-frequency draft updates at low speed where grade relief is sub-perceptual anyway
(~0.24 % at 20 km/h).

**Verdict: keep — recommended packaging.**

### 6. Other actuators from primary sources

**Wind speed (negative / tailwind) on 0x11.** FE-C-style drag \(\propto (v+w)|v+w|\) can save
~90 W at 40 km/h with \(w \approx -2\,\mathrm{m/s}\) (**Calculated** on our \(c_w\)). Same
problem as `cw`: **Unknown** whether this trainer applies it; #18 did not probe wind; nobody
varies it in Zwift captures (**Observed**). Reject for the slice without a probe; do not treat
as safer than grade.

**Wahoo proprietary 0x45 (`setSimWindResistance`).** Finer `cw`, independent of grade
(**Vendor-documented** via open opcode tables in [`ftms-simulation-mode.md`](./ftms-simulation-mode.md)
§6). Honest reading: a dedicated opcode is circumstantial evidence *some* Wahoo firmware cares
about wind resistance, but **this KICKR already ignores FTMS `cw`**. Shipping the slice on
0x45 would be inventing an unmeasured capability and going Wahoo-first. **Defer** — optional
follow-on measurement, not the default path. Explicitly **not** a resurrection of decision 7
on FTMS `cw`.

**Resistance level 0x04 / virtual gear hacks.** Mode exits or vendor-specific; rejected for the
same architectural reasons as ERG.

**ANT+ drafting factor.** Correct semantic; unavailable on our iOS BLE stack. Non-goal.

---

## Recommended technique

**Hybrid with speed-scaled grade offset; `cw` pinned on the wire.**

1. **Model (player + bots):** shelter fraction from the #11 gap curve × drafting capture →
   reduce drag in `advanceVirtualSpeed` (add `cwKgPerM` or an equivalent multiplier; default
   `SIM_CW_KG_PER_M` for course rides). HUD / draft indicator read this definition — unchanged
   from #11's ownership of "how much shelter exists".

2. **Trainer write:** `setSimulationParameters` with constant `cw`/`crr`/`wind=0`, and
   \[
   \mathrm{grade}_\text{wire}
   = \mathrm{grade}_\text{terrain}
   + \Delta g_\text{spike}(\text{lead-armed})
   + \operatorname{clamp}\!\big(\kappa\cdot\Delta g_\text{draft}(v, s),\,-2\%,\,0\big)
   \]
   where \(\Delta g_\text{draft}\) matches model aero savings via \(\propto v^2\), κ ≈ 1.5–2.0
   is the feel gain (**not** applied to the model half — see #24), dead-banded at 0.5 % and
   rate-limited, spike-priority. Low-pass it: #24 measured ~3 s to recognition with no
   dependence on step size, so draft reads as ambient load, never as an event.

3. **Do not** write drafted `cw`. Do not probe for `cw` support at runtime (impossible per
   FTMS). Assume ignored.

4. **Tuning target for the slice:** pick max model shelter in the 30–40 % aero band (#11);
   size \(\Delta g\) from the equations above at the rider's virtual speed (or trainer-reported
   speed if intentionally matching flywheel feel — flywheel-derived speed was **Measured** on
   this KICKR). Prefer virtual speed for single-kernel consistency (decision 2).

This is the simplest path that (a) uses a measured-good actuator, (b) keeps decision 2's one
physics kernel, (c) answers decision 5's speed-scaling objection, and (d) leaves decision 7
buried on this hardware.

---

## Answers to Settle

1. **Which technique produces perceptible shelter at ~40 km/h and still behaves on a ramp?**
   Speed-scaled **grade offset** (hybrid-packaged): ~0.8–1.1 % relief ≈ 80–110 W at 40 km/h;
   ~0.2–0.3 % ≈ 10–14 W at 20 km/h when matched to 30–40 % aero. Model drag reduction always
   runs so gap/bots stay honest when the write is dead-banded.

2. **Composition with the predictive grade spike (~1.66 s / ~2.25 s; ~1.7 s lead)?**
   Same grade channel, additive. Draft term ≪ spike. Share write budget at ≤4 Hz; suppress
   duplicates; priority to spike enter/release; low-pass draft \(\Delta g\) so ~1.7 s
   actuation does not fight a twitchy gap curve; optional zero draft offset while brake is
   armed.

3. **Written value vs #11 gap curve?**
   - **Model / HUD / gap:** drafted shelter (effective drag / `cw` fraction) — #11 still owns
     the curve; replace "write drafted `cw`" with "derive \(\Delta g\) from the same
     shelter".
   - **Trainer wire:** **raw (pinned) `cw`**, **raw `crr`**, **composed grade**
     (terrain + spike + draft \(\Delta g\)). Not a separate BLE channel — one 0x11 payload.
   - Interaction: #11's assumption that written `cw` is drafted is **void on this hardware**;
     rebind "felt shelter" to grade. Gap definition does not need `cw` on the wire.

4. **No second trainer measured — default or capability branch?**
   **Default: `cw` ignored.** No runtime capability probe exists (**Specified**). Do not
   design a dual path for the slice. A future motor-braked measurement may reopen an optional
   `cw` write for *other* hardware; that must not revive decision 7 on this KICKR.

5. **Non-goal: resurrecting decision 7 on this KICKR.**
   Affirmed. No FTMS-`cw` drafting path; no coast-down re-run; no "maybe firmware will care"
   design. Wahoo 0x45 remains an unmeasured vendor aside, not a stealth `cw` revival for the
   slice default.

### Explicit non-goals (ticket + this research)

- Re-running the `cw` coast-down on this KICKR.
- Measuring a second trainer.
- Implementing the chosen technique in app code (research / grilling input only).
- Resurrecting decision 7 (FTMS `cw` modulation for felt draft) on this KICKR.
- Depending on unmeasured actuators (`crr`, wind, Wahoo 0x45) for the vertical slice.

---

## Open questions / follow-on measurements

- ~~**Perceptibility / dead-band of ~0.5–1 % grade steps**~~ — **answered**
  ([#24](https://github.com/Scott-Andermann/wattsUp/issues/24),
  [`draft-grade-perceptibility.md`](./draft-grade-perceptibility.md)): 0.75 % clear, 0.5 % at
  threshold, dead-band 0.5 %. Trainer ramps do **not** smear the steps. Opened a new question in
  their place — the perceptible range is so narrow that pure physics gives a binary, hence the
  κ gain in summary item 7.
- **Value of κ.** 1.5–2.0 is a sizing estimate, not a measurement. Needs a blind feel ride
  against a bot, not another threshold ladder.
- **Whether draft \(\Delta g\) should track virtual speed or Indoor Bike Data speed** when the
  two diverge (flywheel-derived speed **Measured**; virtual speed is the kernel).
- **Spike window policy:** zero vs additive draft during armed brake — feel preference, not
  physics.
- **Optional later:** isolate `crr` or wind on a coast-down-style probe; Wahoo 0x45 on this
  unit — only if a Wahoo-first path is deliberately chosen.
- **#11 grilling** can proceed on the model curve; strike or rewrite the "written `cw` is
  drafted" bullet against this doc.

---

## Sources

In-repo primary:

- [`docs/research/ftms-trainer-response.md`](./ftms-trainer-response.md) — KICKR CORE
  measurements: grade latency, spike strength, write rate, coast-down `cw` not honoured
  ([#18](https://github.com/Scott-Andermann/wattsUp/issues/18), [#6](https://github.com/Scott-Andermann/wattsUp/issues/6)).
- [`docs/research/ftms-simulation-mode.md`](./ftms-simulation-mode.md) — FTMS 0x11 layout,
  capability gap, Zwift constants, Wahoo opcodes, FE-C drafting factor absence, write-rate
  rules ([#7](https://github.com/Scott-Andermann/wattsUp/issues/7)).
- [`game/coursePhysics.ts`](../../game/coursePhysics.ts) — `advanceVirtualSpeed`,
  `SIM_CW_KG_PER_M`, `SIM_CRR`, mass defaults.
- [`services/ble/ftmsControl.ts`](../../services/ble/ftmsControl.ts) —
  `setSimulationParameters` encoding.
- [Issue #22](https://github.com/Scott-Andermann/wattsUp/issues/22) — question, Settle list,
  candidates, out of scope.
- [Issue #5](https://github.com/Scott-Andermann/wattsUp/issues/5) — decisions 2, 4, 7; grade-
  offset fallback note when `cw` dies; ~1.7 s lead amendment from #6.
- [Issue #11](https://github.com/Scott-Andermann/wattsUp/issues/11) — gap curve / shelter
  fraction; written-`cw` assumption; comment noting #18 broke the write half.
- [Issue #18](https://github.com/Scott-Andermann/wattsUp/issues/18) — measurement that killed
  decision 7.
- [`docs/superpowers/specs/2026-08-02-cw-coast-down-probe-design.md`](../superpowers/specs/2026-08-02-cw-coast-down-probe-design.md)
  — coast-down protocol rationale (control vs open/draft).

External primary (via sibling research citations; not re-fetched for this note):

- Bluetooth SIG, *Fitness Machine Service* v1.0, 2017-02-14 — §4.16.2.18, §4.16.3–4, §4.3.
- Tacx FE-C-over-BLE engineer note — 4 Hz recommend (write budget).
- Open implementations cited in `ftms-simulation-mode.md` (FortiusANT `crr`→grade, incyclist
  Wahoo 0x45, Auuki FE-C drafting factor) — used only to bound alternatives, not as evidence
  that this KICKR honours them.
