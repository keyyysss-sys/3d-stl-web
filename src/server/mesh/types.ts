/** Triangle soup in millimetres: 9 numbers per triangle. */
export type Mesh = { positions: Float32Array };

export type MeshReport = {
  triangles: number;
  size: [number, number, number];
  volumeMm3: number;
  areaMm2: number;
  watertight: boolean;
  shells: number;
  openEdges: number;
  flipped: boolean;
};

export class MeshError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export const MODEL_FORMATS = ["stl", "3mf", "obj", "step"] as const;
export type ModelFormat = (typeof MODEL_FORMATS)[number];

export function formatFromName(name: string): ModelFormat | null {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "stp" || ext === "step") return "step";
  return ext === "stl" || ext === "3mf" || ext === "obj" ? ext : null;
}
