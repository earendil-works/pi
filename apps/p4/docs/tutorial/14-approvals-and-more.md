# 14 · Approvals, preferences, export

## The use case

Deploy fix is a shared session: Anna and Leo both talk to its agent. Leo is fine with the agent reading and editing
files, but he wants to see each `bash` command before it runs, and say yes or no from his phone, even if that takes an
hour. Separately, Leo wants the page dark on his phone while Anna keeps it light: a choice that is his alone, not a
thing anyone shares. And one day Anna wants to move the whole Coding workspace to a new Pi; that part is still to be
decided, and this chapter says what is settled.

## What you'll learn

- **Approval gates:** a harness part's `gates` hold a specific tool call until a person with Send answers; how the
  call parks, reaches the inbox and wakes (`RunState.waiting`, the parked tool card; `ApprovalAnswer` inside).
- **Preferences in full:** `definePreference`, the server's `Preferences` registry, `preferenceView`, `usePreference`,
  and `migrate` for the first change of meaning (`MyPreferences` inside).
- **Export and import:** the settled boundary (`exported`, `imported`, both or neither, over HTTP) and what is open.

## What Leo sees

*Leo's inbox sheet over the coding app: the agent of Deploy fix wants to run a command. The session's rail row shows
"waiting for approval"; the transcript's bash card is parked.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › p3 › <b>Deploy fix</b></span><span class="who">Leo</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">p3</div>
      <div class="row on"><span class="dot"></span> Deploy fix <span class="chip">waiting for approval</span></div>
      <div class="row"><span class="dot"></span> ERNDL-1193</div>
    </div>
    <div class="main">
      <div class="row"><span class="badge">$</span> bash <span class="muted">rm -rf build · parked: waiting for approval</span></div>
      <div class="sheet">
        <div class="h">Inbox · Deploy fix</div>
        <div class="card">Run "rm -rf build"?<br/><span class="muted">asked by the agent of Deploy fix · 10:41</span></div>
        <span class="btn primary">Yes</span> <span class="btn">No</span> <span class="input">why (optional)</span>
      </div>
      <div class="note">Shown to holders of Send on Deploy fix's agent thing. Leo has Send: everyone here does by default.</div>
    </div>
  </div>
</div>
```

## Approvals

### The concept

**Approval or request?** Chapter 10's request asks a person to make something the agent can't (a login), and the agent
carries on at once. An approval holds back one call the agent wants to make until a person says yes or no. In both,
the caller never picks where the answer goes: it is derived from the call or the ask.

**Problem.** Some calls should not run on the agent's word alone, but withholding the tool takes it away for every
call, and the wait may take hours, through worker restarts. **Example:** in Deploy fix, Leo wants to see each bash
command before it runs, but the agent still needs bash. **Rule:** a harness part declares **gates**: which of its
tools need a person's yes, and the text people see. The harness does the rest: it parks the call, raises an approval
record, shows it in the inbox to the holders of Send on the session's agent thing, and wakes the call with the answer.
Built in rework step 5.

*An approval: the call parks at the gate, the inbox shows the record, the answer is signalled to the parked task and
checked again before the call runs.*

```mermaid
sequenceDiagram
  participant M as Model
  participant W as Worker (Deploy fix)
  participant S as Server: inbox
  participant L as Leo's page
  M->>W: bash { command: "rm -rf build" }
  W->>W: gate: this call needs a yes
  W->>S: approval record: session, task, rule, arguments, why
  rect rgb(255,244,229)
  W->>W: park: sleep on ApprovalAnswer
  end
  S->>L: inbox item "Run rm -rf build"
  L->>S: yes
  S->>W: SessionInbox.deliver({ approval })
  W->>W: harness.signal(task, ApprovalAnswer, key, { ok: true })
  W->>W: wake: same arguments, same rule version, Leo still has Send: run
