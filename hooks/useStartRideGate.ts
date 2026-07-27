import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTrainer } from '@/hooks/useTrainer';

export type RideNavParams = Record<string, string>;

// Rapid double-taps on the connected path must not stack two `/ride`
// pushes; this window only needs to cover a single tap gesture.
const NAV_DEBOUNCE_MS = 800;

export function useStartRideGate() {
  const router = useRouter();
  const { status, autoConnect } = useTrainer();
  const [modalVisible, setModalVisible] = useState(false);
  const [pendingParams, setPendingParams] = useState<RideNavParams | null>(
    null,
  );
  const navInFlight = useRef(false);
  const navTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guards against spamming autoConnect on repeat opens of the same gate.
  const autoConnectAttempted = useRef(false);

  const pushRide = useCallback(
    (params: RideNavParams) => {
      navInFlight.current = true;
      if (navTimer.current) clearTimeout(navTimer.current);
      navTimer.current = setTimeout(() => {
        navInFlight.current = false;
      }, NAV_DEBOUNCE_MS);
      router.push({ pathname: '/ride', params });
    },
    [router],
  );

  useEffect(() => {
    return () => {
      if (navTimer.current) clearTimeout(navTimer.current);
    };
  }, []);

  const requestRide = useCallback(
    (params: RideNavParams) => {
      if (status === 'connected') {
        if (navInFlight.current) return;
        pushRide(params);
        return;
      }
      if (!autoConnectAttempted.current) {
        autoConnectAttempted.current = true;
        autoConnect().catch(() => {});
      }
      setPendingParams(params);
      setModalVisible(true);
    },
    [status, autoConnect, pushRide],
  );

  const cancel = useCallback(() => {
    setModalVisible(false);
    setPendingParams(null);
    autoConnectAttempted.current = false;
  }, []);

  useEffect(() => {
    if (!modalVisible || status !== 'connected' || pendingParams == null) {
      return;
    }
    const params = pendingParams;
    setModalVisible(false);
    setPendingParams(null);
    autoConnectAttempted.current = false;
    pushRide(params);
  }, [modalVisible, status, pendingParams, pushRide]);

  return { modalVisible, requestRide, cancel };
}
