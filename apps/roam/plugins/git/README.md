# Git

Git repositories for the version control plugin's reviews (`pi.vcs`): a branch's commits since it left the default
branch, the uncommitted changes and their diffs. Turned on, the Changes pane of a session working in a git repository
shows them.

## What it adds

- **The git backend** (contributed to `pi.vcs`'s `VcsBackends` as `git`): reads the repository holding a session's
  folder on the session's machine.
  - **The stack:** the uncommitted changes first while there are any (staged, unstaged and untracked together, one
    entry), then the branch's commits newest first, back to where it left the default branch.
  - **The default branch:** `origin/HEAD`'s, else the first of `origin/main`, `origin/master`, `main`, `master` that
    exists. With none, the stack reaches back to the root commit. Either way it shows at most 200 commits.
  - **A range's diff:** from the commit before its oldest end (the empty tree before a root commit, `HEAD` before the
    uncommitted changes) to its newest end (the files on disk for the uncommitted changes).
  - **A new folder:** a folder the range made (the tree before it has no such folder) holding 100 files or more is
    one entry with its count in place of its files, the topmost such folder only (or the folder inside it holding all its
    files: `eval/prompt-cull/` rather than an `eval/` holding nothing else); asked for the folder, its files and
    its own new folders are listed the same way. Untracked files' lines are counted for the first 200 listed, eight
    files read at a time.

## For agents

No tools of its own: agents read, write and answer review comments with `pi.vcs`'s review tools (`pi__vcs__tools`:
`comments`, `comment`, `reply`, `resolve`) and read the changes with git themselves. A review's git never takes a
lock, so the agents' own git commands never wait on it.

## For people

Nothing to set: with Git turned on in Plugins, a session working in a git repository shows its changes in the Changes
pane. "The revisions in this range are no longer in the repository. Refresh to see the current ones." means the branch
moved under the pane (a commit, a rebase): Refresh reads it again.

## Rules

- **Git runs on the session's machine without a shell**, against the repository's configuration as untrusted: no
  optional locks, no prompts, no pager, no system configuration, no fsmonitor, literal pathspecs, every configured
  clean and smudge filter turned off, and no external diff or text conversion.
- **Each command has a time limit** (15 s) and a bound on what it prints; a failure says git's own words ("Git
  failed: …").

## More

`pi.vcs` (the review and the Changes pane), `pi.environments` (machines).
