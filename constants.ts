
import { ChakraType } from './types.ts';

// POLAR H10 SPECIFIC UUIDS
export const POLAR_PMD_SERVICE = "fb005c80-02e7-f387-1cad-8acd2d8df0c8";
export const POLAR_PMD_CONTROL = "fb005c81-02e7-f387-1cad-8acd2d8df0c8";
export const POLAR_PMD_DATA    = "fb005c82-02e7-f387-1cad-8acd2d8df0c8";

export const CHAKRA_CONFIG = [
  {
    type: ChakraType.CROWN,
    color: '#a855f7', // Violet
    description: 'Transcendence & Connection',
    logic: 'VHF Band (0.40 - 0.50Hz)'
  },
  {
    type: ChakraType.THIRD_EYE,
    color: '#6366f1', // Indigo
    description: 'Intuition & Perception',
    logic: 'High HF (0.25 - 0.40Hz)'
  },
  {
    type: ChakraType.THROAT,
    color: '#0ea5e9', // Blue
    description: 'Expression & Flow',
    logic: 'Low HF (0.15 - 0.25Hz)'
  },
  {
    type: ChakraType.HEART,
    color: '#10b981', // Green
    description: 'Coherence & Compassion',
    logic: 'Resonance (0.10 - 0.15Hz)'
  },
  {
    type: ChakraType.SOLAR_PLEXUS,
    color: '#eab308', // Yellow
    description: 'Will & Personal Power',
    logic: 'High LF (0.07 - 0.10Hz)'
  },
  {
    type: ChakraType.SACRAL,
    color: '#f97316', // Orange
    description: 'Creativity & Vitality',
    logic: 'Low LF (0.04 - 0.07Hz)'
  },
  {
    type: ChakraType.ROOT,
    color: '#ef4444', // Red
    description: 'Groundedness & Stability',
    logic: 'VLF Band (0.003 - 0.04Hz)'
  }
];