```

1. **At the gate** one dispatcher hook, always installed in every conversation of the session and run after every
   other `beforeTool` hook, asks each rule with the arguments as Durable will validate them. For a call that needs a
   yes it creates an approval record: the session, the tool task's id, the signal (`ApprovalAnswer`, key: the record's
   id), rule and version, the normalized arguments, the workspace the call acts on, `why`. One active record per task
   and rule.
2. **The call parks.** It sleeps on that signal and holds no invocation.
3. **The inbox** shows the record to the holders of Send on the session's agent thing, the session labelled under the
   hidden-names rule (chapter 5).
4. **The answer goes to that worker.** The server records it with the responder, calls the worker's `SessionInbox`
   (admitted for the server only), and the worker signals the task. A duplicate counts as delivered; a task that
   ended (Stop) closes the record. A worker that is down gets it when it starts.
5. **On wake** the dispatcher checks the answer against the call as it stands now. Other arguments, another rule
   version, or a responder who lost Send supersede the record, and a new one is raised. A yes runs the call; a no
   blocks it with `why`. An open record whose part is gone blocks the call ("the approval rule is not installed"); it
   never runs unapproved.

### The code: a gate on bash

The coding tools' part (the built-in kind fixed in Coding, chapter 12), with a gate. The rule shown (every bash call)
is the API's example; which calls the coding tools gate is the plugin's choice, open in
[ERNDL-1281 Approvals: gates before a tool runs](https://linear.app/earendil/issue/ERNDL-1281).

```ts
// tools/worker.ts: the coding tools' part, plus `gates`
import { defineFacet } from "@earendil-works/p4/v1";
import { createCodingTools, thingHarness } from "@earendil-works/p4/v1/worker";
import { CodingToolsKind } from "./contract.ts";

export default defineFacet((_host, self) => {
  thingHarness(self, CodingToolsKind, (things) => {
    const nearest = things.at(-1);                      // stacking "nearest": the last is the nearest
    if (nearest === undefined) return {};
    const tools = (createCodingTools().tools ?? [])
      .filter((tool) => nearest.granted.has(tool.name))
      .map((tool) => ({ ...tool, direct: true as const }));
    return {
      tools,
      gates: [
        {
          rule: "bash",
          version: 1,
          tools: ["bash"],
          // undefined: no approval needed for this call.
          needs: (call) => ({ why: `Run ${String(call.arguments.command)}` }),
        },
      ],
    };
  });
});
```

| Field | Meaning |
|---|---|
| `rule`, `version` | the rule's name and version; a record raised under an older version is superseded |
| `tools` | the tool names the gate looks at |
| `needs(call)` | `undefined`: no approval for this call; else `{ why }`, the text people see |

- **Answer type:** `{ ok: boolean; why?: string }`.
- **Gates apply everywhere in the session:** top-level conversations, subagents, and the calls a code-mode script
  makes.
- **"Waiting for approval"** in the coding rail (`RunState.waiting`, chapter 12's status mark) comes from the open
  record, not from Durable's sleeping slot. The tool card shows the call as parked, with `parked.why: "approval"`.
- **Code mode:** a direct gated call sleeps durably. A script waiting on a gated nested call keeps its own invocation:
  the worker may be killed and replays the script up to the waiting call, but it doesn't go idle by itself while it
  waits ([earendil-works/pi#12026](https://github.com/earendil-works/pi/issues/12026) item 1).
- **Not `terminate`:** Durable's `terminate` ends a run only when every call of the round asks for it, and code mode
  drops it. Gates park.
- **Management calls are never gated** (chapter 13): an agent holding Manage people or Manage ticks uses them directly.
- **Open (Armin, [ERNDL-707 Inbox (questions, approvals, notices)](https://linear.app/earendil/issue/ERNDL-707)):** how
  approval items look in the inbox and whether they take claims.

### What happens when the command changes while it waits

1. The agent's `bash` call `rm -rf build` parks; Leo sees "Run rm -rf build".
2. Anna stops the run. Stop ends the task; the record closes, and Leo's item goes away.
3. Anna sends a new message; the agent calls bash with `rm -rf build dist`. That is a new task: a new record, a new
   item.
4. Had the arguments changed under the same task (another hook rewrote them before the wake), the dispatcher would
   find a record for other arguments, supersede it and raise a new one. A yes is never applied to a different command.
5. Had Anna withheld Leo's Send before the wake, his yes would supersede too: a responder who lost the right doesn't
   count.

## Preferences

### The concept

**Problem.** Some choices belong to one person, everywhere: the theme, the language, where `/` opens (chapter 13).
They aren't things: nobody shares them, and nothing needs ticks on them. **Example:** on main each plugin added its own
section to `/me` through `MeSections` and stored the value its own way. **Rule:** a **preference** is a value per
person and key, declared in shared code, registered on the server, shown in `/me` → Preferences, and read and written
live on the page by the signed-in person only.

*A preference: declared once, registered on the server (the schema checks writes), shown in /me, read and written by
the signed-in person through MyPreferences.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Leo"]
    VIEW["preferenceView<br/><small>a part in /me</small>"]
    HOOK["usePreference(Theme)<br/><small>[value, set], live</small>"]
  end
  subgraph SERVER["Server"]
    REG["Preferences registry<br/><small>Theme's schema</small>"]
    MINE["MyPreferences<br/><small>person from the principal</small>"]
    DB[("preference values<br/><small>per person and key</small>")]
  end
  VIEW --> HOOK
  HOOK == "set('dark', ctx)" ==> MINE
  MINE -- "check against the schema" --> REG
  MINE --> DB
  DB -. "live value" .-> HOOK
  class HOOK,REG focus;
  class VIEW plugin;
  class MINE things;
  class DB store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

*Leo's /me → Preferences: the chrome's theme part and Start in. Anna's pages don't change when Leo picks dark.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><b>/me</b> › Preferences</span><span class="who">Leo</span></div>
  <div class="body">
    <div class="h">Theme</div>
    <div class="row"><span class="btn">System</span> <span class="btn">Light</span> <span class="btn primary">Dark</span></div>
    <div class="h">Start in</div>
    <div class="row"><span class="input">Family ▾</span> <span class="muted">default: home</span></div>
  </div>
</div>
```

