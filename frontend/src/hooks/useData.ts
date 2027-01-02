import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

export function useData<T>(path: string, refresh = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const previousPath = useRef<string | undefined>(undefined);
  useEffect(() => {
    let active = true;
    let busy = false;
    let failures = 0;
    let timer: number | undefined;
    let requestController: AbortController | undefined;
    if (previousPath.current !== path) {
      previousPath.current = path;
      setData(undefined);
      setError('');
    }
    const delay = () => {
      const normal = path === '/status' ? 280_000 + Math.random() * 40_000 : 60_000;
      return failures
        ? Math.min(900_000, Math.max(normal, 60_000 * 2 ** Math.min(failures, 4)))
        : normal;
    };
    const schedule = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (active && refresh)
        timer = window.setTimeout(() => {
          if (!document.hidden) void fetchData();
          else schedule();
        }, delay());
    };
    const fetchData = async () => {
      if (busy || !active) return;
      busy = true;
      if (timer !== undefined) window.clearTimeout(timer);
      requestController = new AbortController();
      const controller = requestController;
      const timeout = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const next = await api<T>(path, { signal: controller.signal });
        if (active) {
          setData(next);
          setError('');
          failures = 0;
        }
      } catch (e) {
        if (active) {
          failures++;
          setError(
            controller.signal.aborted
              ? 'A resposta demorou demais.'
              : e instanceof Error
                ? e.message
                : 'Sem conexão',
          );
        }
      } finally {
        window.clearTimeout(timeout);
        busy = false;
        if (active) schedule();
      }
    };
    void fetchData();
    const visible = () => {
      if (!document.hidden) void fetchData();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      requestController?.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [path, revision, refresh]);
  return { data, error, refresh: () => setRevision((n) => n + 1) };
}
