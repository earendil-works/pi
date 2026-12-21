# Terminals

A session's terminals: shells on the machines it works on, which people watch and type into in the Terminals pane
and the agents drive with their terminal tools (`pi__terminals__tools`, given through the terminal tools thing in effect, `pi.terminals.tools`,
one of the agent tools: a switch per tool). Each terminal is kept by its machine's pi-env daemon, so its program
outlives the page, a plugin apply, a server restart and a dropped connection.

## What it adds
- **Terminals pane** (a session side entry): the shown terminal live, the session's terminals
  listed beside it (a switcher on a phone), and New. Opens below the transcript, which keeps most of the height.
- **A machine's terminals** (a part at the end of every machine's Settings): this Pi's terminals kept on that machine,
  in sessions or not, so none runs unseen.
- **The agents' terminal tools** (namespace `pi__terminals__tools`), given where the terminal tools thing in effect has
  their switches on; the kind's own `make`, `config` and `switch` in the same namespace.
- **Terminal tools** (kind `pi.terminals.tools`) in a place's Settings under Agent tools: one switch per tool.
- **Commands**: Open terminal, New terminal (Cmd+Shift+T, Ctrl+Shift+T off a Mac) and Paste into terminal.

Terminals are no thing kind: they belong to their session, and who may use one follows the machine it runs on: a
person with Use on it (Editor in the session) types into them, one with Read alone (a Viewer or Participant there)
watches.

## For agents
`pi__terminals__tools`, behind code mode. A terminal is a window, named by its number in the session (`1`, `2`, ...: the lowest
free one when it opened) or by the name it was opened with. The agents see the people's windows too.
- `open({ name?, cwd?, command?, wait?, match?, ignoreCase?, timeout? })`: a new window, a shell in your working
  directory (or `cwd`, relative to it or full; never `~`), with `command` typed into it and Enter. Waits for quiet by
  default (timeout 10 s).
- `send({ window, keys, wait?, ... })`: types into a window. `keys` are tmux key names (`Enter`, `C-c`, `C-d`,
  `Escape`, `Tab`, `BSpace`, `Up`, `Down`, `M-x`, `F1`) sent as keys, any other element as text. Waits for quiet by
  default (timeout 5 s).
- `read({ window, wait?, ... })`: the window's output since this session's agents last read it (subagents share the
  cursor); no wait by default (timeout 10 s).
- `capture({ window, scrollback? })`: the screen as plain text, with up to `scrollback` lines before it.
- `list()`: the session's windows, the agents' and the people's: number, name, location, opener, whether it runs, the
  job in front of its shell, its exit code.
- `close({ window })`: closes the window, killing what runs in it.
- `make({ workspace?, disabled? })`, `config({ thing })`, `switch({ thing, tool, on })`: the terminal tools' own
  switches (people at Editor, agents at Admin; given while `manage` is on).

`open`, `send` and `read` answer `{ window, terminal, output, running, foreground?, foregroundUnknown?, exitCode?,
screen, skipped, waited? }`: `output` is the plain text since your last read (its last 16K characters; `skipped` counts those left
out), or a full-screen program's screen (`screen: true`). The waits: `wait` is `quiet` (no new output for a moment),
`exit` (the program ends) or `none`; `match` waits for a JavaScript regular expression (multiline; a leading `(?i)`
reads as `ignoreCase`) instead; `timeout` is at most 120 s, and a timeout is no error. Writes are keyed by the call, so
a call a restart cut off is done once and answers its first result.

```ts
const dev = await tools.pi__terminals__tools__open({ name: "dev", command: "npm run dev", match: "ready in" });
if (!dev.running) return dev.output;
await tools.pi__terminals__tools__send({ window: "dev", keys: ["C-c"], wait: "exit" });
```

The terminal tools are for interactive programs, dev servers, REPLs and editors; plain commands go through `bash`.
A call that opens a terminal shows its card in the transcript, even inside a script. Press the title or the icon
("Open Terminal 3", for example) to see that terminal in the session's Terminals pane.

## For people
- **The Terminals pane** of a session (its "+" menu, or Open terminal): New opens a terminal where the session works
  (the footer says where); its menu, or "On another machine…", opens one on another machine you may use, in its home
  folder. The list (on a phone, the switcher at the top) marks the terminals the agent opened and those with output you
  haven't seen; × kills one (removes an ended one), asking first while a program runs in it. An ended terminal says its
  exit code, with Start again here.
- **On a touch screen** a key row under the terminal gives Ctrl, Alt, Esc, Tab, the arrows and Paste.
- **Watching only**: with Read alone on a terminal's machine (a session's Viewers and Participants) you see the
  session's terminals and the shown one live, its footer saying "Watching only"; there is no New, no ×, no Start again
  here, no key row and no Paste, and what you type goes nowhere.
- **One size for everyone:** a terminal takes the size of the window whose person typed into it last, and follows
  that window as it changes; a person with Use alone at a terminal (no other window shows it) drives it without typing.
  Opening it beside another window changes nothing. A window it doesn't fit shows it scaled down, with Fit to window in
  its footer, which gives the terminal that window's size until the person who typed last types again or their window
  changes. A watcher's window doesn't scale: it pans over a terminal larger than it.
- **A machine's Settings** lists "Terminals in sessions" and "Terminals not in a session", each with its folder and
  since when it runs, and Kill.

## Rules
- The machine rule applies at every open, close, rename, resize and change of colours: a person needs Use on the
  machine in the session, the agents Work. Attaching needs only Read: a person with Read alone gets the terminal one
  way, the server dropping their keys; their window never drives its size. The Terminals pane is for people and agents
  present in the session, and terminals open only in a signed-in browser.
- An attached view follows the person's access live: losing it ends the view for good; a change between Use and Read
  ends it and the page attaches again with the new access. From the moment it begins to end it takes no key: one typed
  before the change never reaches the program, nor makes that page the one sizing the terminal.
- A machine's Settings list its terminals only to people with Use on it.
- The agents open terminals only on a machine one of the session's conversations works on, at most 8 of theirs
  running in a session at once.
- A machine keeps terminals through its pi-env connection; one without it (This device on Node without a daemon), or
  with a pi-env daemon too old, can't open any.
- Archiving or removing a session kills its terminals' programs.
- Closing kills the program. A person's close asks first while a job runs in front of the shell (on Windows the
  machine can't tell, so it always asks); the agents' close doesn't.
- Window numbers are reused once a terminal closed; the agents' reads follow the terminal by its id.

## More
`pi:sessions` ("The transcript"), `pi:target-api` ("The pane grid"; `SessionParts` and `sidePart` in "18. Reusing
built-ins"), `pi:harness` ("Tools").
Related plugins: `pi.environments` (machines, the machine rule), `pi.files`, `pi.coding` (the session's area).
