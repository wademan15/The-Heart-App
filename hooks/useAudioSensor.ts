import { useState, useEffect, useRef } from 'react';

export const useAudioSensor = (isEnabled: boolean) => {
  const [audioBuffer, setAudioBuffer] = useState<Float32Array | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyzerRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;

    const cleanup = () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = 0;
      }
      sourceRef.current?.disconnect();
      sourceRef.current = null;
      analyzerRef.current?.disconnect();
      analyzerRef.current = null;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
      setAudioBuffer(null);
    };

    if (!isEnabled) {
      cleanup();
      return;
    }

    const initMic = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;

        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioContextClass();
        audioCtxRef.current = ctx;

        const analyzer = ctx.createAnalyser();
        analyzer.fftSize = 2048;
        analyzerRef.current = analyzer;

        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyzer);
        sourceRef.current = source;

        let lastEmit = 0;
        const loop = (now: number) => {
          if (cancelled) return;
          if (analyzerRef.current && now - lastEmit >= 100) {
            lastEmit = now;
            const buffer = new Float32Array(analyzerRef.current.fftSize);
            analyzerRef.current.getFloatTimeDomainData(buffer);
            setAudioBuffer(buffer);
          }
          animationFrameRef.current = requestAnimationFrame(loop);
        };
        animationFrameRef.current = requestAnimationFrame(loop);
      } catch (err) {
        console.error('Microphone Access Denied', err);
        cleanup();
      }
    };

    initMic();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [isEnabled]);

  return audioBuffer;
};