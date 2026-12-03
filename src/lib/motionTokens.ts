export const SPRING_SNAPPY = {
  type: "spring",
  stiffness: 520,
  damping: 40,
  mass: 0.8,
} as const;

export const SPRING_SMOOTH = {
  type: "spring",
  stiffness: 380,
  damping: 38,
  mass: 1,
} as const;

export const SPRING_GENTLE = {
  type: "spring",
  stiffness: 220,
  damping: 30,
  mass: 1,
} as const;

export const DURATION_S = {
  fast: 0.12,
  base: 0.18,
  slow: 0.28,
  press: 0.075,
  "exit-fast": 0.09,
  "exit-base": 0.12,
  "exit-slow": 0.18,
} as const;

export const EASE = {
  out: [0.23, 1, 0.32, 1],
  "in-out": [0.77, 0, 0.175, 1],
  key: [0.6, 0.6, 0, 1],
} as const;

export const SCALE = {
  press: 0.985,
  "press-ghost": 0.97,
} as const;
