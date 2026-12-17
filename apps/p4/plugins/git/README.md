# Git

Git repositories for the version control plugin's reviews (`pi.vcs`): a branch's commits since it left the default
branch (`origin/HEAD`, else `main` or `master`), the uncommitted changes (staged, unstaged and untracked together) and
their diffs.

Git runs on the session's machine without a shell, against a repository's configuration as untrusted: no optional
locks (the agent's own git never waits on a review), no prompts, no pager, no system configuration, no fsmonitor,
literal pathspecs, every configured clean and smudge filter turned off, and no external diff or text conversion. Each
command has a time limit and a bound on what it prints.
