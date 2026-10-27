import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTrainer } from '@/hooks/useTrainer';

export type RideNavParams = Record<string, string>;
/** Destinations this gate may push once a trainer is connected. */
export type RidePathname = '/ride' | '/freeRide' | '/courseRide' | '/raceRide' | '/runRide';

// Rapid double-taps on the connected path must not stack two ride
// pushes; this window only needs to cover a single tap gesture.
const NAV_DEBOUNCE_MS = 800;

/** Where the gate should land once a trainer is connected, and with what. */
type PendingRide = { pathname: RidePathname; params: RideNavParams };

export function useStartRideGate() {
  const router = useRouter();
  const { status, autoConnect } = useTrainer();
  const [modalVisible, setModalVisible] = useState(false);
  const [pending, setPending] = useState<PendingRide | null>(null);
  const navInFlight = useRef(false);
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guards against spamming autoConnect on repeat opens of the same gate.
  const autoConnectAttempted = useRef(false);

  const pushRide = useCallback(
    (pathname: RidePathname, params: RideNavParams) => {
      navInFlight.current = true;
      if (navTimer.current) clearTimeout(navTimer.current);
      navTimer.current = setTimeout(() => {
        navInFlight.current = false;
      }, NAV_DEBOUNCE_MS);
      // `pathname` may be `/raceRide`, which has no screen file until task 12
      // mints it, so expo-router's generated typed-route union does not know it
      // yet. This cast is the sequencing seam and disappears with that file.
      router.push({ pathname, params } as never);
    },
    [router],
  );

  useEffect(() => {
    return () => {
      if (navTimer.current) clearTimeout(navTimer.current);
    };
  }, []);

  const requestRide = useCallback(
    (params: RideNavParams, pathname: RidePathname = '/ride') => {
      if (status === 'connected') {
        if (navInFlight.current) return;
        pushRide(pathname, params);
        return;
      }
      if (!autoConnectAttempted.current) {
        autoConnectAttempted.current = true;
        autoConnect().catch(() => {});
      }
      setPending({ pathname, params });
      setModalVisible(true);
    },
    [status, autoConnect, pushRide],
  );

  const cancel = useCallback(() => {
    setModalVisible(false);
    setPending(null);
    autoConnectAttempted.current = false;
  }, []);

  useEffect(() => {
    if (!modalVisible || status !== 'connected' || pending == null) {
      return;
    }
    const { pathname, params } = pending;
    setModalVisible(false);
    setPending(null);
    autoConnectAttempted.current = false;
    pushRide(pathname, params);
  }, [modalVisible, status, pending, pushRide]);

  return { modalVisible, requestRide, cancel };
}
