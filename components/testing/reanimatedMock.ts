import { Text, View } from "react-native";

/**
 * Reanimated, as much of it as a screen test needs.
 *
 * Animations run on the UI thread, which has no runtime in jest, and the
 * official mock loads react-native-worklets' native module and throws. So
 * `withTiming` settles instantly: a test reads the size a box ends at, never
 * the flight, and the flight is what has no runtime.
 *
 * Called from inside a `jest.mock` factory, which may not close over anything:
 *
 * ```ts
 * jest.mock("react-native-reanimated", () =>
 *   require("@/components/testing/reanimatedMock").reanimatedMock(),
 * );
 * ```
 */
export function reanimatedMock() {
  return {
    __esModule: true,
    default: { Text, View },
    useAnimatedStyle: (build: () => Record<string, unknown>) => build(),
    withTiming: (toValue: number) => toValue,
    Easing: { out: (easing: unknown) => easing, cubic: (t: number) => t },
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
  };
}