### The code: the theme

```ts
// excerpt: chrome/preferences.ts
// the theme's part (the chrome plugin also has the language and Start in)
import { definePreference, oneOf } from "@earendil-works/p4/v1";

/** The page's colours: the system's, or always light or dark. */
export const Theme = definePreference("chrome.theme", {
  version: 1,
  schema: oneOf("system", "light", "dark"),
  default: "system",
});
```

```ts
// excerpt: chrome/server.ts
// the theme's part (the chrome plugin also has the language and Start in)
import { defineFacet } from "@earendil-works/p4/v1";
import { Preferences } from "@earendil-works/p4/v1/server";
import { Theme } from "./preferences.ts";

export default defineFacet((_host, self) => {
  self.contribute(Preferences, [Theme]);
});
```

```tsx
// excerpt: chrome/web.tsx
// the theme's part (the chrome plugin also has the language and Start in)
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { preferenceView, useAction, useMessages, usePreference } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { Theme } from "./preferences.ts";

const THEMES = ["system", "light", "dark"] as const;

export default defineFacet((_host, self) => {
  preferenceView(self, { preference: Theme, title: messages.message("theme"), View: ThemePicker });
  self.contribute(Translations, messages.translations);
});

/** The theme in /me → Preferences: the signed-in person's value, written as they pick. */
function ThemePicker() {
  const [theme, setTheme] = usePreference(Theme);
  const action = useAction();
  const { t } = useMessages(messages);
  return (
    <div role="radiogroup">
      {THEMES.map((each) => (
        <button key={each} aria-pressed={theme === each} onClick={() => action.run((ctx) => setTheme(each, ctx))}>{t(each)}</button>
      ))}
      {action.error && <span role="alert">{action.error}</span>}
    </div>
  );
}
```

The chrome's `messages.ts` gains `theme`, `system`, `light` and `dark`.

- **`usePreference(P)`** answers `[value, set]`; `set(value, ctx)` returns a promise that rejects with the refusal (a
  value the schema refuses), so a form calls it through `useAction`.
- **The person comes from the principal** (who the connection is signed in as), never from an argument: `MyPreferences`
  is a remote object for the signed-in person, so one person can't read or set another's.
