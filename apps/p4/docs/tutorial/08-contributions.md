# 8 · Contributions: instructions and skills

## The use case

Anna is tired of telling every new session the same things: "Leo is vegetarian. We shop at the
Saturday market." She writes them once, as instructions in Family, and every session below (Weekly shop, and any
she starts later) has them in its agent's prompt. At work it is the same with two levels: the coding workspace has
base instructions ("Use tabs. Never push to main.") and the project p3 adds its own rules; the agent in Deploy fix gets
both, base first. Coding also has a skills folder: how-tos the agent reads only when a task needs one, and that change
whenever someone adds a folder on disk.

## What you'll learn

- **Ticks as contributions:** a tick can hand the agent something instead of guarding something. Instructions' Use
  puts their text into the prompt; skills' Use gives a tool to read them. Same cells, same Who may.
- **Prompt sections:** a harness part's `prompt`, Durable's `{ key, render }` (Durable: the agent runtime p4's harness
  is built on), read at every request.
- **Skills:** a set's list in a prompt section and `skills_read`; the nearer set wins a name.
- **`again` and `againWhen`:** a part that follows state that isn't a grant (a skills folder that changes).
- **`stacking`:** `"all"` (every thing of the kind that reaches a workspace applies) or `"nearest"` (only the nearest,
  whole).

## What Anna sees

*Family's instructions, as Anna: she holds Edit, so she can change the text; everyone here reads it through Read,
agents get it through Use.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Family instructions</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">Settings</div>
    <div class="row"><span class="input">Leo is vegetarian. We shop at the Saturday market. Keep plans under 80 € a week.</span></div>
    <div class="row">Language <span class="input">English ▾</span> <span class="btn primary">Save</span></div>
    <div class="h">Who may</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Follow these instructions</th><th>Edit</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td></td><td></td></tr>
      <tr><td>Agents</td><td></td><td><span class="c given"></span></td><td></td></tr>
      <tr><td>Anna <span class="muted">(made it)</span></td><td><span class="c given"></span></td><td></td><td><span class="c given"></span></td></tr>
    </table>
    <div class="note">Read and Edit are for people (permissions), Use for agents (a contribution).</div>
  </div>
</div>
```

*What reaches the agent in Deploy fix: two instructions things stack, base first; the skills come from Coding.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">Context</div>
    <div class="row"><span class="switch on"></span> <span class="badge">I</span> Base instructions <span class="muted">· from Coding</span></div>
    <div class="row"><span class="switch on"></span> <span class="badge">I</span> Project rules <span class="muted">· from p3</span></div>
    <div class="row"><span class="switch on"></span> <span class="badge">S</span> Skills <span class="muted">· from Coding · release, review-pr, sql-migrations</span></div>
    <div class="note">The prompt gets Base instructions, then Project rules: nearest last.</div>
  </div>
</div>
```

## Permission or contribution

**Problem.** Some ticks guard something: notes' Write lets a party change a notebook. Others hand the party something:
Anna wants Family's instructions to reach the agents, and to switch them off for one session, with the same table and
the same rules she already knows.

**Example.** The instructions kind has three ticks. **Read** is for people: with it, a person sees the text. **Use**
is for agents: with it, the instructions' text goes into the agent's prompt. **Edit** is for people, includes Read
and adds `set`: with it, a person changes the text. Anna (the maker) has Read and Edit; Everyone here has Read and the
Agents row Use by default. To keep Family's instructions out of Kids' corner's sessions, Anna sets ✕ on Use in the
Agents row there, exactly as she withheld Write in chapter 7.

**Rule.** A tick is either a **permission** (may see, may change) or a **contribution** (something the party gets:
text in its prompt, a tool in its hands, defaults that apply). Both are ordinary ticks: given, withheld and added up
the same way, shown in the same Who may table. The difference is only in what the kind's harness part does with them.

