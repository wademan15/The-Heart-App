import type { PolarAccSample, PolarEcgSample } from './polarPmd.ts';

export interface EcgBufferSample {
  i: number;
  v: number;
  hwT?: number;
}

/** The last 10 s of raw ECG for the instruments, and the bare voltages for the engine */
export function appendEcg(samples: readonly PolarEcgSample[], ecg: EcgBufferSample[], volts: number[]): void {
  for (const s of samples) {
    volts.push(s.v);
    ecg.push({ i: s.t, v: s.v, hwT: s.hwT });
  }
  if (volts.length > 1400) volts.splice(0, volts.length - 1300);
  if (ecg.length > 1400) ecg.splice(0, ecg.length - 1300);
}

/** The last 6 s of 200 Hz motion, so the 4 s narrowband standing-wave analysis has full resolution */
export function appendAcc(samples: readonly PolarAccSample[], acc: PolarAccSample[]): void {
  for (const s of samples) acc.push(s);
  if (acc.length > 1200) acc.splice(0, acc.length - 1200);
}
