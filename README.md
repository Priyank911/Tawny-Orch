# Tawny Orch

A pixel office for the AI coding tools you already have. You write a task, the CEO reads it, wakes only the people it needs, and they walk to their desks and do the work in your project folder. Everyone else sleeps and uses no tokens.

![The office: Max and Mia walk to their desks while the others sleep](docs/images/office.png)

## Start

You need Windows 10 or 11, Git, and at least one of these tools, installed and signed in: Claude Code, Codex, Gemini CLI, OpenCode, Cursor Agent, Antigravity or Qwen Code.

Get the installer from [Releases](https://github.com/Priyank911/Tawny-Orch/releases) and read the [install notes](docs/INSTALL-PREVIEW.md). To run from source, use Node.js 22 and pnpm 10:

```powershell
pnpm install
pnpm dev
```

## Play

1. **New office**: choose a project folder. Offices you made before are listed on the right.
2. **Build your team**: 2 to 8 people, always with one CEO. Give each one a job, an AI tool and a brain size (big, medium or small model), or type an exact model name.
3. **Write a task** in the box at the bottom. The team waits in the hall until you do.
4. Watch, or minimize. If someone gets stuck, you decide: try again, use another AI, skip that part, or stop.

Click a person to see what they are doing. The **Quest log** keeps every task with its files, tokens, logs and badges. F11 switches full screen.

![Building a team](docs/images/team-room.png)

## How it saves tokens

- Only the CEO starts. Its plan names who is needed, and only those people start an AI tool. A sleeping person is not a waiting process, it is no process.
- The CEO can answer simple questions alone.
- Each person gets their own short brief and the results they depend on, not the whole conversation.
- The CEO can ask for a smaller model than a person normally uses, never a bigger one.

## What keeps it safe

- After every job the app checks the result: changed files, secrets, protected paths, and whether a read-only job stayed read-only. A failed check goes back to the same person with the reason.
- Work happens directly in your project folder. Tawny Orch does not commit or push it, so review the changes in Git.
- People who write files work one at a time. Up to two readers can work together.
- If a tool runs out of quota or is signed out, another installed tool takes over. If the CEO cannot plan, simple rules pick the best worker.
- If you close the window while the team works, it carries on in the tray. If the app stops halfway, the task is there next time and asks you what to do.

Tasks, logs and teams stay on this PC. The AI tools send your task and code to their own providers, under your own accounts and limits.

## Work on the code

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run with live reload |
| `pnpm typecheck` | Check types |
| `pnpm build`, then `pnpm test` | Run the tests. Some check the built app, so build first |
| `pnpm art` | Draw the icon and cursors again. `scripts/make-digits.py` draws the digits |
| `pnpm package:win` | Build the Windows installer into `release/` |

Set `TAWNY_DESKTOP_UI_TEST=1` to include the tests that open the real window. [Architecture](docs/ARCHITECTURE.md) explains how the parts fit together.

All art is drawn by code in this repository. The fonts are Press Start 2P and Pixelify Sans, under the SIL Open Font License ([licenses](public/licenses)). Tawny Orch is not connected to Minecraft or Mojang.
