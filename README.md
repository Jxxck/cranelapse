# Cranelapse

**Your Claude Code session as a 3D construction time-lapse.** The repo is a city, every file is a building. Watch the AI read, build, break the tests and fix them, in about a minute.

![A city under construction: cranes add floors to buildings, failing tests turn some of them red, then the tests pass and every window lights up](docs/demo.gif)

> Cranelapse is not on npm yet. Until it is, build it from source as shown under [Development](#development) and run `node dist/cli.js` instead of `npx cranelapse`.

```sh
npx cranelapse
```

Pick a session, and the film opens in your browser. It is one HTML file of about 700 KB that works offline, so you can send it to someone or put it on your site.

## What you see

| In the session | In the city |
| --- | --- |
| A folder | A district |
| A file | A building, taller with more lines |
| Reading a file | A beam of light on the building |
| Editing a file | A crane swings over and the building grows or shrinks |
| A failing test run | The lights go out, and the files changed since the last green run glow red |
| A passing test run | A green wave crosses the city and the windows light up |
| One prompt | One chapter on the timeline |
| The whole session | One day on the site, from morning to night |

Long waits are cut, so an hour of work fits into 75 seconds. The clock at the top right shows the real time.

Space plays and pauses, the arrow keys jump three seconds, and dragging turns the city.

## Privacy

Session logs contain your code, your prompts, command output and sometimes keys. Cranelapse copies none of that. It picks the few fields it needs and ignores everything else:

- **In the film:** file names relative to the project, the kind of action, times, line counts, and whether tests passed.
- **Never in the film:** prompts, code, commands, output, absolute paths, or files outside the project.
- **Nothing is uploaded.** The tool makes no network requests, and the exported page forbids them with a content security policy.

File names can give something away too. `--anonymize` replaces every file and folder name with a random word and keeps only the extension. Titles you type yourself with `--title` and `--chapters` appear as written.

Files that git tracks but the session never touched stand in the background as grey blocks without names. `--no-backdrop` leaves them out.

## Options

```
cranelapse                    pick one of your recent sessions
cranelapse --latest           take the newest one
cranelapse <id | file.jsonl>  take this one

-o, --out <file>              HTML file to write (default: cranelapse.html)
    --still <file>            also write a PNG of the finished city (needs Chrome)
    --no-open                 don't open the browser
    --title <text>            title of the film
    --chapters <a|b>          chapter names, separated by |
    --seconds <n>             longest film, 15 to 600 (default: 75)
    --lang <en|de>            language of the player
    --anonymize               replace file and folder names with random words
    --no-backdrop             leave out files the session never touched
```

Sessions are read from `~/.claude/projects`, or from `CLAUDE_CONFIG_DIR` if you set it. Needs Node 20 or newer.

## Put it on your site

```html
<iframe src="/cranelapse.html?lang=en&accent=f2b632" title="How this feature was built"
        style="width:100%; aspect-ratio:16/9; border:0" loading="lazy" allow="fullscreen"></iframe>
```

The film waits for a click, leaves the wheel and vertical swipes to your page, and stops drawing when it is paused or scrolled away. If a visitor prefers reduced motion, it becomes a series of still pictures.

| Parameter | Meaning |
| --- | --- |
| `lang` | `en` or `de` |
| `accent`, `ink`, `paper` | Six-digit hex colours without `#` |
| `chapter` | Start at this chapter, counted from 1 |
| `t` | Start at this second |
| `autoplay=1` | Start without a click |

## Good to know

- Test runs are recognised by their command, such as `npm test`, `vitest`, `pytest`, `cargo test` or `go test`. If the outcome is not clear from the log, the city stays neutral.
- Changes made by shell commands, such as `sed -i`, are not visible in the log as edits, so those buildings don't move.
- The log format is internal to Claude Code and can change. Cranelapse was checked against logs from version 2.1.

## Similar projects

Cranelapse is not the first tool to show code as a city. [Mindwalk](https://github.com/cosmtrek/mindwalk) replays agent sessions on a 3D map, [Agent City](https://github.com/Taha-ozmn/agent-city) shows a running agent live, [Werkstadt](https://github.com/beriki770-ship-it/werkstadt) turns sessions into city videos, and [agentlapse](https://github.com/farisbasha/agentlapse) does it in 2D. Cranelapse focuses on one thing: a single session as a directed short film that you can share as one interactive file.

## Development

```sh
pnpm install
pnpm check    # types, build, tests
pnpm demo     # builds examples/demo.html from an invented session
```

The demo session is made up by `scripts/make-demo-session.mjs`. No real project was filmed for this page.

## License

[MIT](LICENSE). The player bundles three.js (MIT) and Mona Sans (SIL Open Font License), see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Cranelapse is an independent project and not affiliated with Anthropic.
