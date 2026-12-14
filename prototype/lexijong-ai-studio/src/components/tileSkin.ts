import { createContext } from 'react';
import type { ReactNode } from 'react';

/**
 * Lets a host (the sketcher's test play) draw the game's tiles with its own glyphs.
 * Returns the glyph for a game tile, or null to keep the normal drawing.
 */
export type TileSkin = (tile: { key: string; color: string; count: number; shape: string; special?: string }) => ReactNode | null;
export const TileSkinContext = createContext<TileSkin | null>(null);
