import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { uid } from '../lib/id';
import { isRunnerUrl, RUNNER_BASE_URL, runnerHtml } from '../lib/runner';
import type { RunResult } from '../lib/runner';
import { useRunnerRegistry } from './runnerRegistry';
import type { FrameExec, RunnerMode } from './runnerRegistry';

type Pending = { resolve: (r: RunResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

/**
 * Invisible WebViews that execute code for the model and for "Run" buttons. Mounted once at the root.
 * Code runs in the sandboxed runner (no network); the network runner is for code the user approved.
 */
export function CodeRunnerHost() {
  const { register, networkMounted } = useRunnerRegistry();
  if (Platform.OS === 'web') return null;
  return (
    <View style={{ width: 0, height: 0, position: 'absolute', opacity: 0 }} pointerEvents="none">
      <RunnerWebView mode="sandboxed" register={register} />
      {networkMounted ? <RunnerWebView mode="network" register={register} /> : null}
    </View>
  );
}

function RunnerWebView({ mode, register }: { mode: RunnerMode; register: (mode: RunnerMode, exec: FrameExec | null) => void }) {
  const ref = useRef<WebView>(null);
  const pending = useRef(new Map<string, Pending>());
  const ready = useRef<Promise<void>>(Promise.resolve());
  const markReady = useRef<() => void>(() => {});
  const [instance, setInstance] = useState(0); // bump to reload after a runaway script
  const sandboxed = mode === 'sandboxed';

  useEffect(() => {
    ready.current = new Promise((r) => (markReady.current = r));
    register(mode, async (language, code, timeoutMs) => {
      await ready.current;
      const id = uid();
      return new Promise<RunResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.current.delete(id);
          reject(new Error(`Timed out after ${timeoutMs / 1000}s`));
          setInstance((n) => n + 1); // the page may be stuck in a loop: start fresh
        }, timeoutMs);
        pending.current.set(id, { resolve, reject, timer });
        ref.current?.injectJavaScript(`window.__run(${JSON.stringify({ id, language, code })});true;`);
      });
    });
    return () => register(mode, null);
  }, [instance, mode, register]);

  return (
    <WebView
      key={instance}
      ref={ref}
      originWhitelist={['*']}
      source={{ html: runnerHtml(!sandboxed), baseUrl: RUNNER_BASE_URL }}
      javaScriptEnabled
      setSupportMultipleWindows={false}
      // The sandboxed runner never leaves its own page: a navigation could carry data out in its URL.
      onShouldStartLoadWithRequest={sandboxed ? (req) => isRunnerUrl(req.url) : undefined}
      onMessage={(e) => {
        let msg: any;
        try {
          msg = JSON.parse(e.nativeEvent.data);
        } catch {
          return;
        }
        if (msg.ready) return markReady.current();
        const p = pending.current.get(msg.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(msg.id);
        if (msg.ok) p.resolve({ output: msg.output || (msg.files?.length ? '' : '(no output)'), files: msg.files ?? [] });
        else p.reject(new Error((msg.output ? msg.output + '\n' : '') + msg.error));
      }}
    />
  );
}
