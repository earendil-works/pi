# The p4 tutorial

Building plugins and apps on p4's target API ([`../target-api.md`](../target-api.md), decisions 1 to 205 in
[`../things-decisions.md`](../things-decisions.md)), one running story: Anna's family Pi and her coding app. It
teaches the API the rework builds; it is not released yet. Each chapter builds on the ones before it.

Rendered with diagrams and mocks: [p4 tutorial: building plugins and apps on the target API, v3.5 (Radius
artifact)](https://radius.earendil.com/artifact/01m8hzdr7cesjs1perjwhaeq29), visible to the Earendil organization;
rendered from these chapters (its title on Radius still says p3; the Markdown here is the source).

The tutorial must stay true to what is built: a change to the target API updates the chapters that show it in the same
change (`apps/p4/docs/README.md`, "Rules for this folder").

Code blocks start with what they are: `// <path>` is that whole file as of the chapter, `// excerpt: <path>` part of
one; an excerpt that belongs to no single file names its place (`page code`, `worker code`, a code-mode script, an
entry point).

1. [Hello, thing: a shared grocery list](01-hello-thing.md)
2. [Agents use it: the agent reads and adds groceries](02-agents-use-it.md)
3. [Read and write: Leo may read, not change](03-read-and-write.md)
4. [Making things: new notebooks from the page and from an agent](04-making-things.md)
5. [Workspaces: Groceries, seen from below](05-workspaces.md)
6. [People: guests, groups, and who is here](06-people.md)
7. [Who may: ticks, cell by cell](07-who-may.md)
8. [Contributions: instructions and skills](08-contributions.md)
9. [Interfaces: This device and an SSH host](09-interfaces-machines.md)
10. [Logins and secrets: signing in to OpenAI](10-logins-and-secrets.md)
11. [Sessions: a workspace with agents in it](11-sessions.md)
12. [An app: the coding app](12-an-app.md)
13. [Super Admin and setup agents](13-super-admin.md)
    - 13b. [Polls: an agent asks the room](13b-polls.md)
14. [Approvals, preferences, export](14-approvals-and-more.md)
15. [Under the hood: the things store](15-under-the-hood.md)
16. [Reference](16-reference.md)
17. [Appendix: p4 for systems people](17-nt-analogy.md)
