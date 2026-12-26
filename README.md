# ChroMaJong — a Mahjong x Set tile game

_Formerly MauveJaune; the folder keeps the old name._ A tile game that mixes
Mahjong's draw, discard and claim with Set's "all the same or all different"
matching. It's an analog game meant for real tiles; this app is a design
prototype for working out the rules, not a production app.

See `docs/PROJECT_SUMMARY.txt` for the current state and
`docs/PROJECT_PROGRESS.md` for what's being worked on right now. This README
is only a pointer.

## How to run it

Open https://chromajong.vercel.app/. Vercel builds it from GitHub
LeisHo/ChroMaJong (`prototype/lexijong-ai-studio`) on every push to main.
Add `?dev=1`, or use the DEV button, for the dev panel and the dev-only pages
(DECK EDIT, Hand Visualizer, Sketchpad, 3D table). Testing happens on the
deployed site only, not on a local server.

## Project structure

```
MAUVEJAUNE/
├── CLAUDE.md                  map and gotchas for AI sessions
├── README.md                  this file
├── api/                       Vercel functions (GitHub saves, dev settings)
├── prototype/
│   └── lexijong-ai-studio/    the app (React/Vite + TypeScript); must not move
├── docs/                      PROJECT_SUMMARY.txt, CODE_SUMMARY.txt,
│                              PROJECT_PROGRESS.md, CHANGELOG.txt, HANDOFF.md,
│                              GAMEPLAY_ANALYSIS_LOG.md, design and sim reports
├── tools/                     small Node scripts (decode saves, list annotations)
├── data/                      source sound recordings (local copy only, not in the repo)
└── archive/                   original lexijong.zip and superseded docs
```

The Claude project files also hold `sim/` (simulations), `saves/` (backups of
Leis's saves) and `analysis/` (odds and design studies).

## Known limitations

See `docs/PROJECT_SUMMARY.txt`, Known Limitations.

## Roadmap

No separate roadmap. See `docs/PROJECT_PROGRESS.md` for what's next and
`docs/CHANGELOG.txt` for the full history.