Both built-in kinds are declared by the prompt plugin and exported from `@earendil-works/p4/v1`, so an app can make them
(chapter 12; starter things a new workspace comes with, not fixed, are [ERNDL-1408 p4: starter things an app's
workspace comes with (not fixed), and work after a workspace's make](https://linear.app/earendil/issue/ERNDL-1408)):

```ts
// excerpt: prompt/contract.ts
// the parts this chapter uses
export const InstructionsKind = defineThing("prompt.instructions", {
  version: 1,
  makers: "people",
  state: { text: InstructionsText, language: Language },
  methods: { set: method(obj({ text: InstructionsText, language: Language })) },
  ticks: {
    read: { label: messages.message("instructionsTickRead"), for: "people", gives: ["text", "language"] },
    use: { label: messages.message("instructionsTickUse"), for: "agents", gives: ["text", "language"] },    // the prompt section
    edit: { label: messages.message("instructionsTickEdit"), for: "people", gives: ["read", "set"] },   // Edit includes Read
  },
  defaultTicks: { everyone: ["read"], agents: ["use"] },            // Edit: the maker and the owner only
  input: obj({ text: opt(InstructionsText), language: opt(Language) }),
});

export const SkillsKind = defineThing("prompt.skills", {
  version: 1,
  makers: "people",
  state: { skills: arr(Skill), folder: str() },                      // the list, kept from the folder by the server
  methods: {
    readSkill: method(obj({ name: str() }), SkillText),              // a skill's SKILL.md and the paths of its files
    setFolder: method(obj({ folder: str() })),
  },
  ticks: {
    read: { label: messages.message("skillsTickRead"), for: "people", gives: ["skills", "folder"] },
    use: { label: messages.message("skillsTickUse"), for: "agents", gives: ["skills", "folder", "readSkill"] },
    edit: { label: messages.message("skillsTickEdit"), for: "people", gives: ["read", "setFolder"] },   // Edit includes Read
  },
  defaultTicks: { everyone: ["read"], agents: ["use"] },
  input: obj({ folder: opt(str()) }),
});
```

- **Each audience its tick, the same members:** a member may sit in several ticks. Read gives people the text, Use
  gives agents the same, Edit gives Read with `set` (an editing tick includes the reading one, chapter 3). Leo,
  present in Family, reads Family's instructions through Everyone here's Read; without Edit he can't change them.
- **What the harness part checks:** the tick itself, `granted.has("use")` (`granted` holds the ticks granted and the
  members they give); a person's Read never reaches an agent (`for: "people"`). Skills' Use also gives the method
  `readSkill`; a person with Read sees the list, not a skill's text. The method isn't called `read`: that name is the
  people tick's, and one name is never both a tick and a member (the kind's contract refuses it).

## Prompt sections

**Problem.** The text must reach the prompt, follow an edit at once, and drop out when someone withholds Use. If the
part copied the text when it was called, an edit would wait until something else made the harness call the part
again.

**Example.** Anna adds "Keep plans under 80 € a week" while Weekly shop's agent works. The very next request the
agent makes already has the new sentence, though nothing about the held things or grants changed.

**Rule.** A part returns `prompt`: one `PromptSection` or an array, Durable's `{ key, render }`. `render` runs at
every request and reads the reference's state there (`ref.text.value`); answering `undefined` leaves the section out.
The `key` keeps a section's place while its text changes, so one section per thing is keyed by the thing.

*Where a prompt comes from: the server serves the instructions things; the worker's prompt part reads each held one at
every request, nearest last.*

```mermaid
flowchart TB
  subgraph WORKER["Worker · Deploy fix"]
    P["instructions part<br/><small>one section per held thing</small>"]:::focus
    D[("Durable<br/><small>renders sections per request</small>")]:::store
  end
  subgraph SERVER["Server"]
    B["Base instructions<br/><small>linked in Coding</small>"]:::plugin
    R["Project rules<br/><small>linked in p3</small>"]:::plugin
  end
  D -- "render()" --> P
  P -- "ref.text.value (1st)" --> B
  P == "ref.text.value (last: nearest)" ==> R
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Skills, and following a folder

**Problem.** Skills are how-tos people write as folders with a `SKILL.md`. Putting every skill's text into every
prompt would cost thousands of tokens for skills the agent rarely needs; and the folder changes on disk while sessions
run.

**Example.** Coding's skills set points at a folder with `release/`, `review-pr/` and `sql-migrations/`. The agent in
Deploy fix sees one line per skill in its prompt ("release: how we cut a release"). Asked to cut a release, it calls
`skills_read({ name: "release" })` and gets the text. When someone adds `hotfix/`, the server updates the set's
`skills`, and the next prompt lists it.

**Rule.**
- **The list goes into a prompt section, the text behind a tool.** `skills_read` reads through the reference of the
  set that owns the name, and checks `readSkill` again at the call.
- **The nearer set wins a name:** sets are held nearest last, so a project's own `release` skill hides Coding's.
- **`again(refresh)`** is for what changes outside grants and must change the tools, not only a section's text. Here:
  a set's list may be empty (no folder yet, or an empty one), and then the part offers no namespace and no
  `skills_read`. When a list turns non-empty, nothing about grants changed, so the harness wouldn't call the part
  again by itself; `again` follows the lists and calls `refresh`, and the part is called again. It answers a function
  that stops following. Parts build it with `againWhen(watchables, decides)`: it calls `refresh` when one of the
  `decides` results changes.

*An empty set gets its first skill: the server updates the list; the part's `again` sees it and asks to be called
again; now it offers `skills_read`.*

```mermaid
sequenceDiagram
  participant S as Server: prompt plugin
  participant W as Worker (Deploy fix): skills part
  participant D as Worker: Durable
  Note over S: the set's folder gets its first skill, release/
  S-->>W: skills changes: [] → [release]
  rect rgb(255,244,229)
  W->>W: again: refresh()
  W->>D: part called again: namespace, prompt, skills_read
  end
  D->>W: next request: render() lists release
```

## `stacking`: all, or only the nearest

**Problem.** When several things of a kind reach a workspace, should all of them apply, or only one? Instructions
should add up: base rules and project rules both hold. Session defaults shouldn't mix: p3 sets its folder and model,
and a session in p3 must start with p3's defaults, not p3's folder with Coding's model.

**Example.** Deploy fix gets Coding's base instructions and p3's rules (`"all"`). A new session in p3 starts from p3's
Defaults as a whole and ignores Coding's (`"nearest"`, chapter 12).

**Rule.** `stacking` is part of a kind's declaration:
- **`"all"`** (the default): every thing of the kind that reaches the workspace applies. The harness part gets them
  all, nearest last; the kind decides how they combine (instructions: one section each, in order; skills: the nearer
  set wins a name). Instructions and skills stack `"all"`.
- **`"nearest"`:** only the nearest thing at or above the workspace applies, whole. A workspace may hold one of the kind
  (a second make or link there is refused), and the harness holds only the nearest the agent is let in on. Session
  defaults, coding tools and subagents stack `"nearest"`.

```ts
// excerpt: sessions/contract.ts
// chapter 12: one whole thing applies, the nearest
export const SessionDefaultsKind = defineThing("sessions.defaults", {
  version: 1,
  makers: "people",
  stacking: "nearest",
  // ...
});
```

## The code: the prompt plugin's worker part

```ts
// prompt/worker.ts: instructions give one prompt section per thing the agents may use, nearest last; skills give a
// section listing every skill of the sets they may read (the nearer set's for a name) and the tool skills_read.

import { defineFacet, forbidden, invalid, obj, str } from "@earendil-works/p4/v1";
import { againWhen, defineTool, type HeldThing, type PromptSection, thingHarness } from "@earendil-works/p4/v1/worker";
import { InstructionsKind, type Language, SkillsKind, SkillText } from "./contract.ts";

export default defineFacet((_host, self) => {
  thingHarness(self, InstructionsKind, (things) => ({
    prompt: things.filter(({ granted }) => granted.has("use")).map(instructionsSection),      // Use: the prompt section
  }));

  thingHarness(self, SkillsKind, (things) => {
    const usable = things.filter(({ granted }) => granted.has("use"));         // Use gives `readSkill`
    const listed = usable.filter(({ ref }) => ref.skills.value.length > 0);
    // A list turning empty or non-empty changes the tools; that isn't a grant, so follow it.
    const again = againWhen(usable.map(({ ref }) => ref.skills), (skills) => skills.length > 0);
    if (listed.length === 0) return { again };
    return {
      namespace: { name: "skills", description: "Skills: how-tos people wrote. Read one when a task matches it." },
      prompt: skillsSection(listed),
      tools: [skillsRead(listed)],
      again,
    };
  });
});

/** What the agent reads before an instructions text, per language: code, since a message renders per reader. */
const BASE: Readonly<Record<Language, string>> = {
  en: "The people of this place gave you these instructions. Follow them:",
  de: "Die Menschen hier haben dir diese Anweisungen gegeben. Halte dich daran:",
  fr: "Les personnes d'ici t'ont donné ces instructions. Suis-les :",
};

/** One instructions thing's section, keyed by the thing so its place stays while its text changes; empty: none. */
function instructionsSection({ thing, ref }: HeldThing<typeof InstructionsKind>): PromptSection {
  return {
    key: `instructions-${thing}`,
    render: () => (ref.text.value === "" ? undefined : `${BASE[ref.language.value]}\n\n${ref.text.value}`),
  };
}

type HeldSet = HeldThing<typeof SkillsKind>;

/** The set that owns skill `name`: the nearest set that has it (sets come nearest last). */
function ownerOf(sets: readonly HeldSet[], name: string): HeldSet | undefined {
  return sets.toReversed().find(({ ref }) => ref.skills.value.some((skill) => skill.name === name));
}

/** The skills section: one line per skill name, with the owning set's description. */
function skillsSection(sets: readonly HeldSet[]): PromptSection {
  return {
    key: "skills",
    render: () => {
      const named = new Map<string, string>();
      for (const { ref } of sets.toReversed())
        for (const skill of ref.skills.value) if (!named.has(skill.name)) named.set(skill.name, skill.description);
      const lines = [...named].map(([name, description]) => `- ${name}: ${description.trim()}`);
      return lines.length === 0 ? undefined : `Skills you can read with skills_read when a task matches one:\n${lines.join("\n")}`;
    },
  };
}

/** skills_read: one skill's text and the paths of its other files, from the set that owns its name. */
function skillsRead(sets: readonly HeldSet[]) {
  return defineTool({
    name: "skills_read",
    description: "Reads the skill `name` (one listed in the skills section): its `text`, and the paths of its other `files`.",
    parameters: obj({ name: str() }),
    structuredOutputSchema: SkillText,
    replay: "safe",
    execute: async ({ name }, _api, context) => {
      const owner = ownerOf(sets, name);
      if (owner === undefined) throw invalid("args", `skills: no skill ${JSON.stringify(name)} (see the skills list)`);
      const readSkill = owner.ref.readSkill;                         // absent once Use was withheld
      if (readSkill === undefined) throw forbidden(`skills: you may not read the skill ${JSON.stringify(name)} any more`);
      const skill = await readSkill({ name }, context);
      return { output: [{ type: "text", text: JSON.stringify(skill) }], structuredOutput: skill };
    },
  });
}
```

- **Two `thingHarness` calls in one facet:** each is one kind's part; the helper collects them into the facet's one
  contribution.
- **`render` reads `ref.text.value` each time,** so an edit reaches the next request without the part being called
  again. The part itself is called again only when the held list or a grant changes, or when `again` asks.
- **Instructions have no tools and no namespace:** a part may return only `prompt`. With no thing used it returns an
  empty array: no section.
- **`againWhen(watchables, decides)`** watches each set's `skills`, calls `decides` on each value and calls `refresh`
  when one of those results changes (compared with `===`): a list turning empty or non-empty calls the part again, an
  edited skill description doesn't. It answers the stop, as `again` must.
- **`skills_read` checks twice,** like chapter 2's tools: `granted` decided that the tool is offered, the reference
  decides at the call. A skill's text is a method (`readSkill`), not state, so it is read only when asked.
- **A skills tool for scripts too:** `structuredOutputSchema` gives a code-mode script the skill as a value.

### The Settings part: Edit on the page

People change the text through the same reference, with Edit:

```tsx
// prompt/instructions-settings.tsx
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { InstructionsKind, type Language } from "./contract.ts";
import { messages } from "./messages.ts";

/** The languages an instructions text may be written in (the worker's `BASE` has a line for each). */
const LANGUAGES: readonly Language[] = ["en", "de", "fr"];

/** Instructions' Settings part: the text and its language, editable with Edit. */
export function InstructionsSettings({ ref }: ThingViewProps<typeof InstructionsKind>) {
  const text = useWatch(ref.text);
  const language = useWatch(ref.language);
  const edit = withTicks(ref, "edit");                               // absent without Edit
  const [draft, setDraft] = useState<{ text?: string; language?: Language }>({});
  const action = useAction();
  const { t } = useMessages(messages);
  if (text === undefined || language === undefined) return null;
  // An untouched field shows (and sends) the live member, so another editor's save shows here at once.
  const next = { text: draft.text ?? text, language: draft.language ?? language };
  const save = () => {
    const sent = draft;
    action.run(async (ctx) => {
      await edit?.set(next, ctx);
      // Clear what was sent; an edit typed while the save ran stays.
      setDraft((now) => ({
        ...(now.text !== sent.text ? { text: now.text } : {}),
        ...(now.language !== sent.language ? { language: now.language } : {}),
      }));
    });
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (edit) save(); }}>
      <textarea value={next.text} readOnly={edit === undefined} onChange={(e) => setDraft((now) => ({ ...now, text: e.target.value }))} />
      <select value={next.language} disabled={edit === undefined}
        onChange={(e) => setDraft((now) => ({ ...now, language: LANGUAGES.find((each) => each === e.target.value) ?? next.language }))}>
        {LANGUAGES.map((each) => <option key={each} value={each}>{t(each)}</option>)}
      </select>
      {edit && <button type="submit">{t("save")}</button>}
      {action.error && <p role="alert">{action.error}</p>}
    </form>
  );
}
```

Registered with `thingPage(self, InstructionsKind, { ..., Settings: InstructionsSettings })` and the messages `save`,
`en`, `de` and `fr`.

## What happens when ...

**Anna edits Family's instructions while Weekly shop's agent works.** `set` commits on the server; the session's
reference to the instructions follows. Nothing in the held list or the grants changed, so the part isn't called. At the
agent's next request Durable renders the section `instructions-<id>`, which reads `ref.text.value`: the new text.

**Anna withholds Use from the agents for Family's instructions in Kids' corner.** Below the link the click writes ✕ on
the Agents row (chapter 7). A session in Kids' corner now holds the instructions without Use (or not at all, if that
was the agents' only tick), the harness calls the part again, and the returned `prompt` has no section for them. Weekly
shop is unaffected: the ✕ holds in Kids' corner and below.

**The first skill folder appears in an empty set.** The part had returned only `again`. The server's folder watch
updates `skills`; `againWhen` sees `skills.length > 0` turn true and calls `refresh`; the harness calls the part again,
which now returns the namespace, the section and `skills_read`. The code-mode prompt lists the `skills` namespace from
then on.

**p3 gets its own `release` skill.** p3's set is nearer than Coding's, so it is held after it. The section shows p3's
description for `release`, and `skills_read({ name: "release" })` reads p3's text.

## Recap

| API | What it does |
|---|---|
| tick as contribution | a tick that gives the party something (prompt text, a tool) instead of guarding something ([reference](16-reference.md)) |
| `InstructionsKind`, `SkillsKind` | the built-in kinds: Read and Edit for people (permissions), Use for agents (contribution) |
| `prompt: PromptSection \| PromptSection[]` | `{ key, render }`, rendered at every request; `undefined` leaves the section out |
| `skills_read` | reads one skill's text through the set that owns its name |
| `again(refresh)`, `againWhen(watchables, decides)` | follows live state that isn't a grant; `refresh` calls the part again; `againWhen` builds it |
| `stacking: "all" \| "nearest"` | every thing of the kind applies, nearest last; or only the nearest, whole, one per workspace |

Next: [9 · Interfaces: This device and an SSH host](09-interfaces-machines.md).
