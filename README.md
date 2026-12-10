# Claudify Wrapped

Your year with Claude Code, written up as a performance review by the coworker who watched you all
year. It reads your local Claude Code data and your git history, shows you a 15-slide deck, and
gives you a story card and a post to share. Everything runs on your own computer.

[![Watch the 35-second launch video](media/launch-poster.jpg)](media/claudify-wrapped-launch.mp4)

*The 35-second launch video (click to play). It uses made-up sample data. Music: Sascha Ende
(CC BY 4.0).*

**Install it by pasting this into Claude Code:**

```
Install the wrapped skill from github.com/subhan75/Claudify-Wrapped into my Claude Code skills folder, then tell me the command to run it.
```

## What you need

- [Claude Code](https://code.claude.com)
- [Node.js](https://nodejs.org) 20 or newer. Check with `node --version`.
- [git](https://git-scm.com)
- A web browser

There are no packages to install.

## Install

### As a skill

Paste the line above, or clone it yourself.

macOS and Linux:

```sh
git clone https://github.com/subhan75/Claudify-Wrapped ~/.claude/skills/claudify-wrapped
```

Windows (PowerShell):

```powershell
git clone https://github.com/subhan75/Claudify-Wrapped "$env:USERPROFILE\.claude\skills\claudify-wrapped"
```

If you have set `CLAUDE_CONFIG_DIR`, clone into the `skills` folder inside it instead.

Then type **`/claudify-wrapped`** in Claude Code.

### As a plugin

```
/plugin install claudify-wrapped --marketplace subhan75/Claudify-Wrapped
```

On Claude Code versions older than 2.1.275, run `/plugin marketplace add subhan75/Claudify-Wrapped`
and then `/plugin install claudify-wrapped@claudify-wrapped`.

Then type **`/claudify-wrapped:claudify-wrapped`**.

## Run it

Type the command. Claude:

1. reads your data and tells you exactly which dates it found,
2. asks which mode you want, before showing anything,
3. opens your review in your browser as a sealed, confidential file. Press and hold the seal (or
   hold Space) to break it. The file fills in with your days, sessions and first prompt of the
   year, then **Read the full review** takes you through the slides. **Skip to the review** goes
   straight there. Dare mode opens with its own sealed envelope instead,
4. writes your review while you tap through. This takes about two minutes, and the slides fill in
   by themselves.

| Mode | Your review becomes | Best for |
| --- | --- | --- |
| Celebrate | A glowing annual review | LinkedIn |
| Roast | A performance improvement plan | LinkedIn, X |
| Spicy | Claude's unfiltered exit interview | X, group chats |
| Dare | Posted unseen: you type `I DARE`, dice pick the voice, and you read it after you post | Anywhere |

The last slide is the share screen. Edit any line on the card or in the post, tick the box to say
you have checked it, and save. You get:

- `~/wrapped/cards/claudify-wrapped-2026-<mode>.png`, a 1080 × 1920 story card
- `~/wrapped/posts/claudify-wrapped-2026-<mode>.txt`, your post

**Post to LinkedIn** saves both, copies the post, shows the card in its folder and opens LinkedIn.
You attach the card and paste the post yourself. Nothing is posted for you.

## Privacy

- **Nothing leaves your computer.** No uploads and no telemetry. The page loads nothing from the
  internet, and the local server only answers this computer, with a one-time key.
- **What it reads:** Claude Code's prompt history, saved sessions and usage totals in `~/.claude`,
  and the commit history of the repositories Claude worked in. It never changes them. It does not
  fetch or pull.
- **What it writes:** only the `~/wrapped` folder, plus one optional setting (below).
- **Who writes the review:** your own Claude Code session, from a small facts file of numbers and
  a few short moments. It never reads whole conversations. A checker rejects any line with a number
  the script did not count, a project name, a link, an email address, a path or a key.
- **Before you share:** keys, emails, links, file paths and project names are taken out of the card
  and the post, and you are told what was removed. You can allow a project name back in, one at a
  time.
- **The opening file** shows your first prompt of the year, on your screen only. It never goes on
  the card or in the post, and if it contains a key, email, link, path or project name it is
  replaced with "Contents withheld."
- **Dare mode** uses lines written without any of your prompts, and blocks every project name.
- **Make 2027 complete** is an optional button on the 2027 slide. Claude Code deletes saved sessions
  after 30 days by default. This button sets `cleanupPeriodDays` to 400 in your Claude Code
  settings, so next year's review covers the whole year. It shows the exact change first, changes
  nothing else, and keeps a copy of the original in `~/wrapped/backups`. Old conversations stay on
  your computer for longer, and they can contain private information.

## Good to know

- Saved sessions usually go back about 30 days, while prompt history and git go further. Every
  slide says which dates its numbers cover.
- Commits count only if they are on this computer. Run `git pull` in your clones first.
- "Made with Claude" means the commit has Claude's `Co-Authored-By` line.
- Only this computer is read.

## Troubleshooting

- **"node" is not recognised:** install Node.js 20 or newer, then open a new terminal.
- **The browser did not open:** copy the address printed in the terminal into your browser.
- **No commits found:** Wrapped only looks at repositories Claude Code has worked in, on this computer.
- **Undo "Make 2027 complete":** copy `~/wrapped/backups/settings.before.json` back to
  `~/.claude/settings.json`.

## Uninstall

Delete `~/.claude/skills/claudify-wrapped`, or run `/plugin uninstall claudify-wrapped`. Delete
`~/wrapped` to remove your saved review.

## Developing

```sh
npm ci --prefix tests   # browser-test tool, for development only
npm run setup           # turn on the repository's git hooks (once per clone)
npm test                # needs Google Chrome or Microsoft Edge for the browser tests
npm run scan:public     # check nothing private is in the files or their history
```

Tests use a throwaway home folder and made-up data. They never read your real `~/.claude`. Every
change is tested on Windows and macOS, with Node.js 20 and 24.

## Licence

MIT. See [LICENSE](LICENSE).
