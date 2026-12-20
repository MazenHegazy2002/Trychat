import { useCallback, useEffect, useRef, useState } from 'react';

import { registerExecutor } from '../lib/runner';
import type { RunLanguage, RunResult } from '../lib/runner';

/** Runs code in one runner page (a hidden WebView or iframe). */
export type FrameExec = (language: RunLanguage, code: string, timeoutMs: number) => Promise<RunResult>;
export type RunnerMode = 'sandboxed' | 'network';

/**
 * Joins the two runners into the app's executor: code runs in the sandboxed runner unless the caller asks for the
 * network (code the user approved). The network runner is only mounted the first time it is needed.
 */
export function useRunnerRegistry() {
  const execs = useRef<Partial<Record<RunnerMode, FrameExec>>>({});
  const networkWaiters = useRef<(() => void)[]>([]);
  const [networkMounted, setNetworkMounted] = useState(false);

  const register = useCallback((mode: RunnerMode, exec: FrameExec | null) => {
    if (exec) execs.current[mode] = exec;
    else delete execs.current[mode];
    if (mode === 'network' && exec) networkWaiters.current.splice(0).forEach((resolve) => resolve());
  }, []);

  useEffect(() => {
    registerExecutor(async (language, code, timeoutMs, network) => {
      const mode: RunnerMode = network ? 'network' : 'sandboxed';
      if (!execs.current[mode] && mode === 'network') {
        setNetworkMounted(true);
        await new Promise<void>((resolve) => networkWaiters.current.push(resolve));
      }
      const exec = execs.current[mode];
      if (!exec) throw new Error('The code runner isn’t ready yet. Try again in a moment.');
      return exec(language, code, timeoutMs);
    });
    return () => registerExecutor(null);
  }, []);

  return { register, networkMounted };
}
