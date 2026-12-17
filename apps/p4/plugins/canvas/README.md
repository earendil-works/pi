# Canvas

Shared boards people and agents sketch on together, live, with everyone's cursors. People draw with a pen in a few
colours and widths, write texts, erase, undo their own work, follow someone's view and send the board to the session's
agent with a note; the agent sees a board as a picture with its items and draws boxes, ellipses, lines, arrows, pencil
strokes and text from a script. This doc says what a board holds, the agents' tools and who may do what.

## What it adds

- **Board** (kind `pi.canvas.board`): a shared canvas, linked in a session or any other place, live for everyone who
  has it open. Made by an Editor of the place (a person or the agents, who are Admin of what they make); a session
  offers it under **+ New**. Its items are kept; who has it open and what moves (cursors, strokes being drawn) are live
  only, never stored.
- **Items**: each a box in board units (x right, y down, no edge) rotated about its centre, a look (a palette colour,
  a stroke width, a fill) and a body: a pencil stroke, a rectangle, an ellipse, a line with its arrowheads, or a text
  wrapped at the box's width.
- **Snapshots**: read-only copies of a board kept at a moment people want to remember, never restored onto it.
- **Board sends** (transcript entry `pi.canvas.send`): a person's selection of a board with a note, placed in the
  session's transcript as their message to its main agent.
- **The board view** (`pi.canvas.board`), its keys (pen `p`, text `t`, eraser `e`, undo, redo, fit, zoom), the agents'
  tool cards in the transcript, and boards as mentions (`@`).

## For agents

`pi__canvas__board` (behind code mode; `api("pi__canvas__board")` gives the instructions). A `board` comes from
`pi__things__workspace__things` or a make's answer:

- `make({ workspace?, name })`: an empty board in your session, or in a place (Editor there). Answers `{ board }`.
- `view({ board, region?, snapshot?, after? })`: the board (or a `region` `{ x, y, w, h }` of it, or a kept
  `snapshot`) as a PNG with a coordinate grid labelled in board units, and its items as JSON:
  `{ image, region, left, items, more, next? }`. Read.
- `read({ board, region?, snapshot?, after? })`: the items alone, by stacking order: `{ items, more, next? }`. Read.
- `draw({ board, items })`: adds items above everything, in order (1 to 500 a call): `rect`, `ellipse` (a box `x`,
  `y`, `w`, `h`, `rotation?`), `line` (`x1`, `y1`, `x2`, `y2`, `arrow?`: `none` by default, `end`, `both`),
  `pencil` (`points`: `[x0, y0, x1, y1, …]`), `text` (`text` with its top left at `x`, `y`, `size` units high, 24 by
  default, wrapped at `width?`, `rotation?`). Looks by name, each optional: `color` ink (default), gray, red, orange,
  yellow, green, blue, violet; `stroke` thin, medium (default), thick; `fill` none (default), tint, solid. Answers
  `{ items }`, the new ids. Draw.
- `change({ board, items })`: by id, only the fields given (x, y, w, h, rotation; color, stroke, fill; a text's
  `text`), all at once; words for an item that is no text refuse the whole call. Answers `{ items }`, the ids changed
  (an item erased meanwhile is skipped). Draw.
- `erase({ board, items })`: removes items by id, anyone's. Answers `{ items }`, the ids erased. Draw.
- `snapshots({ board })`: the kept snapshots, the oldest first: `{ snapshots }`, each
  `{ snapshot, name, takenAt, by, items }`. Read.

`view` and `read` answer at most 50 KiB of items: `more` counts the rest, `next` goes into `after` for the next page (or
narrow `region`). On a very busy board the picture draws what its work budget allows, `left` counting the items not
drawn. While `draw` runs and a person has the board open in the session, they watch your cursor sketch the first 20
new items (2 s at most in all); nobody watching, the add goes at once. Show a board with
`pi__things__workspace__open({ thing: board })`.

```ts
const { board } = await tools.pi__canvas__board__make({ name: "Flow" });
await tools.pi__things__workspace__open({ thing: board });
await tools.pi__canvas__board__draw({ board, items: [
  { kind: "rect", x: 0, y: 0, w: 160, h: 80, color: "blue", fill: "tint" },
  { kind: "text", text: "Start", x: 20, y: 25, size: 24 },
  { kind: "line", x1: 160, y1: 40, x2: 280, y2: 40, arrow: "end" },
] });
const look = await tools.pi__canvas__board__view({ board });
image(look.image); // check what you drew
```

