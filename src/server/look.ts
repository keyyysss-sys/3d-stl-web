import { schema } from "./db";
import { whileListed } from "./files/listed";

const { designs: D, modelAnalyses: A } = schema;

/** What a print looks like in a list: the design's own picture, or the part's proportions when it has none. */
export type Look = { src: string | null; tint: string | null; size: [number, number, number] | null; /** Only they may open the picture. */ own?: boolean };

/** Goes into a `select` that joins the design and the analysis of the file, and comes back out through `withLook`. */
export const LOOK = { imagePath: D.imagePath, imageFileId: whileListed(D.imageFileId), tint: D.tint, x: A.sizeX, y: A.sizeY, z: A.sizeZ } as const;
type RawLook = { imagePath: string | null; imageFileId: string | null; tint: string | null; x: number | null; y: number | null; z: number | null };

export function withLook<T extends RawLook>({ imagePath, imageFileId, tint, x, y, z, ...rest }: T) {
  return { ...rest, look: { src: imagePath ?? (imageFileId ? `/api/files/${imageFileId}` : null), tint, size: x && y && z ? [x, y, z] : null } as Look };
}
