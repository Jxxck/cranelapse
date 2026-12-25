---
name: film
description: Use when the user wants a film, replay, time-lapse or visual recap of a Claude Code session, wants to show or share how something was built with Claude Code, or mentions Cranelapse.
argument-hint: "[session id] [wishes such as: anonymous, German, 30 seconds]"
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/cranelapse.mjs" *)
---

# Film a Claude Code session

Cranelapse turns a session log into one HTML file: a 3D town where files are floors, folders are office buildings and subagents are figures. It needs Node 20 or newer and runs on this machine.

Wishes from the user: $ARGUMENTS

## Steps

1. **Pick the session.** Unless the user means another one, film this one: `${CLAUDE_SESSION_ID}`. Don't use `--latest` for it, because a parallel session may be newer. For another one, run with `--list` and use its id. If several fit, ask.
2. **Decide on names.** If the film is meant for anyone but the user, such as a post, a website or a colleague, add `--anonymize` to every command below, unless the user wants real file names shown.
3. **Make a first cut** without opening it:
   ```sh
   node "${CLAUDE_SKILL_DIR}/scripts/cranelapse.mjs" <session id> --no-open
   ```
   It prints the length and the chapters, one per prompt that led to work. By default a chapter is named after its main file.
4. **Make the final cut** with a title and chapter names in the user's language, two to four words each. It replaces the first cut and opens in the browser. Keep `--no-open` if this machine has none. Add `--lang de` for German users. For a session you don't know, keep the default chapter names.
   ```sh
   node "${CLAUDE_SKILL_DIR}/scripts/cranelapse.mjs" <session id> --title "An hour of work" --chapters "Bug hunt|All hands|Finishing touches"
   ```
5. **Report** the file path, the title and chapters, and whether file names are readable.

## Names you write are public

The tool keeps prompts, code and output out of the film, but `--title` and `--chapters` appear exactly as you write them. Describe the kind of work ("Bug hunt", "Second try"), not its subject. Customers, people, partners, dates, unreleased features and secrets stay out. With `--anonymize`, files, folders and products stay out too.

`--anonymize` replaces names only. File extensions, line counts, the number of helpers and the real duration are still in the film.

The film stays a local file. Upload, commit or send it only when the user asks.

## Options

| Option | Effect |
| --- | --- |
| `-o <file.html>` | Where to write (default: `cranelapse.html` in the current folder) |
| `--anonymize` | Random words instead of file and folder names |
| `--tasks` | Show task titles of subagents. Free text from the log, so read them out to the user before sharing. Not with `--anonymize` |
| `--seconds <n>` | Longest film, 15 to 600 (default: 75) |
| `--lang <en\|de>` | Language of the player |
| `--still <file.png>` | Also a picture of the finished town. Needs Chrome |
| `--no-backdrop` | Leave out files the session never touched |

## Good to know

- Social networks don't take HTML files. For a post, the user records the screen while the film plays, or uses the picture from `--still`. On a website, the file goes into an `<iframe>`.
- "Nothing to build" means the session used no tools that can be shown. Offer another session.
- Without a local browser, for example in a cloud session, give the user the file instead.
