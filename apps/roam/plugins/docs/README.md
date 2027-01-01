# Docs

Tells every agent what Pi and Pi Roam are, and lets it read Pi Roam's docs and every plugin's on demand. This doc says
which docs there are, how they are named, and how an agent lists and reads them (whole, by section, in parts, or as an
outline).

## What it adds

- **The `identity` section**: one short section in every request of every conversation: what the agent is, where it
  runs, and that the docs answer questions about Pi Roam (start with `pi:pi-roam`); while the agents hold Work on This
  device, also where Pi Roam's code is on this machine (the built-in plugins and the API as source, the `.d.ts` of
  Chord, Durable and pi-ai, Chord's docs). Its text changes only with those, so the provider's prompt cache keeps it.
  The rest costs nothing until it is read.
- **The docs tools** (namespace `pi__docs__tools`, behind code mode): given through the docs tools thing in effect (`pi.docs.tools`,
  one of the agent tools, seeded in Pi), one switch per tool and `manage` (the kind's own tools). Code mode lists the namespace in one line; `api("pi__docs__tools")`
  explains it.
- **The docs object** (`pi.docs.docs`, on the server): what the tools read, for sessions' agents only.

## For agents

`pi__docs__tools`:

- `pi__docs__tools__list({ prefix? })`: the docs with their titles, summaries and sizes: Pi Roam's own first, in their reading
  order, then each plugin's (its title, description and state on the Plugins page, on or off, and its README and
  topics). `prefix` lists only the plugins whose name starts with it. Answers `{ base, plugins, root? }`: `root`
  says where Pi Roam's code is, each a full path (`root` its package folder, `plugins`, `api` and `web` the source of
  the built-in plugins and the API, `chord`, `durable` and `ai` their type declarations, `chordDocs` Chord's docs).
- `pi__docs__tools__read({ doc, section?, part?, outline?, page? })`: one doc whole, a section of it (a key from the outline,
  `h0` (the text before the first heading), `h1`, ..., or a heading's exact text), a part of either (`part`: the n-th of `parts` pieces of at most 30,000
  characters, which joined are the text exactly), or its outline (`outline: true`: the headings with their keys and
  sizes, paged by `page`).

```ts
const listed = await tools.pi__docs__tools__list({ prefix: "pi.canvas" });
const outline = await tools.pi__docs__tools__read({ doc: "pi:recipes", outline: true }); // { headings, page, pages }
const { text } = await tools.pi__docs__tools__read({ doc: "pi:recipes", section: "h12" }); // a section by key or heading text
const piece = await tools.pi__docs__tools__read({ doc: "pi:recipes", part: 1 }); // { text, part, parts, chars }
return text;
```

A script's answer is cut past 40,000 characters: return a part's `text` or what you searched out of it, not whole docs.

While `manage` is on, the kind's own tools are there too: `make({ workspace?, disabled? })` (agents at Admin),
`config({ thing })` (the switches off) and `switch({ thing, tool, on })` (`list`, `read` or `manage`; Edit).

The doc ids:

- `pi:<topic>`: Pi Roam's own, shipped with it: the overview `pi:pi-roam`, the plugin guides (`pi:writing-plugins`,
  `pi:plugins`, `pi:recipes`), what each release changed and broke (`pi:changelog`, a section per version) and the
  references. `pi:target-api`, `pi:things` and `pi:sessions` are read by section
  only: reading one without a `section` is refused (its outline lists the sections), and its title's section answers
  only its introduction.
- A plugin's `README.md` is its name (`pi.markdown-documents`), each of its `docs/<topic>.md` is `<name>:<topic>`.
  A kind `pi.markdown-documents.document` is plugin `pi.markdown-documents`'s.

Each doc starts with a `# Title` line and one short paragraph: the listing shows that paragraph as the doc's summary,
so it says what the doc answers (`pi:changelog`'s is in the list itself, `SHIPPED_DOCS`: a changelog starts with its
newest version). A section runs to the next heading of its level; headings are read as CommonMark reads
them, none inside code. A README row takes its plugin manifest's title and description; a topic's its own head.

## Rules

- Any session's agents may read the docs; nobody else holds the docs object.
- A file's path on This device, and where Pi Roam's code is, are listed only for a session whose agents hold Work
  there, asked at each call; the `identity` section names the code only while the worker's holding gives This device
  with Work. The folders are the server's own (`PI_ROAM_CODE`, `/v1/server` and `/v1/worker`): resolved once at its
  start from its package folder, each dependency as Node resolves it from there.
- Every doc is read at each call, nothing cached: a doc edited, added or removed shows at the next call, no apply
  needed. A doc is read only by an id the listing resolves, never by a path the caller gives. A whole doc is read
  within the plugin-file reader's 1 MiB bound; a section-only doc is answered a section at a time.
- Refused and shadowed plugin folders aren't listed: they hold no name.
- Both tools are reads, so a restart runs them again.

## More

`pi:target-api` section "Who the agent is, and the docs"; `pi:pi-roam` (where to start); `pi:names` (how docs and
plugins are named). Related: `pi.control` (the plugins' states the listing shows).
