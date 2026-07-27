import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { useTrainer } from '@/hooks/useTrainer';

export type RideNavParams = Record<string, string>;

export function useStartRideGate() {
  const router = useRouter();
  const { status } = useTrainer();
  const [modalVisible, setModalVisible] = useState(false);
  const [pendingParams, setPendingParams] = useState<RideNavParams | null>(
    null,
  );

  const requestRide = useCallback(
    (params: RideNavParams) => {
      if (status === 'connected') {
        router.push({ pathname: '/ride', params });
        return;
      }
      setPendingParams(params);
      setModalVisible(true);
    },
    [status, router],
  );

  const cancel = useCallback(() => {
    setModalVisible(false);
    setPendingParams(null);
  }, []);

  useEffect(() => {
    if (!modalVisible || status !== 'connected' || pendingParams == null) {
      return;
    }
    const params = pendingParams;
    setModalVisible(false);
    setPendingParams(null);
    router.push({ pathname: '/ride', params });
  }, [modalVisible, status, pendingParams, router]);

  return { modalVisible, requestRide, cancel };
}
