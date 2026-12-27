import React from 'react';
import { ValvePlay } from './ValvePlay';
import type { ValveModel } from './valveModel';

/** One heart, one sentence. Nothing else. */
export const ValveDistilled: React.FC<{ v: ValveModel }> = ({ v }) => (
  <ValvePlay v={v} className="h-[calc(100dvh-22rem)] min-h-[420px] max-h-[860px] rounded-2xl md:h-[calc(100dvh-15.5rem)]" />
);