- **Values:** absent means the default. A key no plugin registers is kept and ignored, and counts again when its plugin
  returns.
- **No worker part:** an agent can't read or set preferences.
- **Until step 5** `/me` keeps `MeSections` and the View menu switches by `?view=`.

### The first change of meaning: `migrate`

Version 1 has no `migrate`. The first time a preference's meaning changes, version 2 declares one, and a value stored
under an older version goes through it when read. Example: the chrome splits "dark" into "dark" and "dim" and renames
"system" to "auto":

```ts
// excerpt: chrome/preferences.ts
// version 2
export const Theme = definePreference("chrome.theme", {
  version: 2,
  schema: oneOf("auto", "light", "dark", "dim"),
  default: "auto",
  migrate: (old, from) => (from === 1 && old === "system" ? "auto" : old),
});
```

### The preferences p4 has

| Preference | Plugin | What it holds |
|---|---|---|
| `chrome.theme` | chrome | system, light or dark |
| language | chrome | the language messages show in |
| Start in | chrome | where a page load at `/` goes instead of home; inside the page `/` stays home; one the person is no longer present in is ignored |
| `coding.sidebar` | coding | the rail's arrangement: section order, collapsed groups, time windows; fixed defaults until step 5 (its pins are the coding app's mark `coding.pinned`, not a preference: [ERNDL-1276](https://linear.app/earendil/issue/ERNDL-1276), planned) |
| `views` | things | per workspace, the view the person chose in the View menu, and at home the home view (chapter 13) |

### What happens when Leo picks dark

1. Leo opens `/me` → Preferences; `ThemePicker` shows "system" (no value stored: the default).
2. He clicks Dark. `setTheme("dark", ctx)` writes through `MyPreferences` for Leo's principal; the server checks
   `"dark"` against the registered schema and stores it under (Leo, `chrome.theme`).
3. Every page Leo has open re-renders: `usePreference` is live. Anna's pages don't change.

## Export and import (to be decided)

[ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238) decides this in its first
version, not in a step of this rework. The real use: moving the Coding workspace, with its instructions, skills,
session defaults and notes, to another Pi. Settled is the boundary: two `thingServer` hooks, both or neither (a
TypeScript union refuses one alone), and transfer over HTTP.

```ts
// excerpt: @earendil-works/p4/v1/server
// thingServer's export and import hooks
exported(thing: string, out: ArchiveOut, ctx: Ctx): Promise<void>;                      // JSON parts and streamed entries
imported(thing: string, input: ArchiveIn, fromVersion: number, ctx: Ctx): Promise<void>;
```

- **Never copied:** secrets, sign-in attempts, grants and their sources. The importer is the maker of what an import
  makes; `making` doesn't run for it. A login comes over without its credential.
- **References to other things** go through `out.ref(thing)` and `input.ref(ref)`: one in the same archive resolves to
  its new id; one that isn't is dropped and shown.
- **Still to decide:** who may export and import (an export policy, Make at the destination), what a workspace export
  holds, the manifest (kind versions), staging so a failed import leaves nothing visible, the
  endpoints. Until then, write neither hook.

## Recap

| API | What it does |
|---|---|
| `gates: [{ rule, version, tools, needs }]` | a part's tool calls that wait for a person's yes ([16 · Reference](16-reference.md)) |
| `ApprovalAnswer`, `{ ok, why? }` | internal (the base's and things plugin's, not an entry point): the signal a parked call sleeps on |
| `RunState.waiting`, `parked.why: "approval"` | the rail's "waiting for approval" and the parked tool card |
| `definePreference(key, { version, schema, default, migrate? })` | a per-person value, declared in shared code |
| `Preferences` | the server registry; writes are checked against the schema |
| `preferenceView(self, { preference, title, View })` | a part in `/me` → Preferences |
| `usePreference(P)` | `[value, set]` for the signed-in person, live (through `MyPreferences`, internal) |
| `exported`, `imported` | export and import hooks, both or neither; to be decided |

Next: [15 · Under the hood](15-under-the-hood.md), the things store behind every chapter so far.
