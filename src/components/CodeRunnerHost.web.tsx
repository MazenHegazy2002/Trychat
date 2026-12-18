import { useEffect, useRef, useState } from 'react';

import { uid } from '../lib/id';
import { runnerHtml } from '../lib/runner';
import type { RunResult } from '../lib/runner';
import { useRunnerRegistry } from './runnerRegistry';
import type { FrameExec, RunnerMode } from './runnerRegistry';

type Pending = { resolve: (r: RunResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

/**
 * Web / desktop version of CodeRunnerHost: the same runner pages in hidden sandboxed iframes
 * (scripts only, no access to the app's storage). The page talks through the same message bridge as
 * the phone WebView: window.ReactNativeWebView.postMessage becomes a postMessage to this window.
 */
const BRIDGE = `<script>
window.ReactNativeWebView = { postMessage: (data) => parent.postMessage({ __trychatRunner: true, data }, '*') };
addEventListener('message', (e) => { if (e.source === parent && e.data && e.data.__trychatRun) window.__run(e.data.__trychatRun); });
</script>`;
const pageFor = (mode: RunnerMode) => runnerHtml(mode === 'network').replace('<head>', '<head>' + BRIDGE);

/**
 * The desktop app refuses navigations of the frame with this name (desktop/main.js), since a navigation could
 * carry data out in its URL. Keep the two in step.
 */
export const SANDBOXED_RUNNER_FRAME_NAME = 'trychat-runner-sandboxed';

export function CodeRunnerHost() {
  const { register, networkMounted } = useRunnerRegistry();
  return (
    <>
      <RunnerFrame mode="sandboxed" register={register} />
      {networkMounted ? <RunnerFrame mode="network" register={register} /> : null}
    </>
  );
}

function RunnerFrame({ mode, register }: { mode: RunnerMode; register: (mode: RunnerMode, exec: FrameExec | null) => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const ready = useRef<Promise<void>>(Promise.resolve());
  const markReady = useRef<() => void>(() => {});
  const [instance, setInstance] = useState(0); // bump to reload after a runaway script

  useEffect(() => {
    ready.current = new Promise((r) => (markReady.current = r));
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !e.data?.__trychatRunner) return;
      let msg: any;
      try {
        msg = JSON.parse(e.data.data);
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
    };
    window.addEventListener('message', onMessage);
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
        frame.current?.contentWindow?.postMessage({ __trychatRun: { id, language, code } }, '*');
      });
    });
    return () => {
      window.removeEventListener('message', onMessage);
      register(mode, null);
    };
  }, [instance, mode, register]);

  return (
    <iframe
      key={instance}
      ref={frame}
      srcDoc={pageFor(mode)}
      sandbox="allow-scripts"
      name={mode === 'sandboxed' ? SANDBOXED_RUNNER_FRAME_NAME : 'trychat-runner-network'}
      title="Code runner"
      aria-hidden
      tabIndex={-1}
      style={{ position: 'absolute', width: 0, height: 0, border: 'none', opacity: 0, pointerEvents: 'none' }}
    />
  );
}
