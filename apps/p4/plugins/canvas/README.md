# Canvas

Shared boards people and agents sketch on together, live. People draw with a pen in a few colours and widths, write
texts, erase, and undo their own work. They see who else has the board open, each person's cursor and strokes as they
draw, and can follow someone's view. A person can send the board to the session's agent with a note. The agent sees
the board as a picture with its items, and draws boxes, ellipses, lines, arrows and text from a script. An Admin
clears a board. A board opens beside the transcript, on its own page, or through Share.

- `contract.ts`: the board kind (`pi.canvas.board`), its items, the motion events and the send.
- `store.ts`, `server.ts`, `here.ts`, `motion.ts`, `sends.ts`: rows per item, who has a board open, what moves, the send.
- `worker.ts`, `raster.ts`, `drawn.ts`, `agent-cursor.ts`: the agents' tools, the board's picture, the agent's cursor.
- `board-view.tsx`, `live.ts`, `gestures.ts`, `toolbar.tsx`, `send.tsx`, `tool-cards.tsx`: the view, live presence,
  the pointer, the bar, Send to agent, the tools' cards.