A person's send arrives as their message: their sender block, then `<canvas-send board="…" name="…">` with `<items>`
(item ids) or `<region>` and their `<note>`, escaped: view that region, or the board around those items, before
answering. A mentioned board comes with its picture and its items as JSON within the mention's budget. There is no
prompt section: nothing comes back on its own.

## For people

- A board opens beside the transcript, on its own page, or through Share. The bar along the top has the pen, text and
  eraser, the palette (ink, gray, red, orange, yellow, green, blue, violet), three widths (thin, medium, thick), who is
  here (a chip per person or agent in their colour), undo and redo, and **Clear** for an Admin (confirmed: "Every item
  on it goes, for everyone.").
- Two fingers, the wheel, Space or the middle button pan; a pinch or Ctrl/Cmd and the wheel zoom. The camera is kept
  per person and board.
- Others' cursors (a dot and their name) and strokes in progress show live. Press someone's chip to follow their view,
  until you press or scroll the board, press the chip again or they leave. An agent's drawing shows each shape first,
  faded, until it is added.
- Undo and redo take back your own strokes, texts and erases only (100 steps), never someone else's; an erase undone
  puts the items back as they were.
- **Send to agent**: a note (optional) sent with what the view shows to the main agent of the session the board lives
  in; a refusal says why under the note.
- Selecting, moving, shapes and connectors are not the people's: a board is a sketch, and the agent draws boxes and
  arrows. With only Look, you see who is here and pan ("You can look at this board, not draw on it.").

## Rules

| Tick (people read) | Name | Rung | Gives |
| --- | --- | --- | --- |
| Look | `read` | Viewer | the items, who is here, cursors and strokes in progress, send, snapshots |
| Draw | `draw` | Participant | Look, and add, change, restyle, reorder, erase and restore items |
| Clear the board | `wipe` | Admin, people only | Look, and clear every item |
| Keep snapshots | `snapshot` | Admin | Look, and take and remove snapshots |

- A board holds at most 5,000 items, 200,000 pencil points (a stroke 2,000) and 500,000 characters of text (a text
  2,000); an add past any of them is refused whole, saying which ("This board is full: ...").
- A board keeps at most 50 snapshots and 50 MB of their items: one more is refused until one is removed, none dropped.
  A clear keeps them; they go with the board.
- Erasing is anyone's (a shared sketch); a board keeps its newest 1,000 erased items for undo, a clear none.
- Sending needs Send on the session's agents, held through the delivery; refused for a board living in no session (or
  seen there from above), and when none of the selected items is on the board any more. A note is at most 4,000
  characters; a retried send is placed once.
- Motion is bounded: at most 60 events a second from one caller, the rest of that second dropped (an end or a cancel
  always goes).

## More

`pi:target-api` section "Canvas: boards people and agents sketch on together" (the kind, its items, presence, motion,
the send, the picture and the view in full); `pi:harness` (a kind's tools). Related: `pi.markdown-documents`,
`pi.html-widgets`, `pi.mentions`.

The code: `contract.ts` the kind, its items, the motion events and the send; `store.ts`, `server.ts`, `here.ts`,
`motion.ts`, `sends.ts` rows per item, who has a board open, what moves, the send; `worker.ts`, `raster.ts`,
`drawn.ts`, `agent-cursor.ts` the agents' tools, the board's picture, the agent's cursor; `geometry.ts`,
`stroke-font.ts`, `png.ts` where items are, the picture's font, its encoding; `board-view.tsx`, `live.ts`,
`gestures.ts`, `toolbar.tsx`, `send.tsx` the view, live presence, the pointer, the bar, Send to agent; `camera.ts`,
`undo.ts`, `commands.ts`, `items-svg.tsx`, `text-editor.tsx` the view's camera, undo, keys, how items draw, writing a
text; `tool-cards.tsx`, `tool-calls.ts` the agents' tools' cards in the transcript; `board-texts.ts`, `shared-text.tsx`
text items' words as shared texts keyed by the item's id, and their editor.
