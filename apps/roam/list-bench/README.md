# List bench

One page that draws the same chat with the app's own rows through any list, so that lists can be compared by hand in Safari on a
Mac and on an iPhone before one goes into the app. No app around it, no server behind it: the chat, its older pages and its
answers come from the page itself. Made on 2 January 2027; nothing of it ships.

    export PATH=/home/badlogic/node-v26.15.1-linux-x64/bin:$PATH
    cd apps/roam/list-bench
    node build.mjs            # into out/: static files (--dev: React's development build, readable names)
    PORT=4950 node serve.mjs  # plain http, no-store, writes reports/<run>.jsonl

`/` lists every list with ready-made chats (`/?only=swell,1.12`: just these, for someone who is to try a few); `/bench.html?list=…&…` is the bench.

## A list

A file `lists/<name>.tsx` whose default export is a `ListPlug` (`plug.ts`): a React component with the props of the app's own list, or a
`mount` function without React (`withoutReact`, `without-react.tsx`; example `lists/bare.tsx`). The build finds it. The bench measures by two attributes: `data-transcript-scroller` on what scrolls,
`data-row-key` on each row's wrapper.

## The address

| Parameter | Values (default first) | What |
|---|---|---|
| `list` | `1.12`, … | the file in `lists/` |
| `chat` | 1000 | entries as it opens (a message, an answer, a call's result: about half as many rows) |
| `seed` | 1 | same seed and size, same chat |
| `answer` | 8000, `endless` | characters of each answer written |
| `rate` | 150 | characters a second, in values 100 ms apart, as Durable sends them |
| `mid` | 0.3, `off` | how much of an answer is there as the page opens; `off`: none goes on |
| `stream` | `on`, `off` | whether it chats on by itself |
| `after` | 0 | minutes of chatting already gone by |
| `speed` | 1 | how much faster than life |
| `delay` | 30 | ms from the first rows until inline paths turn into chips |
| `older` | 100 | ms an older page takes |
| `mix` | `mixed`, `ordinary`, `code` | what answers are made of: some of everything, mostly words with short code, mostly long code |
| `code` | `ahead`; `spans` for 1.12, 1.13 and smooth | `spans`: every coloured word of an answer's code an element, as up to 1.13.0; `ahead`: plain far from the reader, coloured before it shows (branch code-plain, 97dd07f54c); `plain`: never coloured |
| `ids` | `unique`, `repeat` | tool call ids that come back |
| `tokens` | `hex`; `oklch` for 1.12 and 1.13 | the colours' form, as each was released |
| `start` | `end`, `mid`, `top` | where the reader stands once `bench.ready`: the same message for every list |
| `fades` | `app`, `off` | Elanor's fades on wide code and tables |
| `touch` | `app`, `off` | `touch-action` inside the rows |
| `rows` | `light`; `today` for 1.12, 1.13 and smooth | `light`: few elements and layers (branch light-rows, 7142f5fb77); `today`: the rows before it (97dd07f54c); `static`: settled rows as bare HTML |
| `prose` | `plain`; `scope` with `rows=today` | `plain`: Prose's spacing rules without their `@scope`, as light-rows' page rewrites them at its start; `scope`: as Elanor writes them |
| `siblings` | `new`, `old` | `old`: with the rule for a going run's icons that had WebKit style every row below one drawn or taken away anew (before 2b1f4bfa1b) |
| `sheets` | `app`, or numbers 4 to 35 | the style sheets the app's page loads beside the bench's own (app-sheets/, taken from fb3a63bc62 in their order, without fonts and tokens): 4 is the base, 34 the transcript's. Their classes don't occur here, so nothing looks other; what costs is trying their rules |
| `letgo` | `throw`, `rest` | when raft, sail and sail-held let far rows go: while scrolling too, 4.5 views kept at rest; or at rest only, 10.5 views kept, as the app at fb3a63bc62 |
| `answerRows` | `one`, `blocks`, `inside`, `parts` | an answer is one row; one per Markdown block (key `a:<time>#n`); or one row's element, as in the app, whose blocks inside it the list draws, layers and lets sleep (`data-block-key`; raft, sail, hush and sail-held); `parts`: the same for long answers alone, in parts of some blocks each, as light-rows' `answer-parts.ts` cuts them for the app |
| `layers` | `off`, `rows` | every row a clipped layer of its own |
| `bounce` | `app`, `contain`, `none`, `auto` | `overscroll-behavior` |
| `tickers` | `off`, `on` | a run's line takes the wheel while the pointer rests on it |
| `record` | `off`, `light`, `full` | see below |
| `film` | `off`, `on` | `ground=pink`, `numbers=on`, `blink=on` together |
| `run` | made up | the report's name |

## What it says

`window.bench`: `atEnd()` (px from the last row's lower edge to the area's, never by `scrollTop`), `following`, `firstVisible()`, `topOf(key)`, `track()` (follows what the
reader sees by its elements: px since the last call), `uncoloured()` (px of code in view without colour; `written`: in the block being written), `eachFrame(look)` (calls `look` after each frame, as it was
painted), `missing()` (px of the view
where no row is, `none`, or one that only keeps its room, `asleep`: `data-spare` or `data-asleep` on its wrapper), `rows`,
`firstKey`, `lastKey`, `elements`, `layers`, `state` (`waiting`, `idle`), `area`, `marks`, `now()` (all in one), `server` (`start()`, `stop()`, `longer(n)`, `speed`).

`painting()` answers whether WebKit has to paint the scroller itself: `why`, and per layer that holds rows the elements it would count (it stops at 200), its rows
and how many have no layer. A group of rows no larger than a layer WebKit paints whole (2,048 px,
1,280 on a touch screen) may paint them itself. It reads WebKit's rule off the page's styles and measures nothing. The bar shows PAINTS in red then, its title says
why, and a mark notes each change; while filming or recording it looks only once.

Marks (a run or an answer starts or ends, an older page asked for and here, paths turned into chips, each button, "it jumped", "it went black") are
always kept and sent. `record=light` adds each frame's time and scroll position, `full` also, in the same line, the content's and the scroller's height, the px of code in view without colour, without a row, asleep; then wheel and touch events, every write of the
position with its stack, rows drawn and let go of, blocks exchanged. Both cost frames, so they are off by default.

`node check.mjs [--lists a,b] [--engines webkit,chromium] [--only opens,rest,up,idle,edge,back,code,down450,down2500] [--query "…"] [--phone] [--jobs 4]`: the checks without
fingers on slayer, by wheel events without a glide. They say how a list behaves, not how fast or how black it is:
a time measured in this WebKit says nothing about Safari's (the judge, 2 January: a rule that cost 359 ms here costs 1 to 2 in iOS 27.2). `down450` and `down2500`: hard down onto an
answer growing at that many characters a second, fourteen times; it must follow after each. `idle` in this WebKit goes by
its animated wheel and carries lists on that stand on their end: it says "note", not "FAIL", as real Safari doesn't (trackpad and notched wheel on a
Mac, flicks in the iPhone simulator 26.5; Page Up not tried).

