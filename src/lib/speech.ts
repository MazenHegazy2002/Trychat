import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';

import { speakableText, speechChunks } from './speakable';

/**
 * Reads replies aloud with the phone's own text-to-speech (expo-speech): works offline, needs no key.
 * One thing speaks at a time; `speakingKey` says what, so a message's speaker button can show Stop.
 */

let speakingKey: string | null = null;
let run = 0;
const listeners = new Set<(key: string | null) => void>();

function setSpeaking(key: string | null) {
  speakingKey = key;
  listeners.forEach((l) => l(key));
}

/** Which message (or other key) is being read aloud right now. */
export function useSpeakingKey(): string | null {
  const [key, setKey] = useState(speakingKey);
  useEffect(() => {
    listeners.add(setKey);
    return () => {
      listeners.delete(setKey);
    };
  }, []);
  return key;
}

/**
 * Speaks a Markdown reply (code blocks skipped). Stops anything already speaking. `onDone` runs once when
 * it finishes on its own, not when it is stopped.
 */
export function speakReply(markdown: string, rate = 1, opts: { key?: string; onDone?: () => void } = {}): void {
  const chunks = speechChunks(speakableText(markdown));
  const mine = ++run;
  if (!chunks.length) {
    Speech.stop().catch(() => {});
    setSpeaking(null);
    opts.onDone?.();
    return;
  }
  setSpeaking(opts.key ?? 'reply');
  // Stop what was speaking, and play through the speaker even with the ring switch on silent
  // (recording switches the phone to the call earpiece until allowsRecording is off again).
  Promise.allSettled([Speech.stop(), setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false })])
    .then(() => {
      if (mine !== run) return;
      chunks.forEach((chunk, i) => {
        const last = i === chunks.length - 1;
        Speech.speak(chunk, {
          rate,
          onDone: last
            ? () => {
                if (mine !== run) return;
                setSpeaking(null);
                opts.onDone?.();
              }
            : undefined,
          onError: () => {
            if (mine !== run) return;
            run++;
            setSpeaking(null);
            opts.onDone?.();
          },
        });
      });
    });
}

export function stopSpeaking(): void {
  run++;
  setSpeaking(null);
  Speech.stop().catch(() => {});
}
