import type { CSSProperties } from "react";

/** The cutting mats people can pick from, and the pale ink each one is printed in. White is easy to read on all of them. */
export const MATS = [
  { id: "green", name: "Green", hex: "#0f5c47", print: "223 233 168" },
  { id: "blue", name: "Blue", hex: "#1f4e8c", print: "205 224 247" },
  { id: "teal", name: "Teal", hex: "#0b6477", print: "196 235 238" },
  { id: "pink", name: "Pink", hex: "#a8325c", print: "255 214 226" },
  { id: "rust", name: "Rust", hex: "#a84420", print: "255 220 196" },
  { id: "black", name: "Black", hex: "#26292c", print: "214 219 224" },
] as const;

export type MatId = (typeof MATS)[number]["id"];
export const MAT_IDS = MATS.map((m) => m.id) as [MatId, ...MatId[]];
export const matOf = (id: string | null | undefined) => MATS.find((m) => m.id === id) ?? MATS[0];
/** Colours everything inside: the surface, its lines and any name tag lying on it. */
export const matStyle = (id: string | null | undefined): CSSProperties => {
  const m = matOf(id);
  return { "--mat": m.hex, "--print": m.print } as CSSProperties;
};
