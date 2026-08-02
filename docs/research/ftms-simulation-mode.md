# FTMS simulation-mode behaviour across trainers

Research for [issue #7](https://github.com/Scott-Andermann/wattsUp/issues/7). Complements the
empirical tickets (#6 grade half, [#18](https://github.com/Scott-Andermann/wattsUp/issues/18)
`cw` coast-down): this document says what is *specified* and what is *commonly implemented*,
so we know whether numbers measured on one trainer generalise. Measured outcomes live in
[`ftms-trainer-response.md`](./ftms-trainer-response.md).

Confidence is stated per finding:

- **Specified** — written in a primary specification. Not negotiable, though a trainer may
  still violate it.
- **Vendor-documented** — stated by the trainer manufacturer.
- **Observed** — consistent across multiple independent open-source implementations or
  packet captures, but not written down by anyone with authority.
- **Unknown** — nobody documents it. Measure it (#6) and assume it does not generalise.

---

## Summary — practical implications for the racing design

1. **`cw` drafting is dead on the hardware we have.** Spec research here correctly flagged that
   FTMS never requires a drag term from `cw` and exposes no capability bit. The coast-down ride
   for [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) then measured it: on a KICKR
   CORE, grade control is live while freewheeling but open vs draft coasts are identical on
   band time and speed bins — **`cw` is not honoured**. Decision 7 does not survive. Design for
   "cw ignored" as the default; felt draft needs another actuator
   ([#22](https://github.com/Scott-Andermann/wattsUp/issues/22)). Do not rebuild decision 7 on
   hope of a second trainer.

2. **Nobody else varies `cw` over FTMS, which is why firmware never saw this path.** Zwift
   sends `cw` as a *constant* 0.51 kg/m and `crr` as a constant 0.004, varying only `grade`.
   That is consistent with a field trainers can ignore without anyone noticing — and with what
   we measured.

3. **Drafting via `cw` scales with the cube of the trainer's *internally computed* speed.** It
   produces a large, obvious effect at race speed and essentially nothing at low speed or on a
   climb. Worse, the speed in that term is the trainer's own idea of road speed (from flywheel
   RPM and wheel circumference), not our `game/coursePhysics.ts` virtual speed. On a
   direct-drive trainer with an unusual gear or a virtual-shifting cog the two can diverge
   badly. Do not assume "25% less `cw`" means "25% less watts to the rider".

4. **Corner braking by grade spike is the safer of the two mechanics**, because grade is the
   one field every trainer demonstrably acts on. But a trainer cannot brake — it can only add
   resistance. The rider decelerates at whatever rate the brake torque can bleed the flywheel,
   which is a per-trainer physical property nobody documents. Expect the *onset* of the spike
   within ~1 s and the *deceleration* to take longer.

5. **Write rate: budget one control-point write per ~250 ms, never more, and never overlap
   two writes.** The spec makes overlapping writes an error, not a queue: a write issued while
   a previous procedure is still in progress is rejected with the ATT error
   `Procedure Already In Progress` and, in the spec's own words, "not queued in the Server".
   Tacx's own developer note recommends 4 Hz. We already use write-with-response
   (`services/ble/TrainerDevice.ts`), which serialises at the ATT layer — keep it, and
   additionally suppress writes whose payload is unchanged.

6. **Both mechanics can hit the "about a second" target on paper, and neither has a documented
   latency figure.** No vendor publishes a command-to-resistance latency. Open-source clients
   bound an FTMS control-point round trip at 800 ms and treat that as generous; the *round
   trip* is not the same as the resistance actually arriving at the rider's legs.
   GoldenCheetah carries the comment "Changing gradient is long on some devices" for a reason.
   This is the number #6 must measure, and it is the one least likely to generalise.

7. **Wahoo offers a strictly better mechanism than FTMS 0x11 for exactly this.** Its
   proprietary control point has separate opcodes for wind resistance (0x45) and grade (0x46),
   so each can be updated alone, and `cw` is carried at ×1000 resolution instead of FTMS's
   ×100 in a uint8. If the racing mode ends up Wahoo-first, that is the path with the most
   headroom. No other vendor offers an equivalent.

---

## 1. Latency between a 0x11 write and an actual resistance change

**Confidence: unknown for the physical response; specified only for the protocol handshake.**

The FTMS specification defines the *procedure*, not its timing. A procedure starts when the
write completes (the server sends the ATT Write Response) and ends when the server indicates
the control point with a Response Code (§4.16.4). There is no stated deadline for either the
indication or for the resistance change itself. There is no maximum-latency requirement
anywhere in the document ([FTMS v1.0, 2017-02-14][ftms], §4.16.2.18, §4.16.4).

The only quantitative anchors available:

- **Incyclist** bounds every FTMS control-point write at `BLE_COMMAND_TIMEOUT = 800 ms` and
  treats a timeout as a failed command ([incyclist/devices `src/ble/consts.ts`, `src/ble/fm/sensor.ts`][incy-consts]).
  That is a client-side patience limit for the *indication*, not a measured latency, but it
  tells us that a healthy trainer answers well inside 800 ms.
- **Zwift Insider** states trainers "combine these parameters to set overall resistance
  multiple times each second" ([Opinion: Let Me Feel the Draft on Zwift][zi-draft]) — i.e. the
  trainer's internal control loop runs faster than 1 Hz. Journalism, not a spec.
- **GoldenCheetah** comments, in the code path that writes gradient, `// Changing gradient is
  long on some devices, filter duplicates`, and de-duplicates gradient writes for that reason
  ([`src/Train/BT40Device.cpp`][gc-bt40]). This is the clearest statement anywhere that the
  latency is device-dependent and can be bad.

**Two distinct latencies get conflated and should be measured separately in #6:**

| | What it is | Rough expectation |
|---|---|---|
| Protocol latency | write → Write Response → Response Code indication | tens to low hundreds of ms; 800 ms is a generous bound |
| Actuation latency | indication → resistance the rider can feel | undocumented; dominated by flywheel inertia and internal ramping |

**Common misconception to avoid:** Wahoo "Race Mode" and Zwift Hub's 10 Hz mode do **not**
reduce command latency. They increase the *trainer→app* power broadcast rate from 1 Hz to
10 Hz. Wahoo's and Zwift Insider's descriptions are explicit that the change is in the
upstream direction only ([Wahoo KICKR Race Mode Released][zi-race]). Nothing in Race Mode
makes a 0x11 write land faster.

---

## 2. Is `cw` honoured, or do trainers substitute an internal constant?

**Load-bearing for drafting. Spec answer (this ticket): required to "use" the parameters, not
required to compute drag from `cw`; unverifiable at runtime. Empirical answer (#18, KICKR
CORE): not honoured.** Control coasts at grade 6 % bend the decay curve; open vs draft at
`cw` 0.40 / 0.26 do not (band-time ratio 0.97, bin decelerations identical 40→20 km/h). See
[`ftms-trainer-response.md`](./ftms-trainer-response.md). The circumstantial evidence below is
kept as research history — it predicted the wrong outcome on the one trainer we measured.

**Confidence: specified (shall use parameters); measured not honoured on one belt-driven
unit; does not generalise without a second trainer.**

### What the spec says

The FTMS specification defines the field and says the server "shall use the parameters values
sent as a Parameter as the new simulation parameters" ([FTMS v1.0][ftms], §4.16.2.18). `Cw`
is a UINT8, unit kilogram per metre, resolution 0.01, at the most-significant end of the
7-byte payload:

```
byte 0    opcode 0x11
byte 1-2  Wind Speed   SINT16  m/s      res 0.001
byte 3-4  Grade        SINT16  %        res 0.01
byte 5    Crr          UINT8   unitless res 0.0001
byte 6    Cw           UINT8   kg/m     res 0.01
```

Note what the spec does **not** provide: there is no capability bit for "honours `cw`". Feature
bit 13 of the Fitness Machine Feature characteristic is `Indoor Bike Simulation Parameters
Supported` — a single bit covering the whole opcode. There is no "Supported Grade Range" or
"Supported Cw Range" characteristic to read (the only Supported-*-Range characteristics are
speed, inclination, resistance level, power and heart rate). **A client cannot discover
whether `cw` does anything, nor what maximum grade the trainer can render.**

### Evidence that trainers do honour it

- **FTMS 0x11 is a transcription of ANT+ FE-C**, which every trainer implemented first. FE-C
  splits the same information across Data Page 50 (Wind Resistance: `cw`, wind speed, drafting
  factor) and Data Page 51 (Track Resistance: grade, `crr`). The full drag equation is part of
  the FE-C resistance model, and trainers implement it there
  ([Auuki `src/ble/fec/messages.js`][auuki-fec]).
- **The author of a from-scratch FTMS trainer emulator** initially parsed only `grade` and was
  corrected by the maintainer of `pycycling`: he had to "implement all those FE-C formulas
  regarding resistance, i.e. take into account the cw, crr, wind speed parts of the simulation
  parameters instead of only nit-picking the grade value. They were all important in order to
  calculate the resulting resistance" ([ftmsemu writeup][ftmsemu]). When he did, flat-road
  resistance dropped from his hand-tuned level 10 to level 2–3 — i.e. the aerodynamic term is
  a large fraction of the total.
- **FortiusANT**, a complete FTMS *server* (it presents a Tacx trainer as an FTMS fitness
  machine), parses `cw` out of byte 6 and feeds it straight into its Gribble power model as
  `p_cdA`, with `DraftingFactor` hard-coded to 1 "since not supplied"
  ([`pythoncode/bleBless.py`, `pythoncode/usbTrainer.py`][fortius]).
- **Wahoo's proprietary control point has a dedicated `setSimWindResistance` opcode (0x45)**
  carrying `cw × 1000`, separate from `setSimMode` (0x43, which carries weight/`crr`/`cw`)
  ([incyclist/devices `src/ble/wahoo/consts.ts` and `src/ble/wahoo/sensor.ts`][incy-wahoo]).
  A vendor does not ship a dedicated opcode for a value it ignores. This is the strongest
  vendor-side evidence we have, and it is Wahoo-specific.
- **Zwift's own trainers take `cw` at higher precision than FTMS offers.** The reverse-
  engineered Zwift Hub protobuf carries `CWax10000` and `Crrx100000` and the annotation reads
  "In zwift this is constant 0.51 (5100)" ([incyclist/devices `protos/zwift_hub.proto`][zwift-proto]).

### Evidence that gives pause

- **Nobody varies it.** Packet captures of Zwift show `windspeed = 0`, `crr = 0x28` (0.0040)
  and `cw = 0x33` (0.51 kg/m) fixed for the whole session, with only `grade` changing
  ([ftmsemu writeup][ftmsemu] — note the writeup labels the two constants the wrong way round;
  the byte order in §4.16.2.18 and the identical hard-coded defaults in SmartSpin2k
  (`{0x11,0,0,0,0,0x28,0x33}`) and qdomyos-zwift (`{0x11,0,0,0,0,0x28,0x19}`) confirm byte 5 is
  `crr` and byte 6 is `cw`). Trainer firmware has therefore never been tested against a `cw`
  that moves several times a minute.
- **A major open-source client ships `cw = 0` to every FTMS trainer and nobody has filed a
  bug.** GoldenCheetah assigns its `double windResistance = 0.6` and `double rollingResistance
  = 0.0033` directly into `quint8` without applying the ×100 / ×10000 scaling, so both
  truncate to zero on the wire ([`src/Train/BT40Device.cpp`][gc-bt40], `setGradient` /
  `sendSimulationParameters`). Either the affected trainers ignore `cw` entirely, or
  GoldenCheetah FTMS users have been riding with no simulated air drag for years without
  noticing. Neither reading is comfortable, and this single data point is the main reason to
  treat "trainers honour `cw`" as *observed* rather than *established*.
- **Trainers cap total resistance.** A Zwift forum thread on why wind resistance is not
  simulated raises exactly this: adding an aerodynamic term eats into the gradient headroom,
  and "cheaper trainers typically have a much smaller maximum gradient"
  ([Zwift Forums][zwift-wind]). A trainer near its power ceiling may clamp rather than honour
  the sum.

### What this means for the design

- **Do not draft by modulating `cw`.** On the KICKR CORE it does nothing measurable. Treat
  "ignored" as the working assumption for racing until a second trainer is measured
  ([#18](https://github.com/Scott-Andermann/wattsUp/issues/18)).
- Felt draft needs another actuator — speed differential in the model, negative/reduced grade,
  or similar ([#22](https://github.com/Scott-Andermann/wattsUp/issues/22)).
- The cubic speed-gating argument below still applies to *any* aero-like shelter in the model:
  at 40 km/h a 0.40 → 0.30 drop is ~68 W; at 20 km/h ~8 W. Shelter vanishes on a ramp even when
  the math is correct.
- The `v` in an aero term is the **trainer's** road speed when the trainer computes it — and
  on this KICKR, Indoor Bike Data speed is flywheel-derived (coast-down residuals), which is
  the good case for that half of #18.

---

## 3. Write frequency, queueing and dropped writes

**Confidence: specified for the error behaviour; vendor-documented (Tacx) for the rate;
observed for everything else.**

### The spec makes overlapping writes an error, not a queue

> "If an Op Code is written to the Fitness Machine Control Point characteristic while the
> Server is performing a previously triggered Fitness Machine Control Point operation (i.e.,
> resulting from invalid Client behavior), the Server shall return an error response with the
> Attribute Protocol error code set to 'Procedure Already In Progress'."
> — [FTMS v1.0][ftms], §4.16.3

And §4.16.4 is explicit that the rejected write is discarded, not deferred: "a procedure is
not considered started and not queued in the Server when a write to the Fitness Machine
Control Point results in an error response with an Attribute Protocol error code." Appendix 2
(informative) shows the sequence chart, annotated "This request is discarded by the Server."

So the failure mode of writing too fast is **silent loss of the newer command**, which for a
corner-braking spike means the brake never lands, or worse, the *release* never lands and the
rider is stuck at 12% grade. Any implementation must handle the ATT error explicitly and
retry.

A second, subtler clause is worth knowing: §4.16.2.22 says that when an opcode "contradicts a
previously triggered operation … then previously triggered operation should be aborted and the
new procedure should be taken into account". So a trainer *may* legitimately abandon an
in-flight ramp when a new 0x11 arrives — which is what we want for brake-then-release, but it
is a "should", not a "shall".

### Recommended rates

- **Tacx (vendor):** "The recommended rate of transmitting messages to the trainer is 4Hz
  since this is also the native rate over ANT. The trainer will also transmit messages with
  this rate." — [Tacx, *FE-C over BLE: Simple how-to for engineers* v1.0.0][tacx-doc]. This
  is the only vendor-stated write-rate figure found. It is for Tacx's FE-C-over-BLE serial
  bridge, not FTMS, but it is the same trainer firmware underneath and 4 Hz is the ANT+ FE-C
  channel period.
- **Wahoo (observed):** Incyclist enforces `ErgWriteDelay = 2000 ms` between ERG-mode writes
  with the comment "Wahoo has a minimum interval between ERG writes to the trainer to give it
  time to react and apply a new setting" ([incyclist/devices][incy-wahoo]). This is an ERG
  constraint, not a sim-mode one, but it shows Wahoo firmware has internal settling behaviour
  that clients work around with fixed delays.
- **FortiusANT (observed, Tacx Genius/Bushido native protocol):** control messages go out at
  4 Hz, and the wind-resistance page is interleaved only once every four messages — so a `cw`
  change on those trainers is not even *transmitted* for up to ~1 s
  ([`pythoncode/usbTrainer.py`, `WindResistanceInterval = 4`][fortius]). Directly relevant:
  on that class of hardware a 1 s drafting response is the floor before firmware even acts.

### Client-side patterns everyone converges on

- **Serialise.** GoldenCheetah maintains an explicit FIFO of load-control commands, writing the
  next only after the previous is confirmed, retrying up to 10 times before dropping a command,
  and warning + discarding on queue overflow past 20 entries ([`src/Train/BT40Device.cpp`][gc-bt40]).
- **Suppress duplicates.** GoldenCheetah keeps `prevGradient` and skips unchanged values;
  Incyclist skips `setTargetInclination` when the value is unchanged and skips Wahoo
  `setSimMode` when weight/`crr`/`cw` are unchanged.
- **Use write-with-response.** We already do (`services/ble/TrainerDevice.ts` →
  `writeCharacteristicWithResponseForService`). Keep it: it makes the ATT layer serialise and
  surfaces `Procedure Already In Progress` instead of hiding it.

**Recommendation for the racing mode:** cap sim-parameter writes at 4 Hz, suppress writes whose
7-byte payload is byte-identical to the last, and gate every write behind the previous one's
indication. A corner brake is then: one write to enter the spike, one to leave it — two writes,
not a stream.

---

## 4. Ranges, and what the uint8 `cw` encoding costs us

**Confidence: specified for the encoding; observed for the practical caps.**

### Grade — SINT16 at 0.01 %

- **Encodable:** −327.68 % … +327.67 %.
- **Practically written by clients:** Auuki clamps to ±40 % ([`src/ble/ftms/control-point.js`][auuki-ftms]).
  ANT+ FE-C Track Resistance encodes as `(grade + 200) / 0.01`, i.e. −200 % … +200 %.
- **Practically rendered by hardware:** far less. Trainer marketing specs cluster around
  16–25 % maximum simulated gradient (KICKR CORE 2 16 %, Tacx NEO 2T/3M 25 %, Elite Direto XR
  ~18 %), and the achievable figure falls with rider weight and speed because the ceiling is
  really a power ceiling, not a grade ceiling. **There is no FTMS characteristic that reports
  this** — bit 13 tells us the opcode exists, nothing more.
- **Implication for corner braking:** a spike above ~15 % is likely to be clamped, and clamping
  is silent. Design the brake to be a *step within the linear region* (e.g. baseline → 8–10 %)
  rather than "as big as possible", or the effect becomes trainer-dependent in an unmeasurable
  way.

### `cw` — UINT8 at 0.01 kg/m

- **Encodable:** 0.00 … 2.55 kg/m in 0.01 steps.
- **FE-C's own range** is 0.00 … 1.86 kg/m (`0xBA`), with `0xFF` meaning "invalid / use
  default" ([Auuki `src/ble/fec/messages.js`][auuki-fec] mirrors this; Auuki's FTMS encoder
  carries the same 1.86 cap with default 0.51). **Do not write 0xFF (2.55) to FTMS** — a
  trainer that shares FE-C parsing code may read it as "no value".
- **Values in the wild:** Zwift 0.51; incyclist default 0.6; GoldenCheetah nominally 0.6 (but
  ships 0 — see §2); qdomyos-zwift 0.25; our `SIM_CW_KG_PER_M` 0.40.

**Does uint8 ×100 constrain the drafting effect? No — resolution is not the problem.**

At our `cw = 0.40` the wire value is 40, so there are 40 discrete steps between "full aero
drag" and "zero aero drag", each step being 2.5 % of baseline drag. Real drafting saves
roughly 25–40 % of aerodynamic power, i.e. a swing from raw 40 down to raw 24–30 — **10 to 16
distinct steps of headroom**. In watts, one 0.01 step is `0.5 × 0.01 × v³`:

| speed | watts per 0.01 step of `cw` | watts for a 25 % draft (0.40 → 0.30) |
|---|---|---|
| 20 km/h (5.6 m/s) | 0.9 W | 9 W |
| 30 km/h (8.3 m/s) | 2.9 W | 29 W |
| 40 km/h (11.1 m/s) | 6.9 W | 69 W |
| 50 km/h (13.9 m/s) | 13.4 W | 134 W |

Quantisation is finer than a rider can perceive at every speed that matters. **The real
constraints are the cubic speed dependence (§2) and the unverifiable question of whether the
trainer uses the field at all.** If we ever needed finer control we would be reaching for
Wahoo's ×1000 encoding (§6), not because 0.01 kg/m is too coarse but because it is not.

### Wind speed — SINT16 at 0.001 m/s

Auuki clamps to ±35.56 m/s. Worth noting as an **alternative drafting actuator**: the FE-C /
FortiusANT drag term is `0.5 · cw · (v + w) · |v + w| · draftFactor · v`, so a *negative* wind
speed (tailwind) reduces drag too, at much finer resolution than `cw`. It composes
differently — a tailwind reduces drag by a fixed speed offset rather than a proportion — and it
is equally unverifiable. Mentioned only because it is a second lever if `cw` probing fails on a
given trainer.

### `crr` — UINT8 at 0.0001

0.0000 … 0.0254. Not used by this design, but note that it is *also* a candidate braking
actuator: unlike `cw` it is speed-linear rather than cubic, so it bites at low speed where a
corner actually happens. FortiusANT's Tacx Genius path notes "the brake does not support
changing the rolling resistance directly; higher than default rolling resistance is simulated
by increasing the grade (result is the same)" ([`pythoncode/usbTrainer.py`][fortius]) — a
concrete example of a trainer silently re-expressing one field as another.

---

## 5. Trainer-specific quirks around large, abrupt grade changes

**Confidence: unknown / anecdotal. This is the thinnest section, and deliberately so — there is
very little primary material.**

What is documented or reasonably established:

- **Grade changes are slow on some devices.** GoldenCheetah's `// Changing gradient is long on
  some devices, filter duplicates` ([`src/Train/BT40Device.cpp`][gc-bt40]) is the only
  first-hand statement found. It does not name devices.
- **Trainers run an internal control loop faster than the command rate** — Zwift Insider says
  they set resistance "multiple times each second" ([Opinion: Let Me Feel the Draft][zi-draft]) —
  so a step command is very likely converted into a ramp by the trainer's own controller. No
  vendor publishes the ramp rate or whether it is rate-limited.
- **Flywheel inertia sets a floor on deceleration.** A trainer adds retarding torque; it cannot
  remove kinetic energy faster than that torque allows. FortiusANT deliberately lowers its
  simulated flywheel mass in ERG mode "to make the trainer more responsive"
  ([`pythoncode/usbTrainer.py`][fortius]) — evidence that simulated flywheel mass is a
  first-class tunable inside trainer firmware and that it directly trades against
  responsiveness. Motor-braked trainers (Tacx NEO family) can apply retarding torque
  independent of rider input and should decelerate faster than purely eddy-current/belt units;
  this is a reasonable inference from their descent-simulation feature, **not** a documented
  latency claim.
- **The resistance ceiling is a power ceiling.** The Zwift Forums thread on wind simulation
  makes the point that a trainer's stated maximum gradient shrinks once other resistance terms
  are added, and that the ceiling is much lower on cheap trainers ([Zwift Forums][zwift-wind]).
  A grade spike stacked on top of an existing high grade may simply clamp.
- **Some trainers substitute fields.** Beyond the FortiusANT `crr`→grade substitution above,
  qdomyos-zwift routinely re-expresses gear changes as inclination offsets on FTMS bikes
  because "this bike doesn't have the concept of resistance" ([`src/devices/ftmsbike/ftmsbike.cpp`][qdz]).
  Field semantics are not as fixed in practice as the spec implies.

What is **not** documented anywhere and must be measured (#6), per trainer:

- Whether an abrupt grade step is applied as a step or internally ramped, and over what time.
- Deceleration rate under a grade spike at a given speed and rider mass.
- Whether the trainer applies hysteresis or a dead-band to small grade changes.
- Whether releasing a spike is as fast as applying it (asymmetric response is likely — adding
  brake torque is easy, shedding stored flywheel energy is not).

**Assume none of this generalises between trainers, or even between firmware versions of the
same trainer.**

---

## 6. Better-suited mechanisms for simulated braking

**Confidence: vendor-documented for Wahoo; specified for the FTMS alternatives; observed for
Zwift.**

| Mechanism | What it offers | Catch |
|---|---|---|
| **Wahoo `setSimGrade` (0x46)** on `A026E005-…` | Sets grade *alone*, without re-sending wind/`crr`. uint16 mapped over ±100 %, so ~0.003 % resolution. | Wahoo only. Requires the proprietary control point; FTMS clients don't get it. |
| **Wahoo `setSimWindResistance` (0x45)** | Sets `cw` alone at ×1000 resolution — 10× finer than FTMS, and independent of grade. | Wahoo only. |
| **FTMS `Set Target Resistance Level` (0x04)** | A direct resistance-level target, sint16 at 0.1. The most literal "brake" primitive in the spec. | Switches the trainer out of simulation mode, so exiting the corner needs a mode change back — and unit semantics are per-trainer (the spec defers to the `Supported Resistance Level Range` characteristic, 0x2AD6, which *is* readable — unlike anything for grade or `cw`). |
| **FTMS `Set Target Power` (0x05) / ERG** | Absolute watt target; unambiguous and universally implemented. | ERG fights the rider rather than braking them, and Wahoo firmware wants ~2 s between ERG writes. Wrong feel for a corner. |
| **ANT+ FE-C drafting factor** (Data Page 50, uint8 ×0.01, 0…1.00) | The *purpose-built* field: a multiplier on the aerodynamic term, exactly the drafting semantic, and one every trainer's FE-C stack already implements. | Does not exist in FTMS. Reaching it means ANT+ (not available to us on iOS) or Tacx's FE-C-over-BLE serial bridge (Tacx-only). |
| **Zwift virtual shifting / gear ratio** (Zwift Hub/Cog protobuf, `GearRatioX10000`) | Changes the effective gearing, which changes felt resistance immediately. | Zwift-hardware-only, undocumented, protobuf over a proprietary characteristic. |

**The honest conclusion:** the mechanism that actually fits "drafting" is ANT+ FE-C's drafting
factor, and Bluetooth FTMS simply does not have it. This is well known in the community —
Zwift Insider's drafting piece states plainly that "The ANT specification *does* include a
drafting factor. But the Bluetooth specification does *not*", and proposes as a workaround
"perhaps just dropping overall wind resistance to mimic drafting" ([Opinion: Let Me Feel the
Draft on Zwift][zi-draft]). That workaround *is* our design. The FTMS emulator author reached
the same conclusion independently: FTMS lacks the drafting parameter, but "you can specify the
wind speed there and the cw coefficient though which in combination, I presume, could be used
for modeling this" ([ftmsemu][ftmsemu]).

The FTMS specification has not been revised since v1.0 on 2017-02-14 and shows no sign of
gaining a drafting field.

---

## What generalises and what does not

For interpreting whatever #6 measures on one trainer:

**Generalises (specified, so a deviation is a firmware bug):**

- Byte layout and scaling of opcode 0x11.
- `Procedure Already In Progress` on overlapping writes, and that the rejected write is
  dropped rather than queued.
- Result codes: `Invalid Parameter` (0x03) for out-of-range values, `Control Not Permitted`
  (0x05) without a prior Request Control.
- The absence of any way to query grade range, `cw` support, or latency.

**Probably generalises (observed across independent implementations):**

- A control-point round trip completing inside a few hundred ms on healthy hardware.
- 4 Hz being a safe upper bound on write rate.

**Does not generalise — measure per trainer, and treat as a capability not a constant:**

- Actuation latency and deceleration rate under a grade spike.
- Whether the trainer ramps or steps an abrupt grade change.
- Effective maximum grade before clamping, at our rider mass and speed.
- Whether `cw` produces a measurable effect at all — **measured no on KICKR CORE (#18)**; still
  unknown on motor-braked units. Spec research here predicted "probably yes"; the ride said no.
- How the trainer's internal road speed relates to our virtual speed (flywheel-derived on the
  KICKR CORE).
- Asymmetry between applying and releasing a spike.
- Whether trainers implementing FE-C honour `cw` over FTMS 0x11 — the prior "probably
  generalises" claim is withdrawn pending a second trainer.

Suggested addition to #6: run the same protocol on at least two trainers of different braking
technology (one belt/eddy-current direct-drive, one motor-braked) before committing to either
mechanic, and record the raw 7-byte payloads alongside timestamps so the traces can be
re-analysed when a third trainer appears.

---

## Sources

Primary specifications:

- [Bluetooth SIG, *Fitness Machine Service*, Service Specification v1.0, 2017-02-14][ftms] —
  §4.16.2.18 Set Indoor Bike Simulation Parameters (Table 4.20 field layout), §4.16.2.22
  Result Codes (Table 4.24), §4.16.3 General Error Handling, §4.16.4 Procedure Timeout,
  §4.3 Fitness Machine Feature (bit 13), Appendix 2 message sequence charts.
  Canonical location: https://www.bluetooth.com/specifications/specs/fitness-machine-service-1-0/
  (mirror consulted: https://www.onelap.cn/pdf/FTMS_v1.0.pdf)
- [Tacx, *FE-C over BLE — Simple how-to for engineers*, v1.0.0, 2015][tacx-doc] — vendor
  document; states the recommended 4 Hz message rate.
  https://github.com/abellono/tacx-ios-bluetooth-example/blob/master/How-to%20FE-C%20over%20BLE%20v1_0_0.pdf
- Garmin/Tacx developer portal: https://developer.garmin.com/tacx-trainer/ (returned no
  extractable content at time of writing)
- ANT+ FE-C device profile (Data Pages 50/51) — not obtained directly; field layouts and
  ranges taken from the open-source implementations below, which agree with each other.

Vendor documentation and reporting:

- [Wahoo KICKR Race Mode Released, Zwift Insider][zi-race] — Race Mode is trainer→app 10 Hz
  power broadcast, not command latency. https://zwiftinsider.com/kickr-race-mode/
- [Opinion: Let Me Feel the Draft on Zwift, Zwift Insider][zi-draft] — FE-C has a drafting
  factor, FTMS does not; proposes dropping wind resistance to mimic drafting; trainers set
  resistance "multiple times each second". https://zwiftinsider.com/feeling-the-draft/
- [Technical Reasons for Lack of Wind Resistance Simulation?, Zwift Forums][zwift-wind] —
  maximum gradient shrinks when other resistance terms are added.
  https://forums.zwift.com/t/technical-reasons-for-lack-of-wind-resistance-simulation/601440

Open-source implementations (all read at HEAD, 2026-08):

- [GoldenCheetah, `src/Train/BT40Device.cpp`][gc-bt40] — FTMS + Wahoo + Tacx writes, command
  queue with retry/overflow, `// Changing gradient is long on some devices`, and the `quint8`
  truncation that ships `cw = 0`. https://github.com/GoldenCheetah/GoldenCheetah
- [incyclist/devices, `src/ble/fm/*` and `src/ble/wahoo/*`][incy-wahoo] — 800 ms control-point
  timeout; Wahoo opcode table (0x20 unlock, 0x40–0x48) including `setSimWindResistance` at
  ×1000; `ErgWriteDelay = 2000`. https://github.com/incyclist/devices
- [Auuki, `src/ble/ftms/control-point.js`, `src/ble/fec/messages.js`][auuki-ftms] — FTMS field
  min/max/defaults (grade ±40, `cw` 0…1.86 default 0.51, `crr` 0…0.0254) and FE-C pages 50/51
  including the drafting factor. https://github.com/dvmarinoff/Auuki
- [FortiusANT, `pythoncode/bleBless.py`, `pythoncode/usbTrainer.py`][fortius] — a complete FTMS
  *server*: parses `cw` and uses it as `p_cdA` in the Gribble model; `DraftingFactor = 1`
  "since not supplied"; 4 Hz command rate with wind page every 4th message; `crr`→grade
  substitution on Tacx brakes. https://github.com/WouterJD/FortiusANT
- [qdomyos-zwift, `src/devices/ftmsbike/ftmsbike.cpp`][qdz] — default 0x11 payload
  `{0x11,0,0,0,0,0x28,0x19}`; gear-as-inclination substitution.
  https://github.com/cagnulein/qdomyos-zwift
- [SmartSpin2k, `src/BLE_Common.cpp`][ss2k] — default 0x11 payload `{0x11,0,0,0,0,0x28,0x33}`
  (Zwift's `crr` 0.0040 / `cw` 0.51). https://github.com/doudar/SmartSpin2k
- [incyclist/devices, `protos/zwift_hub.proto`][zwift-proto] — Zwift Hub `SimulationParam`
  with `CWax10000` annotated "In zwift this is constant 0.51 (5100)".
- [pycycling][pycycling] — referenced by the FTMS emulator author as the reference FTMS client
  implementation. https://github.com/zacharyedwardbull/pycycling

Practitioner writeups:

- ["Making a dumb hometrainer smart"][ftmsemu] — building an FTMS server from scratch; the
  correction that `cw`/`crr`/wind speed all matter; observed Zwift constants; the absence of a
  drafting factor in FTMS. https://ftmsemu.github.io/
- [DC Rainmaker, *Everything you ever wanted to know about ANT+ FE-C and bike trainers*][dcr-fec] —
  background on FE-C's role. https://www.dcrainmaker.com/2016/07/everything-you-ever-wanted-to-know-about-ant-fe-c-and-bike-trainers.html

[ftms]: https://www.bluetooth.com/specifications/specs/fitness-machine-service-1-0/
[tacx-doc]: https://github.com/abellono/tacx-ios-bluetooth-example/blob/master/How-to%20FE-C%20over%20BLE%20v1_0_0.pdf
[zi-race]: https://zwiftinsider.com/kickr-race-mode/
[zi-draft]: https://zwiftinsider.com/feeling-the-draft/
[zwift-wind]: https://forums.zwift.com/t/technical-reasons-for-lack-of-wind-resistance-simulation/601440
[gc-bt40]: https://github.com/GoldenCheetah/GoldenCheetah/blob/master/src/Train/BT40Device.cpp
[incy-consts]: https://github.com/incyclist/devices/blob/master/src/ble/consts.ts
[incy-wahoo]: https://github.com/incyclist/devices/blob/master/src/ble/wahoo/sensor.ts
[auuki-ftms]: https://github.com/dvmarinoff/Auuki/blob/master/src/ble/ftms/control-point.js
[auuki-fec]: https://github.com/dvmarinoff/Auuki/blob/master/src/ble/fec/messages.js
[fortius]: https://github.com/WouterJD/FortiusANT/blob/master/pythoncode/usbTrainer.py
[qdz]: https://github.com/cagnulein/qdomyos-zwift/blob/master/src/devices/ftmsbike/ftmsbike.cpp
[ss2k]: https://github.com/doudar/SmartSpin2k/blob/develop/src/BLE_Common.cpp
[zwift-proto]: https://github.com/incyclist/devices/blob/master/protos/zwift_hub.proto
[pycycling]: https://github.com/zacharyedwardbull/pycycling
[ftmsemu]: https://ftmsemu.github.io/
[dcr-fec]: https://www.dcrainmaker.com/2016/07/everything-you-ever-wanted-to-know-about-ant-fe-c-and-bike-trainers.html
