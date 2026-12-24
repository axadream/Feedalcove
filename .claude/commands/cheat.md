---
description: Commands for this project and what to type next
---
Read only `## Current batch` and the first unchecked task in `.claude/state/plan.md`; reply in <=6 lines: where I am now, the one command to type next and why, then the cheat card. Read nothing else, run nothing, change nothing.

## Commands
- Session start: `/resume-work`; `/resume` only if the last session ended mid-batch
- Next task is unrelated: `/clear <name>`; mid-task in a long session: `/compact keep state paths, task ID, open decisions`
- Wrong direction: `Esc`, then `/rewind`; side question: `/btw <question>`
- Hard bug (focus, sync): `/effort high`, then `/effort medium`
- See changes: `/diff`; slow replies: `/context`, then `/mcp` to disable unused servers
- After a batch: `/alepax-devkit:learn`, then `/alepax-devkit:learn trace <slug>`
- Before a new feature: `/alepax-devkit:module` (what is already built), `/alepax-devkit:cc-prompt issues` (mistakes that repeat)
- After a feature works: `/alepax-devkit:module save <feature>`
- Now and then: `/skill-doctor`, `/doctor prompt-audit`, `/usage`; `/fewer-permission-prompts` if Claude keeps asking for approval
- Improve the skills: `/alepax-devkit:cc-prompt update` or `/alepax-devkit:learn update` (changes nothing without a yes)

## Cheat card
1. `/resume-work`: start
2. `/clear <name>`: next task
3. `/alepax-devkit:learn`: understand what was built
4. `Esc`, `/rewind`: undo a wrong turn
5. `/cheat`: this card
