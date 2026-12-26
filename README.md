# ChroMaJong — a Mahjong x Set tile game

_Formerly MauveJaune; the folder keeps the old name._ A tile game that mixes
Mahjong's draw, discard and claim with Set's "all the same or all different"
matching. It's an analog game meant for real tiles; this app is a design
prototype for working out the rules, not a production app.

The full history of what was built and decided is in `docs/CHANGELOG.txt`.
The current status and plans are kept in the project's own working docs,
outside this repository. This README is only a pointer.

## How to run it

Open https://chromajong.vercel.app/. Vercel builds it from this repository
(`prototype/lexijong-ai-studio`) on every push to main. Use the DEV button,
or add `?dev=1`, for the dev panel and the dev-only pages (DECK EDIT, Hand
Visualizer, Sketchpad, 3D table). Testing happens on the deployed site only,
not on a local server.

## Project structure

```
├── README.md                  this file
├── vercel.json                Vercel build settings
├── api/                       Vercel functions (saves, dev settings)
├── prototype/
│   └── lexijong-ai-studio/    the app (React/Vite + TypeScript); must not move
├── docs/                      CHANGELOG.txt, game design, mechanics brief,
│                              simulation reports
├── sim/                       simulation scripts
├── tools/                     small Node scripts (decode saves, list annotations)
└── archive/                   original lexijong.zip and superseded docs
```

## Known limitations

Online multiplayer doesn't run on Vercel. Rules and points are still being
tuned.

## Roadmap

No separate roadmap. See `docs/CHANGELOG.txt` for what has been built.
