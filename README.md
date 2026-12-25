# Cranelapse

**Your Claude Code session as a small company at work.** The main chat runs the headquarters, subagents are little builders, every folder is an office building and every file is a floor. Watch tasks go out, floors go up, tests break and answers come back, in about a minute.

![Small block figures in hard hats collect tasks at a headquarters, walk into office buildings, add new floors with a crane and bring their results back](docs/demo.gif)

## Use it inside Claude Code

Install the plugin once:

```
/plugin marketplace add Jxxck/cranelapse
/plugin install cranelapse@cranelapse
```

Then ask for "a film of this session", or type `/cranelapse:film`. Claude picks the right session, names the chapters and opens the film. You need Node 20 or newer, nothing else.

Making the film stays on your machine. Claude sees what the tool prints: chapter and file names, counts and, if it has to look for another session, the first words of your recent ones. The titles and chapters it writes are shown to you, so read them before you share.

## Use it from the terminal

```sh
git clone https://github.com/Jxxck/cranelapse.git
cd cranelapse
pnpm install && pnpm build
node dist/cli.js
```

You need Node 20 or newer and [pnpm](https://pnpm.io/installation). Cranelapse is not on npm yet, so don't install a package of that name from there.

Pick a session, and the film opens in your browser. It is one HTML file of about 800 KB that works offline, so you can send it to someone or put it on your site.

## What you see

| In the session | In the city |
| --- | --- |
| The main chat | The boss with the white helmet in the headquarters |
| A subagent | A figure that collects its task there, walks to work and brings the result back |
| A subagent of a subagent | A figure that gets its task from another figure |
| A background command | A grey figure at the machines next door |
| A folder | An office building |
| A file | A floor, taller with more lines |
| A new file | A crane sets a new floor on the roof |
| Reading or editing a file | Someone goes in and works on that floor |
| A failing test run | The lights go out, and the floors involved turn red and smoke |
| A passing test run | A green wave crosses the city, confetti flies and everyone jumps |
| A commit | A paper plane takes off from the headquarters |
| One prompt | One chapter on the timeline |
| The whole session | One day, from morning to night |

A bubble over each head says what that figure is doing. When many work at once, the most recent ones speak. The screen at the headquarters shows a tile for every helper: hollow, busy or back.

The film has sound: footsteps, typing, the crane, a tune that follows the work, birds by day and crickets by night. It is made in the browser while you watch, without any recordings. It starts with your click on play, and the speaker button or `M` turns it off.

Long waits are cut, so an hour of work fits into 75 seconds. The clock at the top right shows the real time.

Space plays and pauses, the arrow keys jump three seconds, and dragging turns the city. Tap a figure and it waves back. Cars, birds and trees are decoration and say nothing about the session.

## Privacy

Session logs contain your code, your prompts, command output and sometimes keys. Cranelapse copies none of that. It picks the few fields it needs and ignores everything else:

- **In the film:** file names relative to the project, the kind of action, times, line counts, whether tests passed, and who worked for whom.
- **Never in the film:** prompts, answers, code, commands, output, absolute paths, or files outside the project.
- **Nothing is uploaded.** The tool makes no network requests, and the exported page forbids them with a content security policy.

Subagents have short task titles such as "Build the stamp API". They are free text, so they stay out until you add `--tasks`. Even then, anything that looks like a key, an email address or a full path is struck out, but read them before you share. Names of your own agent types are never shown.

File names can give something away too. `--anonymize` replaces every file and folder name with a random word and keeps only the extension. Titles you type yourself with `--title` and `--chapters` appear as written.

Files that git tracks but the session never touched stand in the background as a grey neighbourhood without names. `--no-backdrop` leaves them out.

## Options

```
node dist/cli.js                    pick one of your recent sessions
node dist/cli.js --latest           take the newest one
node dist/cli.js <id | file.jsonl>  take this one
node dist/cli.js --list             show recent sessions and their ids

-o, --out <file>              HTML file to write (default: cranelapse.html)
    --still <file>            also write a PNG of the finished city (needs Chrome)
    --no-open                 don't open the browser
    --title <text>            title of the film
    --tasks                   show the short task titles of subagents
    --chapters <a|b>          chapter names, separated by |
    --seconds <n>             longest film, 15 to 600 (default: 75)
    --lang <en|de>            language of the player
    --anonymize               replace file and folder names with random words
    --no-backdrop             leave out files the session never touched
```

Sessions are read from `~/.claude/projects`, or from `CLAUDE_CONFIG_DIR` if you set it.

## Put it on your site

```html
<iframe src="/cranelapse.html?lang=en&accent=f2b632" title="How this feature was built"
        style="width:100%; aspect-ratio:16/9; border:0" loading="lazy" allow="fullscreen"></iframe>
```

The film waits for a click, leaves the wheel and vertical swipes to your page, and stops drawing and playing sound when it is paused or scrolled away. If a visitor prefers reduced motion, it becomes a series of still pictures.

| Parameter | Meaning |
| --- | --- |
| `lang` | `en` or `de` |
| `accent`, `ink`, `paper` | Six-digit hex colours without `#` |
| `chapter` | Start at this chapter, counted from 1 |
| `t` | Start at this second |
| `autoplay=1` | Start without a click, and without sound |
| `sound=0` | Start with the sound off |

## Good to know

- Test runs are recognised by their command, such as `npm test`, `vitest`, `pytest`, `cargo test` or `go test`. If the outcome is not clear from the log, the city stays neutral.
- Changes made by shell commands, such as `sed -i`, are not visible in the log as edits, so those floors don't change.
- Figures walk at a watchable pace. When a session is squeezed hard, they skip some stops, but every floor still lights up at the right moment.
- The log format is internal to Claude Code and can change. Cranelapse was checked against logs from version 2.1.

## Similar projects

Cranelapse is not the first tool to show code as a city. [Mindwalk](https://github.com/cosmtrek/mindwalk) replays agent sessions on a 3D map, [Agent City](https://github.com/Taha-ozmn/agent-city) shows a running agent live, [Werkstadt](https://github.com/beriki770-ship-it/werkstadt) turns sessions into city videos, and [agentlapse](https://github.com/farisbasha/agentlapse) does it in 2D. Cranelapse focuses on one thing: a single session and its whole team as a directed short film that you can share as one interactive file.

## Development

```sh
pnpm install
pnpm check    # types, build, tests
pnpm demo     # builds examples/demo.html from an invented session
```

`pnpm build` also refreshes the copy in `plugin/`, which is what people install. Commit it together with your change.

The demo session is made up by `scripts/make-demo-session.mjs`. No real project was filmed for this page.

## License

[MIT](LICENSE). The player bundles three.js (MIT) and Mona Sans (SIL Open Font License), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Cranelapse is an independent project and not affiliated with Anthropic.
