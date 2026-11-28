import { useEffect, useState } from 'react';
import { getPortableBookingAvailability, type PortableBookingAvailability } from './portableMailApi';

export interface AvailabilitySample {
  data: PortableBookingAvailability;
  receivedAt: number;
}

export function readServerTime(sample: AvailabilitySample) {
  return Date.parse(sample.data.serverTime) + Math.max(0, Math.floor(performance.now() - sample.receivedAt));
}

export async function fetchAvailabilitySample(roomId: string, date: string, signal?: AbortSignal): Promise<AvailabilitySample> {
  return { data: await getPortableBookingAvailability(roomId, date, signal), receivedAt: performance.now() };
}

export function usePortableAvailability(roomKeys: string, date: string, revision: string) {
  const [snapshot, setSnapshot] = useState<{ key: string; samples: Map<string, AvailabilitySample>; failed: Set<string> }>();
  const [refreshCount, setRefreshCount] = useState(0);
  const key = `${date}/${roomKeys}`;
  useEffect(() => {
    if (!roomKeys) return;
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      const roomIds = roomKeys.split(',');
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      const results = await Promise.allSettled(roomIds.map(id => fetchAvailabilitySample(id, date, signal)));
      if (controller.signal.aborted) return;
      const samples = new Map<string, AvailabilitySample>();
      const failed = new Set<string>();
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') samples.set(roomIds[index], result.value);
        else failed.add(roomIds[index]);
      });
      setSnapshot({ key, samples, failed });
      loading = false;
    };
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [roomKeys, date, key, revision, refreshCount]);
  return {
    samples: snapshot?.key === key ? snapshot.samples : undefined,
    failed: snapshot?.key === key ? snapshot.failed : undefined,
    refresh: () => setRefreshCount(value => value + 1),
  };
}
