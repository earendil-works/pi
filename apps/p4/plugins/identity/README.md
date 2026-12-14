# Pi Identity

Tells every agent what Pi Roam is, and lets it read Pi Roam's docs and every installed plugin's on demand.

Each request carries one short `identity` section: what the agent is, where it runs, and that the docs answer
questions about Pi Roam. The rest costs nothing until it is read. Code mode lists the `docs` namespace in one line;
`api("docs")` explains it; `docs__list` lists every doc with its title, summary and size; `docs__read` reads one.

## Docs for your plugin

A plugin documents itself with Markdown files in its folder, found again at each call (no apply needed):

- `README.md`: what the plugin does, for people choosing plugins and for agents. Its doc id is the plugin's path
  (`notes`, `acme-suite/polls`).
- `docs/<topic>.md`: more topics, each its own doc, `<plugin>:<topic>` (`identity:pi-roam`).

Each doc starts with a `# Title` line and then one short paragraph: the listing shows that paragraph as the doc's
summary, so it says what the doc answers. Keep docs focused: an agent reads a doc whole, and the listing shows its
size in tokens first.
