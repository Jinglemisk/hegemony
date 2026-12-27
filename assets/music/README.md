# Hegemony Music Library

Drop audio files here and Hegemony picks them up automatically — no TypeScript edits needed.

## Folder layout

Each subfolder corresponds to one adaptive gameplay mood:

- `lobby/` — Lobby anticipation (floating 3D islands before the match)
- `peace/` — Peaceful polis-building turns
- `assembly/` — Assembly political debate and voting
- `crisis/` — Unrest, Plague, Drought, Hunger, Riot, or Revolt tension
- `threat/` — Victory-threat countdown urgency (a rival is poised to win)

Files placed directly at the root of `assets/music/` are eligible for **all** moods.

## Supported formats

`.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`, `.webm`

## Naming convention

Leading numbers set the default play order and are stripped from the displayed title:

- `01-olive-groves.mp3` → **Olive Groves**
- `02-marble-and-salt.mp3` → **Marble and Salt**

## Optional metadata (`tracks.json`)

`tracks.json` is optional. Use it to customize a track's display title, assign a track to
multiple moods, trim volume (`gainDb`), or disable a built-in track (`enabled: false`).

## Helpful commands

- `npm run music:list` — List all discovered tracks grouped by mood
- `npm run music:sync` — Add newly dropped files to `tracks.json` (add `-- --prune` to remove deleted files)
- `npm run music:check` — Verify every mood has at least one enabled track and no manifest links are broken

