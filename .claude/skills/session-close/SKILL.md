---
name: session-close
description: End-of-session routine. Updates docs/STATUS.md and appends a measured entry to docs/efficiency-log.md (tokens, subagent usage, files read, rework, spec gaps). Use at the end of every working session or milestone, before /clear.
---

# Session close

## 1. Update `docs/STATUS.md` (keep it under 60 lines; it is read at the start of every session)
- **Current milestone** and its "done when" criterion (from ARCHITECTURE §11).
- **Done this session:** 3–8 bullets with file paths.
- **Next steps:** an ordered list, each one small enough for one session.
- **Blockers or decisions needed from the user.**
- **Latest perf summary** (one line) and **latest benchmark score** (one line), if they changed.

## 2. Append to `docs/efficiency-log.md`
Copy this template and fill in **measured** values. Write `n/a` if unknown; never guess.
```markdown
### <YYYY-MM-DD> — <milestone> — <one-line goal>
- Outcome: done | partial | blocked — <short note>
- Main session tokens / cost: <from the app usage view or the explain-usage skill, if the user shares it>
- Subagents: <name × calls, total subagent_tokens from each Agent result>
- Files read (approx.): <n>; large reads avoided via: <pp stats / schemas / fixtures>
- Rework: <what had to be redone and why>
- Helped: <skill/agent/doc that saved effort>
- Hurt / missing: <spec gap, unclear rule, missing fixture>
- Setup change proposed: <edit to CLAUDE.md / skill / agent, or none>
```
If a setup change was proposed and is small, apply it now in the same session, and note it in the entry.

## 3. Hand-off
Tell the user in 2–3 sentences what changed and what comes next. Suggest `/clear` before the next milestone.

## Reports (scheduled)
- After M3: write `docs/EFFICIENCY_REPORT.md` with an **interim** section (trends, top 3 savers, top 3 wastes, adjustments made).
- At M9: complete the final report:
  - what worked
  - what did not
  - token cost per milestone
  - the value of each skill and agent
  - a reusable template checklist for future projects
