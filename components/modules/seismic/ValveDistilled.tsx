import React from 'react';
import { ValvePlay } from './ValvePlay';
import type { ValveModel } from './valveModel';

/** One heart, one short line, one button. */
export const ValveDistilled: React.FC<{ v: ValveModel }> = ({ v }) => (
  <ValvePlay v={v} simple className="h-[calc(100dvh-16.4rem)] min-h-[420px] max-h-[860px] rounded-2xl md:h-[calc(100dvh-13rem)]" />
);
