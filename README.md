# ⚽ LibreTactics

**Free, open-source football tactics board with 2D/3D views, animations and a session planner.**

LibreTactics is an original, independent project — a free alternative for coaches who want to design
drills, tactics and training sessions without subscriptions or paywalls. It is *not* affiliated with
or derived from any proprietary software.

![License](https://img.shields.io/badge/license-MIT-green) ![Status](https://img.shields.io/badge/status-alpha-orange)

## Features

- **Multi-sport** — football/soccer (105×68 m), **volleyball** (18×9 m with net and attack lines) and **basketball** (28×15 m with keys, three-point arcs and hoops), in both 2D and 3D
- **2D and 3D editor** — draw on a 2D canvas or a full 3D pitch (Three.js), switch at any time
- **8 camera angles** — top down, broadcast, behind goal, sideline, goalkeeper (left/right), close-up, corner (auto-scaled per sport)
- **Pitch options** — full pitch / half / third, zone layouts (3 zones, 4 zones, half-spaces, positional play), grass styles, print-friendly white pitch, lines and goals on/off
- **Players** — 4 teams with colors, names, direction and actions (run, dribble, pass, shot) in every direction
- **Equipment** — cones, balls, goals, mannequins, poles, benches
- **Drawing tools** — straight / dashed / curved lines with arrows, rectangle and circle highlighters, text
- **Animation** — keyframe-based: capture frames, play, loop and export as **WebM video**
- **Exports** — JPEG of the current view, **PDF** with training notes (objective, description, coaching points, progression), session planner PDF
- **Library & files** — save/load drills as JSON files or to a local library (browser storage), autosave
- **Undo/redo, copy/paste, lock, zoom/pan**, keyboard shortcuts
- **Italian and English UI** — works fully offline in the browser

## Getting started

```bash
npm install
npm run dev      # http://localhost:5173
```

Production build:

```bash
npm run build    # outputs static site to dist/
npm run preview
```

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| Drag | Move selected object |
| Right-drag / Alt-drag | Pan the pitch |
| Wheel | Zoom |
| `Ctrl+C` / `Ctrl+V` | Copy / paste |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Del` | Delete selection |
| `Esc` | Deselect |

## Tech stack

- [TypeScript](https://www.typescript.org) + [Vite](https://vitejs.dev)
- [Three.js](https://threejs.org) for the 3D pitch
- Canvas 2D for the 2D editor
- [jsPDF](https://github.com/parallax/jsPDF) for PDF export
- No backend, no account, no tracking — everything runs in your browser

## Roadmap

- [ ] Volleyball/basketball-specific actions and rotations
- [ ] Tablet/PWA support with touch gestures
- [ ] More player actions (feints, pressing, coverage)
- [ ] Freehand drawing smoothing
- [ ] Session planner layouts (1/2/4 diagrams per page)
- [ ] Video export as MP4 via ffmpeg.wasm
- [ ] Optional cloud sync (self-hosted)

## Contributing

PRs are welcome! Please open an issue first to discuss bigger changes.

## License

[MIT](./LICENSE) — LibreTactics contributors, 2025.
