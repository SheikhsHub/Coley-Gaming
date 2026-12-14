import type { AiLevel } from './types';

/** Baseline accuracy for scripted quiz opponents. It is not a match outcome. */
export const ACCURACY: Record<AiLevel, number> = {
  simple: 0.30,
  challenging: 0.55,
  expert: 0.60,
};
