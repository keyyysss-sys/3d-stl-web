/** How long to leave it before asking again: `first` for the first ten times, then longer and longer, up to 20 seconds. */
export const pause = (first: number, asked: number) => Math.max(first, Math.min(20_000, first * 1.3 ** Math.max(0, asked - 10)));
