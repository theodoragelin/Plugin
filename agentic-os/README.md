# Agentic OS

A home screen for your life and work: your Obsidian vault as a living web, with Claude Code behind it. It runs on your own computer and is reachable only from there.

## Start

You need Node 22+, and Claude Code signed in.

- **Mac:** double-click `Agentic OS.command`.
- **Terminal:** `npm install && npm start`, then open http://127.0.0.1:3217.
- **Try it first with an invented vault:** `npm run demo`, then open http://127.0.0.1:3218.

It finds your vault from Obsidian's own list. Change it, your name, the look and your countdowns in Settings. To see it inside Obsidian, turn on the core plugin *Web viewer* and open the address in a tab.

## What it does

| Part | How it works |
|---|---|
| **The web** | Every dot is a real note and every line a real link. Bright notes changed lately. *Sphere* groups by folder or topic; *Galaxy* puts the newest notes in the centre. Notes light up while Claude Code reads or edits them, in this app or in any other terminal on the computer. |
| **Needs you** | Reads the `## Needs …` list in `wiki/hot.md`. Done, Reply and Drop each write one new note to `inbox/`. |
| **Focus areas** | Reads `## Current focus` in the same note. Picking one shows its part of the web. |
| **Ask** | By voice or text, English or Norwegian. Cheapest route first: local rules (instant), then Haiku (can only read the vault), then a real Claude Code terminal. |
| **Skills** | Built-in workflows from `prompts/`, plus your personal, vault and plugin skills. |
| **Calendar, channels, headlines** | *Refresh numbers* has Claude read them with the connectors you already have, and saves them to `data/live.json`. |

Things to say: "bring up the match prep hub", "what needs me", "remember that …", "run plan today", "show me the galaxy".

## Voice

Whisper listens and Kokoro speaks, both in the browser on your computer. The first use downloads about 400 MB of code and models from jsDelivr and Hugging Face. Recordings are never uploaded. Kokoro has no Norwegian voice, so Norwegian answers use the computer's own.

## Safety

- The app itself writes only new files, only in the vault's inbox folder. It never edits or deletes a note.
- Quick answers run with read-only tools. Bigger jobs open a terminal with Claude Code's normal permission prompts on.
- The server listens on 127.0.0.1 and refuses requests from other websites.
- Notes offloaded to iCloud show as dim dots. They are never opened, so nothing is downloaded behind your back.
- Settings and personal data live in `data/`, which git ignores.

## Make it yours

Add a workflow: put a Markdown file in `prompts/` with a `title`, a `description` and the instructions. `{{INBOX}}` becomes your inbox folder. Add your own background as `data/wallpaper.jpg`.

Tests: `npm test`.
