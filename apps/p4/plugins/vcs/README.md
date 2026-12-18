# Version control

A session's changes as a review, like a pull request: the revisions from the base branch to the working copy, the
diff of one of them or of a span, and comments on lines that people send to the session's agent and that the agent
leaves for people (the review tools, `pi__vcs__tools`, given through the review tools thing in effect, `pi.vcs.tools`, one of the agent
tools: a switch per tool). The repository's own commands come from a backend plugin (`pi.git`).

## What it adds

- **The Changes pane** (a side entry of a session's view, beside Chat): the repository the session's conversation
  works in, read anew on its machine at each look.
- **`Vcs { session }`** (the review, on the server): the session's stack of revisions, a range's changed files and
  their patches, and the session's comments. Reached by a person or an agent present in the session; each read that
  reaches a machine checks the machine rule there (Use for a person, Work for an agent).
- **Review comments**: the session's own, each anchored to lines of one side of a file (`old` or `new`) with the
  lines' text, so it is found again in another range or after an edit.
- **Sent comments in the transcript**: a person's sent drafts, shown as their message.
- **`VcsBackends`** (a registry, `@earendil-works/p4/v1/server/vcs`): where a backend plugin contributes the commands
  of one system; of several that read a folder, the highest `priority` wins.
- **Review tools** (kind `pi.vcs.tools`) in a place's Settings under Agent tools: one switch per tool.

## For agents

`pi__vcs__tools` (behind code mode):

- `pi__vcs__tools__comments({ all? })`: the session's comments, oldest first, as
  `{ comment, thread?, path, side, line, endLine, quote, body, author, state }`. Open threads only; `all: true` adds
  resolved ones. People's drafts never show until they send them. A reply names its thread's first comment in
  `thread`.
- `pi__vcs__tools__comment({ path, line, endLine?, body })`: a new comment on lines `line` to `endLine` (1-based, both
  included) of `path` (relative to the repository's root) as the file is on disk now. It lands in the repository your
  conversation works in; working in no folder, in a repository without changes, or past the file's end, it is
  refused. Comments on the old side are made from the pane only.
- `pi__vcs__tools__reply({ comment, body })`: a reply in the thread of `comment` (any comment of it).
- `pi__vcs__tools__resolve({ comment, resolved? })`: resolves the thread; `resolved: false` opens it again.
- `make({ workspace?, disabled? })`, `config({ thing })`, `switch({ thing, tool, on })`: the review tools' own switches
  (people at Editor, agents at Admin; given while `manage` is on).

Bodies are Markdown, at most 8,000 characters. A person's sent comments reach the main agent as one message, a
`<review-comments root="…">` block with each comment's path, side, lines, quoted text and id: answer in their threads
with `pi__vcs__tools__reply`, and resolve what is done.

```ts
const { comments } = await tools.pi__vcs__tools__comments({});
for (const c of comments.filter((c) => c.author !== "agent" && c.thread === undefined)) {
	await tools.pi__vcs__tools__reply({ comment: c.comment, body: "Fixed: the width now resets the room." });
	await tools.pi__vcs__tools__resolve({ comment: c.comment });
}
await tools.pi__vcs__tools__comment({ path: "src/move.ts", line: 40, endLine: 52, body: "Two moves can race here: …" });
```

## For people

- **Changes** (the session's tab): the branch and its base (`live → origin/main`), the revisions (uncommitted changes
  first, then commits newest first) and what is shown: All changes, one revision (a click) or a span (Shift-click
  another). Refresh reads it again.
- **The diff**: beside Refresh, choose the stacked rows for Unified (old and new lines in one column) or the columns
  for Split (old and new side by side). Each changed file is syntax colored, with changed words marked and controls
  for Whole file, Collapse and Viewed. The file list above the diffs scrolls in a box of its own; a click on a row
  opens that file's diff and jumps to it.
- **Large changes**: a folder the range made with 100 files or more (generated output, a copied tree) is one entry,
  "New folder, 4260 files": Expand lists what is in it the same way, its path opens it in Files. A range of more than
  100 files, or a file with more than 2,000 changed lines, shows its diffs closed: Expand (or its row in the list)
  opens one. A diff over 256 KB says its size and shows on Show diff.
- **Comments**: Comment on a line or a span of lines, then Save: it is a draft until Send ("Send 2 comments") delivers
  your drafts to the session's main agent as one message. Reply, Edit, Remove (your own), Resolve and Reopen on a
  thread. A thread whose lines changed or left the range shows as Outdated, or under "Comments on files not in this
  range".

## Rules

- Present in the session: who sees and writes its review (a person or an agent with a row there).
- Only a comment's author edits or removes it; anyone present resolves or reopens.
- Only a person sends comments; a person's comment starts as a draft, an agent's is open at once.
- A stack lists at most 200 revisions (older ones are left out and said so), a range at most 3,000 files (a new
  folder's counting as one entry), a file's patch at most 1 MiB (cut at a line and said so); a comment quotes at most
  50 lines.
- The pane asks for a file's patch once its open section stayed near the screen for 150 ms, at most four at a time:
  a jump through the list asks for none of the files it passes, and a refresh never sends the page more patches at
  once than it draws (the server cuts a connection that falls 4 MiB behind).
- Working in no folder, or in a folder no backend knows, the pane says so; with no backend turned on it asks to turn on
  Git in Plugins.

## More

`pi.git` (the git backend), `pi.sessions` (where a session works), `pi.environments` (the machine rule), `pi.harness`
(code mode).
