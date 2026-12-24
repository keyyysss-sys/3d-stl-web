/** One flat projection, shared by the script that draws the dots and the page that places people on them. */
const WEST = 112.6, EAST = 154.1, NORTH = -10.2, SOUTH = -44;
const SQUASH = Math.cos((27 * Math.PI) / 180);
export const MAP = { ratio: ((EAST - WEST) * SQUASH) / (NORTH - SOUTH) };
/** Position as a share of the map's width and height, or null for islands outside the frame. */
export function project(lat: number, lng: number): { x: number; y: number } | null {
  const x = (lng - WEST) / (EAST - WEST), y = (NORTH - lat) / (NORTH - SOUTH);
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}
