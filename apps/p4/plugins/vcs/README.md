# Version control

A session's changes as a review, like a pull request: the revisions from the base branch to the working copy, the
diff of any one of them or of all together, and comments on lines that people send to the session's agent and that the
agent leaves for people. The repository's own commands come from a backend plugin (`pi.git`), contributed to
`VcsBackends`.

## What it shows

The Changes pane of a session works where the session's conversation works. It shows the branch and its base, the
revisions (uncommitted changes first, then commits newest first), and a range picked from them: all changes, one
revision, or a span (shift-click). Below, every changed file with its diff: syntax colored with the page's Shiki (the
same colors as the File pane), changed words marked, unified or split.

## Comments

A comment is the session's, anchored to lines of one side of a file (`old` or `new`) with the lines' text, so it is
found again in another range or after an edit, and shown as outdated when its lines are gone. A person's comments are
drafts until Send delivers them to the session's main agent as one message. The agent reads, adds, replies to and
resolves comments with the tools of the `review` namespace.
