/**
 * Finds the room on screen where something can be shown beside the game without covering any of it.
 * `x`, `y` = its middle, from -1 to 1 (right and up are positive), `h` = its height as a share of the window height.
 */
export interface Room { x: number; y: number; h: number }

const CELL = 16, GAP = 10;
/** Smaller than this (in pixels, the shorter side) it could not be seen well. */
const LEAST = 84;
/**
 * `shape` = width / height, `most` = the largest height as a share of the window, `near` = where it comes from: of equally good places the closest one wins.
 * `busy` = 0 where nothing is; above 0 where the game is: up to 2 = the closer to the middle of the table, the higher; more = never cover it.
 */
export function roomBeside(width: number, height: number, shape: number, most: number, near: { x: number; y: number }, busy: (x: number, y: number) => number): Room {
  const cols = Math.max(1, Math.floor(width / CELL)), rows = Math.max(1, Math.floor(height / CELL)), what = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) what[j * cols + i] = busy((i + 0.5) * CELL, (j + 0.5) * CELL);
  const biggest = Math.min(most * height, height - 2 * GAP, (width - 2 * GAP) / shape), least = Math.min(biggest, LEAST / Math.min(1, shape));
  let best = { x: width / 2, y: height / 2, h: 0, far: Infinity };
  // If there is no room at all beside the table, the edge of the table has to do, as little of it as possible.
  for (const deep of [0, 1, 1.1, 1.2, 1.35, 1.5]) {
    const sum = new Int32Array((cols + 1) * (rows + 1));
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) sum[(j + 1) * (cols + 1) + i + 1] = sum[j * (cols + 1) + i + 1] + sum[(j + 1) * (cols + 1) + i] - sum[j * (cols + 1) + i] + (what[j * cols + i] > deep ? 1 : 0);
    const free = (x: number, y: number, h: number) => {
      const w = (h * shape) / 2 + GAP, v = h / 2 + GAP;
      if (x - w < 0 || y - v < 0 || x + w > width || y + v > height) return false;
      const a = Math.floor((x - w) / CELL), b = Math.min(cols, Math.ceil((x + w) / CELL)), c = Math.floor((y - v) / CELL), d = Math.min(rows, Math.ceil((y + v) / CELL));
      return sum[d * (cols + 1) + b] - sum[c * (cols + 1) + b] - sum[d * (cols + 1) + a] + sum[c * (cols + 1) + a] === 0;
    };
    for (let j = 0; j <= 2 * rows; j++) for (let i = 0; i <= 2 * cols; i++) {
      const x = (i * CELL) / 2, y = (j * CELL) / 2, far = Math.hypot(x - near.x, y - near.y);
      let h = free(x, y, biggest) ? biggest : 0;
      if (!h && free(x, y, Math.max(4, best.h))) { let lo = Math.max(4, best.h), hi = biggest; while (hi - lo > 2) { const mid = (lo + hi) / 2; if (free(x, y, mid)) lo = mid; else hi = mid; } h = lo; }
      if (h > best.h + 3 || (h > best.h - 3 && h > 0 && far < best.far)) best = { x, y, h: Math.max(h, h > best.h - 3 ? h : 0), far };
    }
    if (best.h >= least) break;
  }
  return { x: (best.x / width) * 2 - 1, y: 1 - (best.y / height) * 2, h: Math.max(20, best.h) / height };
}
