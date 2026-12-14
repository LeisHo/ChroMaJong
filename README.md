# ChroMaJong

_Formerly called MauveJaune. The project folder keeps the old name._

A tile game that blends **Mahjong** (draw, discard, claim, build a winning hand) with **Set** (tiles with four properties; three tiles form a set by how their properties match or differ).

## Folder layout

| Path | What it is |
|---|---|
| `docs/GAME_DESIGN.md` | Game design doc: concept, tiles, rules as implemented in the prototype, open questions |
| `docs/ROADMAP.md` | Status, next steps, ideas |
| `prototype/lexijong-ai-studio/` | Source of the LexiJong prototype (Google AI Studio export), copied unchanged from `lexijong.zip` |
| `archive/lexijong.zip` | The original upload, kept intact |

## The prototype

The zip is a React 19 + Vite + Express/WebSocket app named **LexiJong** with two editions:

- **Mauve** (the default edition) — the Mahjong × Set game this project is about. Code: `shared/mauveEngine.ts`, `shared/mauveTypes.ts`, `server/mauveRoomHandler.ts`, `src/components/Mauve*.tsx`, `src/hooks/useLocalMauveGame.ts`.
- **LexiJong** — an earlier Mahjong × Scrabble word edition with themed lexicons. Code: `shared/gameEngine.ts`, `shared/lexicons.ts`, `src/components/TableArena.tsx`, etc.

Play modes: solo vs bots, pass-and-play, online rooms (2–6 players).

### Running it

```
cd prototype/lexijong-ai-studio
npm install
npm run dev
```

The bundled `README.md` and `.env.example` mention a `GEMINI_API_KEY`, but no source file imports the Gemini SDK, so the key does not appear to be needed. (Unverified: the app has not been run yet.)
