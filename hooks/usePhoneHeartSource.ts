import { useEffect, useRef } from 'react';
import { CameraPulseDetector } from '../services/cameraPulse';
import { setOpticalRuntimePolicy, subscribeOpticalFrames } from '../services/opticalGate';
import {
  PHONE_BEAT_DELAY_MS,
  PhoneHeartController,
  compareCameraToStrap,
  type PhoneSourceInputs
} from '../services/phoneHeartSource';
import { getPhoneSensorSnapshot, updatePhoneSensor } from '../services/phoneSensorStore';

interface Params extends PhoneSourceInputs {
  strapRr: readonly number[];
  deliverPacket: (event: { target: { value: DataView } }) => void;
  goLive: () => void;
  goIdle: () => void;
  stopCamera: () => void;
}

const READOUT_MS = 500;
const CLOSE_CARD_AFTER_LIVE_MS = 5000;

/** Turns camera frames into the app's live heartbeat while the camera is on and no strap is connected. */
export function usePhoneHeartSource(params: Params): void {
  const latest = useRef(params);
  latest.current = params;
  const controllerRef = useRef<PhoneHeartController | null>(null);
  const { cameraOn, strapState, connected } = params;

  useEffect(() => {
    const detector = new CameraPulseDetector();
    const timers = new Set<number>();
    const controller = new PhoneHeartController({
      goLive: () => latest.current.goLive(),
      goIdle: () => latest.current.goIdle(),
      stopCamera: () => latest.current.stopCamera(),
      deliver: (beatMs, value) => {
        const wait = Math.max(0, beatMs + PHONE_BEAT_DELAY_MS - Date.now());
        const id = window.setTimeout(() => {
          timers.delete(id);
          if (controller.isLive()) latest.current.deliverPacket({ target: { value } });
        }, wait);
        timers.add(id);
      }
    });
    controllerRef.current = controller;
    setOpticalRuntimePolicy(() => controller.isLive());

    const unsubscribe = subscribeOpticalFrames(frame => {
      const beats = detector.push(frame);
      if (beats.length === 0) return;
      const { quality } = detector.getState();
      for (const beat of beats) controller.onBeat(beat, quality);
    });

    let liveSince = 0;
    const readout = window.setInterval(() => {
      if (!latest.current.cameraOn) return;
      const now = Date.now();
      const source = controller.phase(now);
      const strapLive = latest.current.strapState === 'connected';
      const shown = getPhoneSensorSnapshot();
      let { cardOpen } = shown;
      if (source === 'live') {
        if (liveSince === 0) liveSince = now;
        else if (liveSince > 0 && now - liveSince > CLOSE_CARD_AFTER_LIVE_MS) {
          cardOpen = false;
          liveSince = -1; // close once, so a card opened later stays open
        }
      } else {
        liveSince = 0;
        if (source === 'paused' && shown.source === 'live') cardOpen = true;
      }
      updatePhoneSensor({
        source,
        strapLive,
        cardOpen,
        camera: detector.getState(),
        agreement: strapLive ? compareCameraToStrap(controller.getRecentRr(), latest.current.strapRr) : null
      });
    }, READOUT_MS);

    return () => {
      unsubscribe();
      window.clearInterval(readout);
      timers.forEach(id => window.clearTimeout(id));
      setOpticalRuntimePolicy(null);
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setInputs({ cameraOn, strapState, connected });
  }, [cameraOn, strapState, connected]);

  useEffect(() => {
    updatePhoneSensor({
      cameraOn,
      cardOpen: cameraOn,
      source: cameraOn ? 'settling' : 'idle',
      camera: null,
      agreement: null
    });
  }, [cameraOn]);
}