## The acceptance run

The judge's list (`/home/badlogic/scratch/scroll-climb/acceptance.md`), row by row, over everything that needs neither a hand nor a Mac, in WebKit 27.2 and
Chromium on slayer, each row with its count:

    node accept.mjs --list sail --query answerRows=blocks --against 1.13     # a list on the bench, a yardstick beside it: about 20 minutes
    node accept.mjs --app <commit> --against c90884f1b3                     # the app itself: a real server from that checkout, the same chats
    node accept.mjs --list sail --query answerRows=blocks --quick           # what throws or pulls a reader, once: 4 minutes
    node accept-looks.mjs --app <commit> --against c90884f1b3               # section 7: pictures of the same places, pixel by pixel

`--rows 2,6.1`, `--case "the End key"`, `--engines webkit`, `--jobs 6`, `--out runs.json` (every try). `--app` takes a folder too, for a checkout that is built; for a
commit it makes `/home/badlogic/worktrees/p4-accept-<hash>` once. A cell says `passes`, `FAILS` or `not run here: why`, never nothing; the last line counts
the MUST rows.

What it doesn't say: black, memory, times, a trackpad's glide and bounce, fingers. Two things are told apart from a list's own faults: this WebKit runs on by
itself after a wheel step while a list stands on its end and older rows come in (real Safari doesn't), and a flick that never got near the end
is no landing. The pointer lies beside the column in every case but those about the pointer: on an activity line it stops the wheel (row 6.1).

`node reports.mjs [--since 2027-01-02T09:00]` prints what hands pressed and wrote: each "it jumped" and "it went black" with the list, the moment and where the
list stood, and the words written with the pencil button.

`node look.mjs <webkit|chromium> "<query>" [picture.png] [width] [height] [seconds]` opens one address on slayer.

### The app with the bench's chat

`node accept/open-app.mjs <built checkout> [port] ["chat=1000&answer=64000&mid=0.5"]` serves the app itself with the same entries as the bench has under the same words, and the
same answer going on: `/go` makes a session with it and opens it, signed in. A film of it beside the bench's list compares the lists and pages, not two chats.
