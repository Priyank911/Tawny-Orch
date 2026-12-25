# Architecture

Three processes, one direction of trust:

```
renderer  (src/renderer)      draws the office, holds no secrets, no Node access
   |  window.tawny            typed bridge, src/preload
main      (src/main)          windows, tray, updates, offices, input validation
   |  JSON messages           src/main/daemon
engine    (utility process)   plans, starts AI tools, checks their work, saves runs
```

| Folder | Holds |
| --- | --- |
| `src/shared` | Types and zod schemas used by every process. `team.ts` is the cast and their skills |
| `src/main` | `index.ts` boots, `ipc.ts` validates every request, `offices.ts` stores folders and teams, `window.ts`, `updates.ts` |
| `src/main/agents` | One adapter per AI tool: arguments, output parsing, model flags, token counts |
| `src/main/detect` | Which tools are installed |
| `src/main/orchestrator` | The engine: `team.ts` (who gets work), `engine.ts` (running it), `gates.ts` (checking it), `router.ts`, `store.ts` |
| `src/main/daemon` | Runs the engine in its own process and restarts it if it stops |
| `src/renderer/world` | The office itself: `map.ts` (rooms, paths), `world.ts` (walking), `scenery.ts` and `people.ts` (art), `render.ts` |
| `src/renderer/game` | Turns task data into moods, levels and badges. Never invents state |
| `src/renderer/screens`, `ui` | Title, team room, office, quest log, options |

## A task, step by step

1. Main checks that the folder is a saved office with a team and Git, and that no other task is open there.
2. The run starts with one stage, `ceo-plan`. It is read-only.
3. The CEO's answer contains `assignments`. `team.ts` cleans it: at most 6 jobs, unknown names go to the best match, a job may wait only for earlier jobs. An empty list means the CEO answered the task itself. No usable list twice in a row, or a broken CEO tool, means simple rules choose one worker.
4. `nextBatch` picks what can start: one writer alone, or up to two readers together. Writers never overlap, because the checks compare the folder before and after each job.
5. Each job gets a contract with its brief and the checked results it depends on. The adapter starts the tool in the project folder.
6. The checks run. Pass: the next job starts. Fail: the same person tries again with the reason. Still failing: the run becomes `escalated` and waits for a person.

A tool that hits its quota, is signed out or is not installed is replaced by another installed one, at most twice per task. After that a person is asked.

## When things go wrong

| Problem | What happens |
| --- | --- |
| The engine process stops | Main restarts it up to three times. Jobs that were running become "needs you", never silently repeated |
| The window crashes | It reloads. Runs are not affected |
| A saved list or config is damaged | It is left as it is and reported. It is never overwritten |
| A tool floods its output | Output is capped, and the office shows at most one bubble per person every 1.2 seconds |
| The window is hidden | Drawing stops. Work continues |
| Drawing fails | A message replaces the picture, and the quest log keeps working |

Data lives in `%APPDATA%\tawny-orchestration`: `orchestrator/projects.json` (offices), `orchestrator/runs/` (tasks, contracts, logs, reports), `preferences.json` and logs.

## Releases

A `vX.Y.Z` tag that matches `package.json` starts `.github/workflows/release.yml`. It tests, packages the installer and publishes it with `latest.yml`, which installed copies read through electron-updater. The previous design notes are in [archive](archive).
