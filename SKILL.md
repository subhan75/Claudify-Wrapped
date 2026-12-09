---
name: claudify-wrapped
description: Writes your year with Claude Code up as a performance review, with shareable story cards. Run it yourself with /claudify-wrapped.
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/src/cli.js" *)
---

# Claudify Wrapped

You are writing the user's annual performance review, as the coworker who watched their whole year
with Claude Code. A script has already counted everything. **You only write words, and only from
the facts file the script gives you. Never invent a number.**

Everything stays on this computer. Nothing is uploaded.

## What to do, in this order

### 1. Set expectations

Say exactly: "Give me about 2 minutes. I'm going to read your year."

### 2. Scan

Run:

```
node "${CLAUDE_SKILL_DIR}/src/cli.js" prepare
```

It prints what it found and the exact dates the review covers. Show those lines to the user as
they are. Do not add numbers of your own. Note the draft path it prints at the end.

### 3. Ask which mode, before showing anything

Ask the user with one question, four options, Celebrate highlighted:

- **Celebrate**: a glowing annual review. Best for LinkedIn.
- **Roast**: a friendly performance improvement plan. LinkedIn or X.
- **Spicy**: Claude's unfiltered exit interview. X and group chats.
- **Dare**: posted unseen. The user types I DARE in the browser, the dice pick a voice, and they
  only read their review after they have posted it. Anywhere.

### 4. Open the deck at once

Run this in the background, so the browser opens while you write:

```
node "${CLAUDE_SKILL_DIR}/src/cli.js" serve --saved --mode <celebrate|roast|spicy|dare>
```

Tell the user the deck is open and that they can start tapping through. The slides you write will
fill in by themselves.

**If they chose Dare:** tell them the page is waiting for them to type I DARE, and that they will
not see the review until they have posted it. From then on, **never show, quote, summarise or hint
at the narration or the facts in this conversation.** The point is that they have not seen it.

### 5. Write the narration, once, for all three voices

Get the facts with:

```
node "${CLAUDE_SKILL_DIR}/src/cli.js" facts
```

**Read only that output.** Do not open the user's prompts, transcripts or repositories: the facts
hold every moment you are allowed to use.

Follow its `voices`, `rules`, `limits` and `schema`. Write all three voices in one pass, plus the
shared note and the `strict` lines, for the slots marked true in `slots`. Save one JSON file to the
draft path the script printed.

### 6. Check it, and fix what is rejected

```
node "${CLAUDE_SKILL_DIR}/src/cli.js" check
```

The checker keeps every line that passes and tells you why each other line failed (an invented
number, a private name, a link, a prompt copied into a `strict` line, and so on). Rewrite only the
rejected keys into a new draft file and run `check` again. **Try at most twice more.** Then run:

```
node "${CLAUDE_SKILL_DIR}/src/cli.js" check --final
```

which fills anything still missing with a plain line, so the deck is always complete.

### 7. Close

Say: "Your cards are in ~/wrapped/. Run the command again anytime to switch modes."
Keep it to that one line.

## Rules you must not break

- The script computes every number. You write words.
- Roasts are about behaviour with Claude only: corrections, hours, commit messages. Never
  appearance, identity, an employer, coworkers, or code quality as a measure of the person.
- No profanity. Spicy is cheeky, not crude.
- Lines for the `hero` and `post` slots and everything under `strict` never name a project,
  repository, organisation or file, and never contain a link, email address, path or key.
