# Pad

A text several people and agents edit at once: a shared text on a kind, to copy.

The kind spreads `padPlugin.text("text")`'s members into its contract (`contract.ts`); the server serves the text
through `thingServer`'s `texts` and gives the agents' replacement (`server.ts`); the page opens it with
`useCollabText` and draws it with `TextEditor` (`web.tsx`). A tab showing a pad has "Open on its own" in its menu
(`tab-item.ts`). See target-api §4, "A text per thing".
