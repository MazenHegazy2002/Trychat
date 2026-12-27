import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { transcribeVoice, voiceAttachment } from '../lib/attachments';
import { modelLabel } from '../lib/nvidia';
import { speakReply, stopSpeaking } from '../lib/speech';
import { useStore } from '../lib/store';
import { RADIUS, TYPE, useTheme } from '../lib/theme';
import { Text } from './Text';
import { Icon } from './ui';

/**
 * Hands-free voice mode: listen → send what you said → wait for the reply → read it aloud → listen again.
 * The turn ends by itself after a short silence (from the microphone level); tapping the circle ends it
 * early, interrupts the reply, or starts listening again after a pause.
 */

type Phase = 'starting' | 'listening' | 'sending' | 'waiting' | 'speaking' | 'paused';

/** Microphone level (dBFS) above which we count it as you talking, and below which as quiet. */
const TALKING_DB = -30;
const QUIET_DB = -40;
/** How long a pause ends your turn. */
const END_OF_TURN_MS = 1400;
/** Stop listening if nobody speaks for this long, so the microphone isn't left on. */
const IDLE_MS = 15_000;
/** Longest single turn. */
const MAX_TURN_MS = 90_000;

export function VoiceMode({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const store = useStore();
  const conv = store.conversations.find((c) => c.id === conversationId);
  const busy = !!store.busy[conversationId];
  const settingsRef = useRef(store.settings);
  useEffect(() => {
    settingsRef.current = store.settings;
  });

  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 100);
  const [phase, setPhase] = useState<Phase>('starting');
  const [note, setNote] = useState('');
  const [heard, setHeard] = useState('');
  const closed = useRef(false);
  const recording = useRef(false);
  /** When this voice mode last sent something; replies before it aren't spoken. */
  const [sentAt, setSentAt] = useState(0);
  const turn = useRef({ talked: false, quietSince: 0, startedAt: 0 });

  const pause = (message: string) => {
    setPhase('paused');
    setNote(message);
  };

  const listen = useCallback(async () => {
    if (closed.current || recording.current) return;
    stopSpeaking();
    setNote('');
    setPhase('starting');
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) throw new Error('Microphone permission was denied. You can allow it in Settings.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (closed.current) return;
      recorder.record();
      recording.current = true;
      turn.current = { talked: false, quietSince: 0, startedAt: Date.now() };
      setPhase('listening');
    } catch (e) {
      if (!closed.current) pause(e instanceof Error ? e.message : String(e));
    }
  }, [recorder]);

  /** Ends the turn; with `send`, transcribes it and sends it to the chat. */
  const endTurn = useCallback(
    async (send: boolean) => {
      if (!recording.current) return;
      recording.current = false;
      const durationMs = recorder.getStatus().durationMillis;
      await recorder.stop().catch(() => {});
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      const uri = recorder.uri;
      if (!send || !uri || closed.current) return;
      setPhase('sending');
      try {
        const a = await voiceAttachment(uri, durationMs);
        const { text } = await transcribeVoice(settingsRef.current, a);
        if (closed.current) return;
        setHeard(text);
        setSentAt(Date.now());
        setPhase('waiting');
        await store.send(conversationId, text, [a]);
      } catch (e) {
        if (!closed.current) pause(`I couldn’t hear that (${e instanceof Error ? e.message : String(e)}). Tap to try again.`);
      }
    },
    [recorder, store, conversationId],
  );

  // Start listening when voice mode opens; let go of the microphone and speech when it closes.
  useEffect(() => {
    const start = setTimeout(listen, 0);
    return () => {
      clearTimeout(start);
      closed.current = true;
      stopSpeaking();
      if (recording.current) recorder.stop().catch(() => {});
      recording.current = false;
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // End the turn after a pause in talking, or stop listening when nobody talks.
  const level = rec.metering;
  useEffect(() => {
    if (phase !== 'listening' || !recording.current) return;
    const now = Date.now();
    const t = turn.current;
    if (now - t.startedAt > MAX_TURN_MS) {
      endTurn(true);
      return;
    }
    if (level === undefined) return; // no level on this device: the user taps when done
    if (level > TALKING_DB) {
      t.talked = true;
      t.quietSince = 0;
    } else if (t.talked && level < QUIET_DB) {
      if (!t.quietSince) t.quietSince = now;
      else if (now - t.quietSince > END_OF_TURN_MS) endTurn(true);
    }
    if (!t.talked && now - t.startedAt > IDLE_MS) {
      endTurn(false);
      pause('Paused. Tap the circle to talk.');
    }
  }, [level, rec.durationMillis, phase, endTurn]);

  // When the reply is finished, read it aloud, then listen again.
  const messages = conv?.messages;
  useEffect(() => {
    if (phase !== 'waiting' || busy || !messages?.length) return;
    const last = messages[messages.length - 1];
    if (last.role !== 'assistant' || last.createdAt < sentAt) return;
    // Acted on in the next tick: if the chat changes again first, this runs again with the newer state.
    const t = setTimeout(() => {
      if (closed.current) return;
      if (last.error) {
        pause(last.error);
      } else if (last.toolCall?.status === 'pending') {
        pause('The reply is waiting for your OK in the chat. Close voice mode to answer it.');
        speakReply('I need your OK in the chat before I go on.', settingsRef.current.speechRate);
      } else {
        setPhase('speaking');
        speakReply(last.content || 'Done.', settingsRef.current.speechRate, {
          key: 'voice-mode',
          onDone: () => {
            if (!closed.current) listen();
          },
        });
      }
    }, 0);
    return () => clearTimeout(t);
  }, [phase, busy, messages, sentAt, listen]);

  const onOrb = () => {
    if (phase === 'listening') endTurn(true);
    else if (phase === 'speaking' || phase === 'paused') listen();
  };

  const close = () => {
    closed.current = true;
    stopSpeaking();
    onClose();
  };

  const lastReply = [...(messages ?? [])].reverse().find((m) => m.role === 'assistant' && sentAt > 0 && m.createdAt >= sentAt);
  const status =
    phase === 'listening'
      ? level === undefined
        ? 'Listening. Tap the circle when you’re done.'
        : 'Listening…'
      : phase === 'sending'
        ? 'Got it…'
        : phase === 'waiting'
          ? lastReply?.thinking && !lastReply.content
            ? 'Thinking…'
            : 'Working on it…'
          : phase === 'speaking'
            ? 'Speaking. Tap to interrupt.'
            : phase === 'paused'
              ? note || 'Paused. Tap the circle to talk.'
              : 'Starting…';

  // The circle grows with your voice while listening.
  const loud = phase === 'listening' && level !== undefined ? Math.min(1, Math.max(0, (level + 55) / 45)) : 0;
  const size = 148 + loud * 44;
  const orbColor = phase === 'listening' ? theme.accent : phase === 'speaking' ? theme.ink : theme.fill;
  const orbIcon = phase === 'listening' ? 'mic' : phase === 'speaking' ? 'volume-2' : phase === 'paused' ? 'mic-off' : 'loader';
  const model = conv?.model || store.settings.model;

  return (
    <Modal visible animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.page, { backgroundColor: theme.bg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.top}>
          <Text style={[TYPE.subhead, { color: theme.inkMuted, flex: 1 }]} numberOfLines={1}>
            Voice mode{model ? ` · ${modelLabel(model, store.settings)}` : ''}
          </Text>
        </View>

        <View style={styles.middle}>
          <Pressable
            onPress={onOrb}
            disabled={phase === 'sending' || phase === 'waiting' || phase === 'starting'}
            accessibilityRole="button"
            accessibilityLabel={
              phase === 'listening' ? 'Done talking' : phase === 'speaking' ? 'Interrupt and talk' : phase === 'paused' ? 'Talk' : status
            }
            style={[styles.orbHit]}
          >
            <View style={[styles.orb, { width: size, height: size, borderRadius: size / 2, backgroundColor: orbColor }]}>
              <Icon name={orbIcon} size={40} color={phase === 'listening' ? theme.onAccent : phase === 'speaking' ? theme.bg : theme.inkMuted} />
            </View>
          </Pressable>
          <Text style={[TYPE.callout, styles.center, { color: theme.ink }]} accessibilityLiveRegion="polite">
            {status}
          </Text>
          {!!heard && (
            <Text style={[TYPE.caption, styles.center, { color: theme.inkMuted }]} numberOfLines={3}>
              You: {heard}
            </Text>
          )}
          {!!lastReply?.content && phase !== 'listening' && (
            <Text style={[TYPE.caption, styles.center, { color: theme.inkMuted }]} numberOfLines={4}>
              {lastReply.content}
            </Text>
          )}
        </View>

        <Pressable
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="End voice mode"
          style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
            styles.end,
            { backgroundColor: theme.dangerSoft, opacity: pressed || hovered ? 0.8 : 1 },
          ]}
        >
          <Icon name="x" size={26} color={theme.danger} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 24 },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  orbHit: { width: 220, height: 220, alignItems: 'center', justifyContent: 'center' },
  orb: { alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center', maxWidth: 420 },
  end: { alignSelf: 'center', width: 64, height: 64, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});
