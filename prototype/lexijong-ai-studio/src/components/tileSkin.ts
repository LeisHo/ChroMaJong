import { createContext } from 'react';
import type { ReactNode } from 'react';

/**
 * Lets a host (the sketcher's test play) draw the game's tiles with its own glyphs.
 * Returns the glyph for a game tile, or null to keep the normal drawing.
 */
type SkinTile = { key: string; color: string; count: number; shape: string; special?: string };
export type TileSkin = ((tile: SkinTile, size?: string) => ReactNode | null) & {
  /** True when the skin draws the tile's whole border itself (a hatched border ring), so the game's frame border is hidden. */
  noBorder?: (tile: SkinTile) => boolean;
};
export const TileSkinContext = createContext<TileSkin | null>(null);
