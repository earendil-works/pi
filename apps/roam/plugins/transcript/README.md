# Transcript

The transcript is how people read and write a session's conversations: its messages, the agent's answers, its runs of
work and their tool calls, and the composer below with its model picker, completions, attachments and context figures.
This plugin draws them, gives the session its own view, and gives other plugins the parts to place them and to draw
their own entries and tool cards.

## What it adds

- **Conversation** (view `pi.transcript.session`): a session's own view, the main conversation's transcript above its
  composer. It opens where no app draws the session; the coding app draws its own session frame from the same parts.
- **Steps** (`StepsPane`, a side part of a session's area; on a phone a sheet over the transcript): one run's thoughts
  and calls on a timeline, the call going on open.
- **Detail level** (preference `pi.transcript.detail`, 1 to 4, default 2): how much of each turn the transcript shows,
  a person's own, in their settings under Transcript.
- **Page parts** other plugins place and may swap (`/v1/web/transcript`): `Transcript` (the rows), `SessionComposer`
  (the composer wired to a conversation; its footer row `ComposerFooterView`: the pickers, where it works, the figures),
  `AnswerFoot` (the row under a finished answer: Copy, Quote, its time), `Composer` (the field alone),
  `TranscriptColumn`, `TranscriptDock`, `AttachDrop`, `SenderLine`, `WorkingMark`, `RunLine` (a run's line, given the
  run to draw another way), and two places empty until a plugin fills them: `MessageFoot` (under a message) and
  `RunHead` (above each run of the agent); the extension points `toolCard`,
  `entryRenderer`, `composerPart` (`ComposerParts`: buttons, completions, attachments) and `SessionParts` (a session
  frame's header items and side entries).
- **Links to committed entries** (`TranscriptEntryLink`, `/v1/web/transcript`). An app provides the component
  through `Components`. Given a session, conversation and entry, it calls `children(href)` so the caller can
  draw its own link. Coding supplies the default used by Search and the Inbox.
- **Commands**: Stop run, Compact context…, Detail level…, and the composer's keys Send message (Enter), Queue message
  (Alt+Enter), Send to Pi in chat mode, to people otherwise (Mod+Enter), Turn chat mode on or off (Mod+Shift+Enter)
  and Stop the agent (Escape).

## For people

- **Reading.** Your messages, others' under their sender line, the agent's answers as Markdown with the files, people
  and things they name as chips. Between two answers, a run of the agent's work is one line that rolls through its
  steps while it works and then sums them up ("used web_fetch 3 times", its step count and time); pressing it shows
  the run in the Steps view (on a phone a sheet, dragged down to close). What a turn's calls made (files written, pictures) shows after the answer. Markers show
  where the context was compacted, handed off or begun anew, and where a run stopped. Pressing a
  **Context compacted** or **Context handed off** marker shows what the agent received, as pressing a run shows its
  steps: in a read-only tab (press it again to return to that tab), on a phone a sheet. A picture opens in a viewer.
  Earlier messages load as you scroll up. When you open a search result or an older run in Steps, use **Load earlier
  messages** to go further back. A failed load offers **Retry**.
- **Detail level** (Answers only, Standard, With thinking, Every step): set in your own settings or with Detail
  level… in the command menu.
- **Writing.** "Message Pi…": Send (Enter) steers a working agent, taken at its next step; Queue (Alt+Enter, or Send's
  menu by right click or long press) waits until its run ended.
- **Chat mode**, each person's own, in a session's main conversation: the switch right after Attach (or
  Mod+Shift+Enter). While on, messages go to the people here ("Message the people here… @Pi asks Pi") and show with
  "Chat" below them; mentioning @Pi, Mod+Enter or Send's menu's Send to Pi sends one to Pi, which then also reads what
  was said since it last heard. Off, Mod+Enter or Send to people sends one to the people. It starts on when someone
  else is in the session the first time you open it on a device, off when you are alone, and only you change it. Your queued messages have Edit and Cancel. `@` names
  people, things and files; `/` offers prompt templates and `/compact`. The draft is kept per device across page
  loads.
- **Files**: pasted, dropped on the conversation or picked with Attach, each uploads at once into the session's
  uploads folder on the conversation's machine and becomes a mention; files over 25 MB are left out.
- **The footer**: the model picker (with Configure), where the session runs, and the conversation's figures: how full
  the context is ("9.3K/128K"), the cache hit rate ("CH 99%") and what the session cost, its subagents included; each
  opens its detail. The cost's lists the session by kind and its agents, the costliest first; press one to see only its
  cost, or Session for the session's again. A narrow composer (a phone's) shows the tokens used without the window's
  size and hides the cache hit rate: the context's detail shows the cache's below it then.
- **Stop**: the composer's Stop or Escape in the field, or Stop run in the command menu. Stop puts your queued messages
  back into your draft.
- **Compact context**: `/compact [instructions]` as a message, or Compact context… in the command menu (Configure).
  A running compaction's marker has Cancel (Stop).
- Quote an answer into the composer, copy an answer. A copied selection gives each file chip as its full path; pasted
  into a composer it gives the chips again.

## Rules

- Without Read on the session's agent thing the transcript says so; without Send there is no composer. Picking a model
  needs Configure; without it the model shows as plain text.
- `/compact` compacts only for a reader with Configure; for anyone else the text goes to the agent as typed. One
  compaction asked by hand at a time per conversation ("A compaction is already running"); "Nothing to compact yet"
  when there is nothing to cut.
- Only its sender takes a queued message back; a message the run already took stays.
- An archived subagent's composer says "Sending restores this subagent" to a reader who may archive; a send restores
  it first.
- A send carries at most 100 mentions.
- What shows a session marks it read (its view, the coding app's frame); the transcript only reports what showed.
- A pick and a send go out at once, unordered: a send right after a model pick may go to the previous model.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:sessions` ("The transcript", "Read marks"), `pi:target-api` ("Tool cards", "Mentions on the page", "Commands and
keys"). Related plugins: `pi.sessions` (the conversations it shows), `pi.subagents`, `pi.mentions` (`@`), `pi.prompt`
(prompt templates), `pi.files` (uploads), `pi.coding` (the session frame).
