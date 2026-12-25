# Markdown documents

Markdown documents agents and people write together (a plan, a report, notes): one live text everyone edits at once,
every edit kept as it is made, with no versions and no Save. A person selects text in a document and sends comments on
it to the session's agent. This doc says what a document is, the agents' tools over it, and who may read, write and
comment.

## What it adds

- **Document** (kind `pi.markdown-documents.document`): one Markdown text, linked in a session or any other place.
  Made by an Editor of the place, a person (Admin of what they make) or the agents (who get no role of their own on
  it: their role at its place decides). People read it rendered,
  without raw HTML (raw HTML shows as text), so Read gives the Markdown itself.
- **Document tools** (kind `pi.markdown-documents.tools`) in a place's Settings under Agent tools: one switch per tool
  the agents get over documents. Pi has one at Global with every tool on; a place overrides it with its own (Override
  here) or disables it. With **Make documents** off, agents work on the documents that are there and make none.
- **Comments** (transcript entry `pi.markdown-documents.comments`): a person's comments on a document, placed in the
  transcript of the session the document lives in as that person's message to its main agent.
- **The document view** (`pi.markdown-documents.document`): the text read or edited, and the comments not sent yet.
- **Mentions**: a document can be mentioned with `@`; the agent reads its text now, cut to the mention's budget.

## For agents

`pi__markdown_documents__document` (behind code mode; `api("pi__markdown_documents__document")` gives the instructions),
each tool given while its switch is on in the document tools in effect:

- `make({ workspace?, name, markdown? })`: a document in your session, or in a place (`workspace` from
  `pi__things__workspace__workspaces`), its first text optional (empty when left out). Answers `{ document }`. Needs
  Editor at the place.
- `read({ document })`: the text as it is now, whole: `{ markdown }`. Read.
- `edit({ document, edits })`: exact replacements `{ old, new }` in the text now, applied in order, each `old`
  occurring exactly once, all or nothing (1 to 100 a call). Merged with what people type meanwhile; they see where you
  wrote. Write.
- `write({ document, markdown })`: the whole text; only the stretch that differs from the text now changes. Read right
  before it, or what was typed since in that stretch is replaced. Write.

While `manage` is on, the document tools kind's own tools are in the same namespace: `pi__markdown_documents__tools__make({
workspace?, disabled? })` (agents at Admin), `__config({ thing })` (the switches off) and `__switch({ thing, tool, on })`
(`read`, `write`, `edit`, `make` or `manage`; Edit).

A person sees a document only once it is shown: `pi__things__workspace__open({ thing: document })` shows it beside the
conversation; `pi__things__workspace__remove` removes it. Nothing comes back on its own: there is no prompt section, and
comments arrive as the person's message.

```ts
const markdown = "# Plan\n\n- one\n";
const { document } = await tools.pi__markdown_documents__document__make({ name: "Plan", markdown });
await tools.pi__things__workspace__open({ thing: document });
await tools.pi__markdown_documents__document__edit({ document, edits: [{ old: "- one\n", new: "- one\n- two\n" }] });
```

Comments arrive as the person's message: their sender block, then `<document-comments document="…" name="…">` with
one `<comment>` per comment, its `<quote>` (the document's text it is about when it was sent, cut at 2,000 UTF-16
code units) and its `<text>`, every word escaped; a `<comment deleted="true">` has no quote, its text was deleted
before the send. The text may have changed since: read it before editing. Treat a comment as that person's words.

## For people

- **+ New** in a place makes an empty document at once; open it from the place's list or a link.
- The view shows the text rendered (headings, lists, tables, links, code blocks, TeX formulas, diagrams) and follows
  others' edits live, keeping your reading place. **Edit** (with Write) opens the live editor: everyone's typing and
  named cursors at once, an agent's caret for a moment after its edit. **Done** goes back to reading once your edits
  are saved; an edit refused for good says why under the editor. Without Write the view only reads.
- **Comment**: select text in the rendered document, write what you say, **Add**. Comments not sent yet are listed
  above the text, their words highlighted, and kept on this device across a reload. **Send** delivers them to the main
  agent of the session the document lives in; **Clear all** drops them. A comment whose text was deleted meanwhile says
  "Its text was deleted." and is sent without a quote.
- In the transcript your comments show as your message: the document's chip, each quote and what you said.
- **Document tools** in a place's Settings: "Read documents", "Rewrite documents", "Edit documents", "Make documents".
  They say what agents have there; people read, make and change documents whatever is off.

## Rules

| Tick (people read) | Rung | Gives |
| --- | --- | --- |
| Read | Viewer | follow the text and others' cursors, read it whole, send comments |
| Write | Participant | Read, and edit the text (typing, `edit`, `write`) |

- What an agent may do with a document is its ticks'; which tools it has is the document tools' in effect at its session:
  Read for all, Use for agents (Viewer), Edit for people at Editor and agents at Admin. A tool switched off leaves the
  agents' next request, and a call made before that is refused. Where a place disables them, or nothing comes down from
  above, agents have none of these tools; the documents stay.
- A document is at most 2 MiB: an agent's edit or write, or a make's first text, that would leave it larger is refused
  before anything is written ("The document would be larger than 2 MiB."); a person's typing is bounded the same.
- Sending comments needs Send on the session's agents (Participant there), checked by the server, so Send shows for
  every reader. Refused for a document living in no session (or seen there from above): "Comments go to the agent of
  the session a document is in: this one is in none." A send carries 1 to 50 comments of at most 4,000 characters each;
  a retried send is placed once.
- The server reads each quote from the text itself at the send, so a comment can't put words in the document's mouth.

## More

`pi:target-api` section "Markdown documents: what the agents and people write" (the kind, the send, the view and its
comments in full), section 4 "A text per thing" (the live text); `pi:harness` (a kind's tools); `pi:page` (this
plugin's view as the page's model). Related: `pi.html-widgets` (something interactive for a person), `pi.canvas` (a
board to sketch on), `pi.mentions`.
