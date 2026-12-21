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
  reaches a machine checks what the caller reaches there (`pi.files`' `placeReachNow`: Use or Read for a person, Work
  for an agent). Only a Read call reads the place's folders from `pi.files`, so `pi.vcs` doesn't require it: with
  `pi.files` off, Use and the agents review as before and Read is refused.
- **Review comments**: the session's own, each anchored to lines of one side of a file (`old` or `new`) with the
  lines' text, so it is found again in another range or after an edit.
- **Sent comments in the transcript**: a person's sent drafts, shown as their message.
- **`VcsBackends`** (a registry, `@earendil-works/pi-roam/v1/server/vcs`): where a backend plugin contributes the commands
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

- **Which conversation**: while the session has subagents, a picker above the pane chooses whose repository it shows:
  "Main conversation" or a subagent by its name (one working in a worktree, say). The address names the conversation,
  so a link or a reload shows the same one; it reads again at the end of that conversation's turns.
- **Changes** (the session's tab): the branch and its base (`live → origin/main`) over two parts, each scrolling on
  its own. With both uncommitted changes and commits, a switch over them picks what is shown: **Uncommitted** (the
  working copy against the last commit, where it opens: what the agent is working on) or **Branch** (everything since
  the base). The navigator: for Branch the commits, newest first, to pick what is shown (All changes, uncommitted ones
  included; one commit with a click, a span with Shift-click another; the newest five listed, the rest on "Show all"),
  then the range's files as a tree
  (folders open, a chain of single folders as one row, each file with how it changed and its lines). The diffs: every
  file's, a click on a file in the tree jumping to it. In a wide pane the navigator is a column beside the diffs; in a
  narrow one (beside the chat, a phone) it folds into a bar over them ("20 files changed +1368 −182"), open while there
  are no diffs to show. Refresh reads it again. In the same range it keeps the file you picked, even inside a new
  folder. If the file is gone and the range needs a pick, the navigator opens again.
- **Line counts**: the file tree shortens counts of 1,000 or more (K for thousands, M for millions). Hover over a
  file or focus its row with the keyboard for the exact counts. The range summary and diff headers always show
  exact counts.
- **The diff**: beside Refresh, choose the stacked rows for Unified (old and new lines in one column) or the columns
  for Split (old and new side by side). Each changed file is syntax colored, with changed words marked. Click the
  path to open the file. **All lines** includes unchanged lines in that file's diff; click again for just the context
  around changes. It keeps its setting through Collapse and Viewed. Binary files and files added or deleted in full
  have no extra context, so they show no toggle.
- **Large changes**: a folder the range made with 100 files or more (generated output, a copied tree) is a closed
  node of the tree ("4260 files"), its contents listed when it opens; its files' diffs show only one at a time, picked
  in the tree. **All files** returns to the list of diffs when available. A range of more than 100 files shows no
  diffs until a file is picked, then that one alone; a file with more than 2,000 changed lines shows its diff closed
  until opened. A diff over 256 KB says its size and shows on Show diff.
- **Comments**: Comment on a line or a span of lines, then Save: it is a draft until Send ("Send 2 comments") delivers
  your drafts to the session's main agent as one message. Reply, Edit, Remove (your own), Resolve and Reopen on a
  thread. Switching between Unified and Split keeps what you are typing. Cancel closes a comment, reply or edit
  without saving. While a diff is refreshing, its old lines are for reading only. If the lines you picked change or
  leave the diff in the same range, your note appears above the diff as Outdated. You can copy it or cancel, but
  it won't save against different lines. A saved thread whose lines changed or left the range shows as Outdated,
  or under "Comments on files not in this range".

## Rules

- Present in the session: who sees and writes its review (a person or an agent with a row there).
- A person with Use on the machine reads any repository on it; one with Read alone (a session's Participant or Viewer)
  only a repository inside the session's folders, its folder and its root both in them (a folder below a repository
  whose root is above the session's folder is refused), every path after following its links: "Only people who may
  use this machine can open files outside this place's folders." They comment there as anyone present does.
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
