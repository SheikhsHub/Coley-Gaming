export interface AdaptiveLevel {
  level: number;
  streak: number;
}

export const initialAdaptive: AdaptiveLevel = { level: 1, streak: 0 };

/** A run of three correct answers raises the level. Three misses lower it. */
export function adapt(difficulty: AdaptiveLevel, correct: boolean): AdaptiveLevel {
  const streak = correct ? Math.max(0, difficulty.streak) + 1 : Math.min(0, difficulty.streak) - 1;
  if (streak === 3) return { level: Math.min(3, difficulty.level + 1), streak: 0 };
  if (streak === -3) return { level: Math.max(1, difficulty.level - 1), streak: 0 };
  return { ...difficulty, streak };
}
