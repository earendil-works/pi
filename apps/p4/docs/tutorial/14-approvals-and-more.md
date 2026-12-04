# 14 · Approvals, preferences, export

## The use case

Deploy fix is a shared session: Anna and Leo both talk to its agent. Leo is fine with the agent reading and editing
files, but he wants to see each `bash` command before it runs, and say yes or no from his phone, even if that takes an
hour. Separately, Leo wants the page dark on his phone while Anna keeps it light: a choice that is his alone, not a
thing anyone shares. And one day Anna wants to move the whole Coding workspace to a new Pi; that part is still to be
decided, and this chapter says what is settled.

## What you'll learn

- **Approvals with a hook:** a plugin's `beforeTool` hook parks a call until a person answers (a Durable signal); the
  base has no approvals machinery.
- **Preferences in full:** `definePreference`, the server's `Preferences` registry, `preferenceView`, `usePreference`,
  and `migrate` for the first change of meaning (`MyPreferences` inside).
- **Export and import:** the settled boundary (`exported`, `imported`, both or neither, over HTTP) and what is open.

## What Leo sees

*Deploy fix's transcript: the agent's bash call is parked, and the approvals plugin (an example plugin, not part of
p4's base) asks Leo in its own sheet.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › p3 › <b>Deploy fix</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="row"><span class="badge">$</span> bash <span class="muted">rm -rf build · parked</span></div>
    <div class="sheet">
      <div class="h">Approvals · Deploy fix</div>
      <div class="card">Run "rm -rf build"?<br/><span class="muted">asked by the agent of Deploy fix · 10:41</span></div>
      <span class="btn primary">Yes</span> <span class="btn">No</span>
    </div>
    <div class="note">The sheet is the approvals plugin's own; p4's base only parks the call while its hook says so.</div>
  </div>
</div>
```

## Approvals

### The concept

**Approval or request?** Chapter 10's request asks a person to make something the agent can't (a login), and the agent
carries on at once. An approval holds back one call the agent wants to make until a person says yes or no.

**Problem.** Some calls should not run on the agent's word alone, but withholding the tool takes it away for every
call, and the wait may take hours, through worker restarts. **Example:** in Deploy fix, Leo wants to see each risky
bash command before it runs, but the agent still needs bash. **Rule:** p4's base has no approvals machinery. A plugin
that wants approvals (or a policy that blocks some calls outright) gives the harness a Durable hook: `beforeTool` sees
each call and passes it, blocks it, or parks it with `sleep` until an answer arrives as a Durable signal. How the
question reaches a person, and who may answer, are the plugin's. The hook comes from an always-installed extension
(`HarnessPlugins`, in every conversation of every session) or from a kind's part (`hooks`), applied only while a thing
of the kind is held.

### The code: a gate on bash

```ts
// approvals/worker.ts: a plugin's gate on risky bash calls
import { bool, defineFacet, obj } from "@earendil-works/p4/v1";
import { defineExtension, defineSignal, HarnessPlugins, hook, ToolTask } from "@earendil-works/p4/v1/worker";

const Approval = defineSignal({ name: "approvals.decision", version: 1, schema: obj({ allow: bool() }) });
// isRisky (which commands need a yes) and digest (a hash of the arguments) are the plugin's own helpers

export default defineFacet((_host, self) => {
  self.contribute(HarnessPlugins, [defineExtension({ name: "approvals", hooks: [hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== "bash" || !isRisky(call.arguments)) return undefined;   // every other call passes
      const key = digest(call.arguments);                                       // other arguments, another question
      const answer = await api.readSignal(Approval, key, context);
      if (answer === undefined) return { sleep: { signals: [Approval.key(key)] } };   // parked until answered
      return answer.kind === "value" && answer.value.allow ? undefined : { block: "Not approved" };
    },
  })] })]);
});
```

- **As a kind's part:** the same `hook(...)` array, made once, given as `hooks` by the part of a deploy kind,
  `thingHarness(self, DeployKind, (things) => ({ tools: deployTools(things), hooks: APPROVALS }))`, gates only while
  the agent holds a deploy target; letting the last one go wakes its parked calls, which are checked again without the
  gate: each runs if its tool is still offered and the other gates pass.
- **Order:** hooks run in install order: the always-installed extensions present when the worker opened, then every
  extension added later in the order added (each kind's, an always-installed one contributed later). A hook that
  rewrites the arguments may run after a gate saw them, so a gate can't rely on its place.
- **A throwing hook:** a throwing `beforeTool` blocks the call with its text, reported nowhere; any other is reported
  naming its kind and skipped.
- **Every wake asks again:** the answer, an extension installed or removed, and a reopened harness wake the call, and
  its `beforeTool` hooks run again from the top. Keyed by the arguments, a yes never applies to another command.
- **The plugin delivers the answer:** whatever shows Leo the question hands his answer to the parked task with
  Durable's `harness.signal()`; who may answer is the plugin's rule (here: holders of Send on the session's agent
  thing, through `SessionAccess`).
- **The tool card** shows the call as parked while its slot sleeps; the session's run state has no "waiting for
  approval" (nothing in the base tells a person's yes apart from any other sleep).
- **Code mode:** a direct call parked by a hook sleeps durably. A script waiting on a parked nested call keeps its own
  invocation: the worker may be killed and replays the script up to the waiting call, but it doesn't go idle by itself
  while it waits ([earendil-works/pi#12026](https://github.com/earendil-works/pi/issues/12026) item 1).
- **Management calls go straight through** (chapter 13): an agent holding Manage people or Manage ticks uses them
  directly.

### What happens when the command changes while it waits

1. The agent's `bash` call `rm -rf build` parks under the key of its arguments; Leo sees "Run rm -rf build".
2. Anna stops the run. Stop ends the task, and the parked call with it.
3. Anna sends a new message; the agent calls bash with `rm -rf build dist`: other arguments, another key, a new
   question.
4. Had another hook rewritten the arguments before the wake, the gate would read another key and ask again: a yes is
   never applied to a different command.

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
| `coding.sidebar` | coding | the rail's arrangement: section order, collapsed groups, time windows; fixed defaults until step 5 (its pins are the coding app's mark `coding.pinned`, not a preference: [ERNDL-1277](https://linear.app/earendil/issue/ERNDL-1277), planned) |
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
| `hook(ToolTask, { beforeTool })` | a call passed (`undefined`), blocked (`{ block }`) or parked (`{ sleep: { signals } }`): Durable's |
| `defineSignal`, `api.readSignal` | the answer a parked call waits for, read on every wake |
| `HarnessPlugins`; a part's `hooks` | an extension in every conversation; a kind's hooks, only while a thing of it is held |
| `definePreference(key, { version, schema, default, migrate? })` | a per-person value, declared in shared code |
| `Preferences` | the server registry; writes are checked against the schema |
| `preferenceView(self, { preference, title, View })` | a part in `/me` → Preferences |
| `usePreference(P)` | `[value, set]` for the signed-in person, live (through `MyPreferences`, internal) |
| `exported`, `imported` | export and import hooks, both or neither; to be decided |

Next: [15 · Under the hood](15-under-the-hood.md), the things store behind every chapter so far.
