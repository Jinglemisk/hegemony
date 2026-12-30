# Lemme — Pre-Launch Checklist & Dependency Map

Segmented JSON source of truth and standalone HTML compiler for Hegemony's 86-item pre-launch checklist and dependency graph.

## Layout

| Path                    | Purpose                                                                                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lemme/items/<ID>.json` | One file per checklist item (status, notes, evidence, acceptance criteria, hard blockers). Edit only your item's file for zero merge conflicts across parallel PRs.        |
| `lemme/meta.json`       | Graph topology and shared metadata: 5 parallel tracks (A–E), 6 P0 launch waves, 8 pillars, journey stages, and soft-ripple edges.                                          |
| `lemme/index.json`      | Generated slim planning index (IDs, status, priority, effort, deps, unblocks, soft touches, wave, and `file` pointers) for fast agent triage without loading all 86 specs. |
| `lemme/template.html`   | Standalone interactive UI shell (dependency graph, checklist, tracks & waves).                                                                                             |
| `lemme/build.mjs`       | Zero-dependency Node compiler that validates references/DAGs and compiles `lemme/index.json` + `lemme/index.html`.                                                         |
| `lemme/index.html`      | Generated self-contained browser dashboard compiled from `meta.json`, `items/*.json`, and `template.html`.                                                                 |

## Workflow

- **Planning / triage:** Read `lemme/index.json` to inspect ready items, waves, blockers, and status across all 86 items.
- **Implementing an item:** Read only `lemme/items/<ID>.json` for full player pain, verified evidence, AAA benchmark, and acceptance criteria.
- **Updating status or notes in git:** Edit `"status"` (`"todo"`, `"wip"`, `"done"`, or `"deferred"`) and `"notes"` in `lemme/items/<ID>.json`. Because each item lives in its own file, parallel branches/PRs do not collide.
- **Rebuilding the viewer & index:**

```bash
npm run checklist:build
```

## Browser overrides vs. git baseline

`lemme/index.html` uses each item's `status` and `notes` from `lemme/items/<ID>.json` as the baseline. Edits made inside the browser are stored as `localStorage` overrides on top of that baseline, and can be cleared per item (**Reset to JSON**) or globally (**Reset Local**) to fall back to the repository JSON state.
