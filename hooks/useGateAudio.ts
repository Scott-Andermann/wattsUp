import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";

const GATE_ARM = require("../assets/sounds/gate-arm.mp3");
const GATE_CLEAR = require("../assets/sounds/gate-clear.mp3");

export interface GateAudioInput {
  /** The write edge — the alert leads the wall by the actuation latency. */
  wallWrite: boolean;
  /** The model edge — the confirmation coincides with the felt release. */
  gateHeld: boolean;
}

/**
 * The two gate tones, fired off edges rather than levels.
 *
 * They are deliberately asymmetric. The alert rides the *write*, so it lands a
 * full onset latency before the wall reaches the legs — a warning has to lead.
 * The confirmation rides the *model clear*, which is also when the release
 * write reaches the legs — a confirmation has to coincide.
 */
export function useGateAudio({ wallWrite, gateHeld }: GateAudioInput): void {
  const alert = useAudioPlayer(GATE_ARM);
  const confirm = useAudioPlayer(GATE_CLEAR);
  const wasWriting = useRef(false);
  const wasHeld = useRef(false);

  // A rider on a trainer has their phone muted; a gate cue they cannot hear is
  // the whole mechanic gone.
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true });
  }, []);

  useEffect(() => {
    if (!wallWrite) return;

    const beep = () => {
      alert.seekTo(0);
      alert.play();
    };
    beep();
    const timers = [1000, 2000].map((ms) => setTimeout(beep, ms));
    return () => timers.forEach(clearTimeout);
  }, [wallWrite, alert]);

  useEffect(() => {
    if (!gateHeld && wasHeld.current) {
      confirm.seekTo(0);
      confirm.play();
    }
    wasHeld.current = gateHeld;
  }, [gateHeld, confirm]);
}
