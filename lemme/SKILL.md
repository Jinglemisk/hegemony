---
name: lemme
description: Work with a repo's lemme work map (the lemme/ folder of items such as AUD-01, with tracks and dependencies). Use when asked to set up, adapt or update a lemme map from a project's notes, roadmap or issues; to work on an item by its ID; to see what is ready, blocked or done; to ask the owner a question; or to show a running preview.
---

# lemme

A repo's `lemme/` folder is its work map: one JSON file per item, grouped into
tracks, linked by dependencies. The owner reads it as a page in the browser
(`lemme open`) and steers from there. You read and change it with the `lemme`
command. These instructions are the same for every agent.

Pick the part you need:

- **Set up a map**: turn a project's notes, roadmap and issues into items.
- **Work on an item**: you were given an ID such as `AUD-01`.
- **Keep the map true**: the plan changed.

If the `lemme` command is missing, you can still edit the files by hand from the
schema at the end. Say so in your report, because nothing was validated.

## Set up a map

1. Run `lemme init` if there is no `lemme/project.json`.
2. Read what the project already says about its future: roadmap, plans, open
   questions, TODO files, and open issues (`gh issue list`). Read the code only
   to settle whether something is already done. Do not invent work: every item
   must trace back to something you read. Put that source in `details`.
   Leave out work that has already shipped, unless an open item depends on it.
   If a document says something is done and the code disagrees, tell the owner.
3. Choose 2 to 7 tracks: strands of work that can move at the same time without
   editing the same files. Audio and onboarding are tracks. "Phase 1" is not,
   because dependencies already give the order. Write them into
   `lemme/project.json`, each with an `id`, a `name` and a one-character `letter`,
   and add a one-line `description` of the project.
4. Check `setup` (what a fresh checkout must run) and `preview.command` (what
   serves the app) in the same file. `lemme init` guessed them from the repo's
   scripts. Correct them, or remove one that has nothing to run yet.
5. Give each item an ID: a short prefix for its topic and a number, such as
   `AUD-01`. Keep any IDs the project already uses. A track can hold several
   prefixes.
6. Write the items as one JSON list and add them together, so they can refer to
   each other: `lemme add --json items.json` (or `-` for stdin). Nothing is
   written unless all of them are valid. Delete the list afterwards.
7. Run `lemme check` until it is clean, then `lemme ready`. If the first few
   ready items are not what the owner would start with, fix the priorities.
8. Where two sources disagree, ask with `lemme ask "…" --item SAV-02` and move
   on without waiting. Then report the tracks, the item count and what you left
   out.

Leave the original documents alone unless told otherwise.

**A good item** is one pull request. If it needs the word "and", split it. If it
would take ten minutes, fold it into a neighbour. Most projects
end up with 15 to 100 items; a small one can have five.

- `title`: what will be true or done, in under 80 characters.
- `summary`: why it matters, in one to three sentences.
- `acceptance`: two to six checks that someone else could confirm.
- `priority`: P0 blocks the release, P1 matters, P2 is polish, P3 is last.
- `status`: `todo`, or `deferred` for "someday, not now".
- `size`: S is hours, M is about a day, L is several days.
- `depends_on`: only when the work cannot start without it. "It would be nicer
  after" is not a dependency.
- `touches`: the two can happen in any order but overlap. Say where in `why`.
  Record it on one of the two items; both will show it.

## Work on an item

1. `lemme item AUD-01` prints the full brief. Owner notes win over the rest.
   Read only this item, not the whole map.
2. Always work in a separate git worktree on a new branch whose name includes
   the item ID (for example `git worktree add .worktrees/AUD-01 -b feat/AUD-01`
   from `main`) unless lemme already started you in a dedicated worktree. Never
   edit or commit directly on `main` or the primary checkout. Run the project's
   `setup` command in the new worktree if dependencies are not installed yet.
3. If you were not started by lemme, run `lemme claim AUD-01` from the worktree
   you are working in. The owner then sees who is on it.
4. Follow the repo's own instructions (AGENTS.md, CLAUDE.md, GEMINI.md).
5. Tick criteria as they become true: `lemme set AUD-01 accept=1,3`.
6. If there is something to look at, keep it running and check that
   `lemme preview` prints its address. Start it with `lemme preview --start`, or
   point at another address with `lemme preview --url http://localhost:6006`.
   The owner opens it with one click.
7. When every criterion is met and checked, run `lemme set AUD-01 status=done`.
   Commit the change to `lemme/items/AUD-01.json` with the work, so the map
   turns green when the branch merges. Keep the ID in the branch name or the PR
   title: that is how the PR appears on the item.
8. After the PR has been merged, clean up your worktree and local branch (for
   example `git worktree remove .worktrees/AUD-01`, `git branch -d feat/AUD-01`,
   and `git worktree prune`).

If your sandbox refuses `git worktree`, `git commit`, `git push` or `lemme preview --start`,
request approval the way your tool normally does. Do not look for a way around
it.

Do not set `done` for work you have not verified. Never edit another item's
file, except to add a dependency you discovered.

### Asking the owner

Ask when the answer changes what you build and you cannot find it in the brief,
the notes or the code. Do not ask for permission to continue.

```bash
lemme ask "Should music keep playing during cutscenes?" \
  --options "Yes, quieter|Yes, same volume|No, silence" \
  --context "Each cutscene has its own sound, and both together are loud." --wait
```

The question must make sense to someone who has not seen your screen. `--wait`
prints the answer when it comes. If it says there is no answer yet, continue
with work that does not depend on it, then run `lemme wait Q3`. Answers may also
arrive as a typed message that starts with "Answer to Q3".

### Leaving a note

`lemme say "…"` adds a line to the project's running notes. Use it for things
the owner or the next agent needs: a decision, a surprise, a dead end. Use
`lemme set AUD-01 notes+="…"` when it only concerns one item.

## Keep the map true

- `lemme items --state ready`, `--track audio`, `--priority P0`, `--json`
- `lemme add AUD "Title" --track audio --priority P1 --after AUD-01 --accept "…"`
  takes the next free AUD number.
- `lemme set AUD-07 depends_on+=AUD-02`, `priority=P0`, `status=deferred`
- Work that is dropped or put off is `deferred`, with the reason in `notes`. Shipped work is `done`.
- Whether something is ready, blocked, in progress or in review is worked out
  from dependencies, sessions and pull requests. Never store it.
- Finish with `lemme check`.

## Files

`lemme/project.json`

```json
{
  "schema": 1,
  "name": "My project",
  "description": "One line on what this map covers.",
  "tracks": [{ "id": "audio", "name": "Audio and music", "letter": "A", "color": "#8e44ad" }],
  "setup": "npm install",
  "preview": { "command": "npm run dev" }
}
```

`color` is optional. `lemme/items/AUD-01.json`, where the file name is the ID:

```json
{
  "id": "AUD-01",
  "title": "Play a score that follows the state of the game",
  "status": "todo",
  "priority": "P0",
  "size": "L",
  "track": "audio",
  "group": "Sound",
  "depends_on": [],
  "touches": [{ "id": "HUD-01", "why": "The volume slider sits in the game menu" }],
  "summary": "The game is silent, so wins and losses feel the same.",
  "details": { "Source": "docs/roadmap.md, path 6" },
  "acceptance": [{ "text": "Music changes when a war starts", "done": false }],
  "notes": ""
}
```

`status` is `todo`, `done` or `deferred`. `group`, `details` and `touches` may be
left out. `details` maps any heading you like to text. `notes` belongs to the
owner: add to it, never rewrite it.
