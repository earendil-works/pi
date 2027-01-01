# Recipes: doing things with Pi Roam

Each recipe is a task: how, the code, the rules that bite, a test, and where to read more. Read them by heading;
[`plugins.md`](plugins.md), [`things.md`](things.md) and the other area docs keep the rules, and
[`target-api.md`](target-api.md) is the design. The code is thirteen small plugins in [`recipes/`](recipes/): `rc-counter`
(the smallest whole plugin: a kind with a view), `rc-pad` (a text people and agents edit at once), `rc-tally` (a kind:
a number people and agents count up), `rc-team`
(workspace kinds, apps and the page), `rc-gauge` (an interface), `rc-desk` (a place kind whose folder people with
Read on a machine reach), `rc-runs` (a plugin's parts of the chat), `rc-ops` (server code and people driving a real
server), `rc-dice` (tools for the agents, a switch per tool), `rc-approvals` (a gate a person answers: bash rules
and approvals), `rc-scratch` (a folder per session, removed when the session is archived or removed), `rc-voice`
(a contract other plugins use, over three versions) and `rc-clock` (a page of its own a phone installs as an app). Every block below is an excerpt from those checked files,
with the imports it uses; `cd apps/roam && npm run check` type-checks them and `npm run test:recipes` runs their tests
(what tests `rc-pad`'s text is the base's, named in its section).
They aren't installed: copy one into a plugin root (its own repository: one plugin, no `package.json` needed
without dependencies), or into `apps/roam/plugins/<name>/` (fixing its relative test imports), and rename. Every name they
declare is their plugin name's (`acme.counter`, `acme.tally`, `acme.team`, `acme.gauge`, `acme.desk`, `acme.runs`,
`acme.ops`, `acme.dice`, `acme.approvals`, `acme.scratch`, `acme.voice`, `acme.clock`), made by
their maker in `plugin.ts` (`counterPlugin`, `tallyPlugin`, `teamPlugin`, `gaugePlugin`, `deskPlugin`, `runsPlugin`, `dicePlugin`, `approvalsPlugin`, `scratchPlugin`, `voicePlugin`, `clockPlugin`; [target-api.md](target-api.md)
§2 "Names"): when you copy one, rename it in `plugin(...)` and in `plugin.json`'s `name` alike (`pi-roam plugin check`
refuses a maker naming another plugin than its manifest). Or start from `pi-roam plugin new`, which writes
`rc-counter` renamed for your plugin into a repository of its own ([writing-plugins.md](writing-plugins.md)).

---

## Kinds

### I want the smallest plugin: a counter

A kind whose thing holds a number, a view showing it with a "+1", Read for whoever sees it and Write to add one:
nothing else (no Settings part, agent tool, route, event or later version). Seven files and one test:

```text
rc-counter/
  plugin.json      the manifest: its name `acme.counter`, version, title, description, icon (plugins.md §1)
  README.md        what it is, for whoever installs it (the plugin's view reads it)
  plugin.ts        the maker of its names (`plugin("acme.counter")`): its own module, so contract.ts and messages.ts
                   both import it without a cycle
  messages.ts      the texts people read: the ticks' labels, the kind's and view's titles, the button
  contract.ts      the kind: its state, its method, its two ticks, its view's id
  server.ts        the count (a value per counter, `counterPlugin.thingValue`) and `thingServer`
  web.tsx          `thingPage` with the one view; the catalog
  test/server.test.ts
```

```ts
// rc-counter/contract.ts
// The counter kind (`acme.counter.counter`): a number. Read sees it; Write adds one and includes Read. An Editor of a
// place may make one there. Data only: every facet imports it.
import { editor, int, method, participant, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { counterPlugin } from "./plugin.ts";

/** A counter's one view (`acme.counter.counter`). */
export const CounterView = counterPlugin.view("counter");

/** A counter: its count and a method adding one. */
export const CounterKind = counterPlugin.thing("counter", {
  version: 1,
  make: { atLeast: editor },
  state: { count: int() },
  methods: {
    /** Adds one to the count. */
    increment: method(),
  },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["count"], atLeast: viewer },
    write: { label: messages.message("tickWrite"), gives: ["read", "increment"], atLeast: participant },
  },
});
```

```ts
// rc-counter/messages.ts
// The counter plugin's texts people read: its ticks' labels, its kind's and view's titles, its button.

import { counterPlugin } from "./plugin.ts";

export const messages = counterPlugin.messages({
  en: {
    kindTitle: "Counter",
    view: "Count",
    tickRead: "Read",
    tickWrite: "Count",
    increment: "+1",
  },
});
```

```ts
// rc-counter/server.ts
// The counter kind on the server: its count, a value per counter that the base stores, versions and retires with the
// counter, and what a counter is for one caller (the things layer admits; nothing here checks a caller).
import { defineFacet, int } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CounterKind } from "./contract.ts";
import { counterPlugin } from "./plugin.ts";

/** A counter's count: 0 until first incremented. */
const Count = counterPlugin.thingValue(CounterKind, "count", { version: 1, schema: int(), empty: 0 });

export default defineFacet((host) => {
  thingServer(host, CounterKind, {
    values: [Count],
    implement: ({ thing, self }) => {
      const count = Count.at(self, thing);
      return {
        count: () => count.value,
        increment: (ctx) => count.update((n) => n + 1, ctx),
      };
    },
  });
});
```

```tsx
// rc-counter/web.tsx
// The counter on the page: the kind's title and icon, its one view (the count, and +1 for those who may count), its
// texts.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, ErrorLine, type ThingViewProps, thingPage, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CounterKind, CounterView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  thingPage(self, CounterKind, {
    title: messages.message("kindTitle"),
    icon: AddIcon,
    views: [
      { id: CounterView, title: messages.message("view"), area: "main", component: CounterScreen, read: ["count"] },
    ],
  });
  self.contribute(Translations, messages.translations);
});

/** A counter: its count for a reader, +1 for a counter. */
function CounterScreen({ held }: ThingViewProps<typeof CounterKind, ["count"]>) {
  const { count } = held.data; // there: the view renders once its hold is ready
  const write = held.can.write; // undefined without Write
  const action = useAction(held);
  const { t } = useMessages(messages);
  return (
    <Stack gap="small">
      <Text data-counter-count={count}>{count}</Text>
      {write !== undefined && (
        <Button
          data-counter-increment
          pending={action.pending}
          onClick={() => action.run((ctx) => write.increment(ctx))}
        >
          {t("increment")}
        </Button>
      )}
      <ErrorLine text={action.error} />
    </Stack>
  );
}
```

- The count is a thing value: one stored value per counter, which the base keeps (its owner, a keyed document per
  counter), so the plugin writes no store, table, query or write method. The kind's object is one per thing and
  caller and keeps no data; `Count.at(self, thing)` in its factory reads the counter's count live and `update` runs
  `+1` in one transaction of the value's owner, so two clicks at once count two ([target-api.md](target-api.md) §4, "A
  value per thing"). A kind that lists or sums across its things keeps a store instead ([`plugins.md`](plugins.md) §3).
- No `deleted`: `values: [Count]` retires a counter's count when the counter goes.
- Tick labels and titles are messages, so the plugin has a catalog even with one language; `web.tsx` contributes it.
- `read: ["count"]` is what the view reads: its hold follows it from the first answer, and the view renders only once
  the hold is ready, with the count in `held.data`. `thingPage` draws loading, "Not available" and a failure itself.
- `held.can.write` is what Write lets the reader do (`undefined` without it): a new object when the grant changes, so
  the +1 goes the moment Write is taken away. `useAction(held)` runs the call and keeps its pending state and refusal;
  `run` takes one call at a time (a double press answers `busy`), so the button disables on `pending` for looks only.
- The view needs no layout of its own for a phone: Elanor's `Stack` fits both.

```ts
// rc-counter/test/server.test.ts
// The counter kind on the server: Write increments and the count follows; a Viewer reads it and can't increment.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { CounterKind } from "../contract.ts";
import { counterPlugin } from "../plugin.ts";
import counterServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof CounterKind>;
beforeEach(async () => {
  k = await kindServer({ name: counterPlugin.name, root: ROOT, server: counterServer }, CounterKind, context);
});
afterEach(() => k.close());

it("increments for a Participant (Write)", async () => {
  const ann = await k.person("Ann");
  const counter = await k.thingIn(k.pi);
  await k.role(k.pi, counter, { kind: "person", person: ann.person }, "participant");
  await k.holding(ann, k.pi, counter, async (ref, ctx) => {
    await ref.increment!(ctx);
    await ref.increment!(ctx);
    await until(ref.count!, (count) => count === 2, within("the count", ctx));
  });
});

it("lets a Viewer read the count, not increment it", async () => {
  const ann = await k.person("Ann");
  const counter = await k.thingIn(k.pi);
  await k.role(k.pi, counter, { kind: "person", person: ann.person }, "viewer");
  await k.holding(ann, k.pi, counter, async (ref, ctx) => {
    assert.equal(ref.increment, undefined);
    await until(ref.count!, (count) => count === 0, within("the count", ctx));
  });
});
```

Next: [a kind with a state and a method](#i-want-a-kind-with-a-state-and-a-method) (`rc-tally`: input, events, a
setting, an agent tool, a later version).

### I want a text several people and agents edit at once

A kind whose thing is a text (a pad, a document's Markdown) that everyone with Write types into at the same time, each
seeing the others' text and cursors live; readers watch it, their cursor shown too. Three lines on each side: the
members in the contract, the server side in `thingServer`, one hook and one component on the page.

```ts
// rc-pad/contract.ts
// The pad kind (`acme.pad.pad`): a text several people and agents edit at once. Read follows it (and shows the
// reader's cursor); Write edits it, replaces exact text in it (what an agent's tool calls) and includes Read. Data only:
// every facet imports it.
import { arr, editor, int, method, obj, participant, TextReplacement, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { padPlugin } from "./plugin.ts";

/** A pad's one view (`acme.pad.pad`). */
export const PadView = padPlugin.view("pad");

/** The pad's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const PadText = padPlugin.text("text");

/** A pad: its shared text. */
export const PadKind = padPlugin.thing("pad", {
  version: 1,
  make: { atLeast: editor },
  state: { ...PadText.state },
  methods: {
    ...PadText.methods,
    /** Replaces exact text in the text now, merged with whoever types (an agent's edit); answers the row's counter. */
    replace: method(obj({ edits: arr(TextReplacement, { min: 1 }) }), int({ min: 0 })),
  },
  events: { ...PadText.events },
  ticks: {
    read: { label: messages.message("tickRead"), gives: [...PadText.reads], atLeast: viewer },
    write: {
      label: messages.message("tickWrite"),
      gives: ["read", "replace", ...PadText.writes],
      atLeast: participant,
    },
  },
});
```

```ts
// rc-pad/server.ts
// The pad kind on the server: its text, kept by the base (one per pad, stored, retired with the pad), and what a pad
// is for one caller (the things layer admits; nothing here checks a caller).
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { PadKind, PadText } from "./contract.ts";
import { padPlugin } from "./plugin.ts";

/** Every pad's text, in the base's store (`documentSource`, the default source). */
const Text = padPlugin.textServer(PadKind, PadText);

export default defineFacet((host) => {
  thingServer(host, PadKind, {
    texts: [Text],
    implement: ({ thing, caller, self }) => {
      const text = Text.at(self, thing, caller);
      // An agent's replacement shows on every page as its cursor, named by its session, for a moment.
      return { ...text.members, replace: async ({ edits }, ctx) => (await text.replace(edits, ctx)).counter };
    },
  });
});
```

```tsx
// rc-pad/web.tsx (the view)
/** A pad: its text, open while shown. */
function PadScreen({ held }: ThingViewProps<typeof PadKind, []>) {
  const text = useCollabText(PadText, held.can.read, held.can.write);
  const errorText = useErrorText();
  const { t } = useMessages(messages);
  switch (text.kind) {
    case "none":
    case "loading":
      return null;
    case "failed":
      return <ErrorLine text={errorText(text.error)} />;
    case "open":
      return <TextEditor label={t("text")} language="markdown" text={text} />;
  }
}
```

- **An agent's edit** goes through the same text: in `implement`, `Text.at(self, thing, caller).replace([{ old, new }],
  ctx)` (the pad's `replace`) replaces on the text as it is now, merged with whoever types; never a whole-text write
  from an older read. Every page shows it as the agent's cursor, named by its session, for a few seconds.
- **Its own words in a method** take the server's writers the same way: `read(ctx)` for the text now (a "Save version"
  writing it into a table of your own), `setText(text, ctx)` for a whole new text as its difference.
- **A text on a kind that exists already** goes into its next version by `evolve`: `e.addMembers(PadText)` adds the
  text's members, typed, and the ticks' `gives` spread `reads` and `writes` (target-api §4, "A text on an existing
  kind").
- **A text kept elsewhere** (a file): `textServer`'s `source`, which loads, persists and brings in outside changes
  (target-api §4, "A text per thing").

Test: the editor in a component test (`test/text-editor.component.test.tsx`), two
browsers typing at once (`test/text-editor.test.ts`), the server side through real holds
(`test/things/thing-text.test.ts`). Read more: target-api §4, "A text per thing".

### I want a kind with a state and a method

A kind is data in `contract.ts`: its state, its methods, and the ticks that hand them out. Its server facet serves it
with `thingServer` and keeps the data in the plugin's own store (`TallyStore`, a local object, `tallyPlugin.local`),
keyed by the thing's id; the thing itself (its name, where it lives, who may) is the things layer's. The tally below
is the whole kind; the next recipes take its ticks, its input and its event one at a time.

```ts
// rc-tally/contract.ts
import { int, method, obj, opt } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";

/** What the event `counted` carries: the count after the add. */
export const Counted = obj({ count: int() });

/** A tally: its count, its goal (0: none), a method per change, and an event per count. */
export const TallyKind = tallyPlugin.thing("tally", {
  version: 1,
  make: { atLeast: editor },
  state: { count: int(), goal: int() },
  methods: {
    /** Adds `by` to the count; answers the new count. */
    add: method(obj({ by: int({ min: 1, max: 1_000 }) }), int()),
    /** Sets the goal (0: none). */
    setGoal: method(obj({ goal: int({ min: 0, max: 1_000_000 }) })),
  },
  events: { counted: Counted },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["count", "goal", "counted"], atLeast: viewer },
    write: { label: messages.message("tickWrite"), gives: ["read", "add"], atLeast: participant },
    many: { label: messages.message("tickMany"), atLeast: editor, here: true },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setGoal"], atLeast: editor },
  },
  input: obj({ start: opt(int({ min: 0, max: 1_000_000 })) }),
});
```

```ts
// rc-tally/store.ts
import { eq, type FacetHost, int, type PiRoamPrincipal, query } from "@earendil-works/pi-roam/v1";
import { TallyId } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";

/** One row per tally. */
const Rows = tallyPlugin.table("rows", {
  version: 1,
  columns: { tally: TallyId, count: int(), goal: int() },
  key: ["tally"],
});

/** Serves `TallyStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(TallyStore, (_params, self) => {
    const rows = self.table(Rows);
    return {
      rows: self.queries(
        rows,
        { map: ({ count, goal }) => ({ count, goal }), reads: ["count", "goal"] },
        // The key: typed by its column, so only a TallyId passes (keys and conditions are checked by brand).
        { one: ({ tally }: { tally: TallyId }) => query(Rows).where((row) => eq(row.tally, tally)) },
      ),
      add: ({ tally, by }, ctx) =>
        self.tx(async (tx) => {
          const row = await tx.get(rows, { tally });
          const count = (row?.count ?? 0) + by;
          if (row === undefined) tx.put(rows, { tally, count, goal: 0 });
          else tx.update(rows, { tally }, { count });
          return count;
        }, ctx),
```

```ts
// rc-tally/server.ts
// The tally kind on the server: its store, its shared counting, its mark, and what a tally is for one caller.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SeenAt, TallyKind } from "./contract.ts";
import { serveCounting, TallyCounting } from "./counting.ts";
import { serveStore, TallyStore } from "./store.ts";

export default defineFacet((host) => {
  serveStore(host);
  serveCounting(host);
  serveMarks(host, [SeenAt]);
  thingServer(host, TallyKind, {
    implement: ({ thing, self }) => {
      const store = self.get(TallyStore, {});
      const counting = self.get(TallyCounting, { tally: thing });
      // Builders: each runs only for a caller granted the member (Read gives all three). Both read the tally's one
      // row: one read, declared by whichever builder runs first.
      const read = () => self.liveQuery(store.rows.one, { tally: thing }, { first: 1 });
      let row: ReturnType<typeof read> | undefined;
      const theRow = () => {
        row ??= read();
        return row;
      };
      return {
        count: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.count ?? 0),
        goal: () => self.derive([theRow()], ([{ rows }]) => rows[0]?.goal ?? 0),
        counted: () => counting.counted,
        add: ({ by }, ctx) => counting.add({ by }, ctx),
        setGoal: ({ goal }, ctx) => store.setGoal({ tally: thing, goal }, ctx),
      };
    },
    /** A new tally's start, before the commit that makes it; a throw makes nothing. */
    making: async ({ thing, input }, ctx) => {
      if (input.start === undefined || input.start === 0) return;
      await (await ctx.get(TallyStore, {})).add({ tally: thing, by: input.start }, ctx);
    },
    /** Its row goes with it. The things layer may run this again: `clear` is safe to repeat. */
    deleted: async (thing, ctx) => {
      await (await ctx.get(TallyStore, {})).clear({ tally: thing }, ctx);
    },
  });
});
```

- Names, builders, where `self.get` goes: [`plugins.md`](plugins.md) §2-3.
- To hold one in server code or a test, name the kind's contract: `ctx.get(TallyKind.contract, { workspace, thing })`. On a
  page: `useThing(TallyKind, …)`. A method declared without a result (`setGoal`) answers `null`.
- `deleted` may run again: make it safe to repeat. A call still under way can write after it and bring a row back (here
  `add`'s `put`); the things layer runs `deleted` again once such calls ended (target §22). A background write (outside
  a call) updates only what still exists: [`things.md`](things.md) "Footguns".

Test it: [a kind's server side](#i-want-to-test-my-kinds-server-side). See: target
[§3](target-api.md#3-things-definething),
[§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store).

### I want to say who may do what: ticks and their rungs

A tick is one thing a thing grants; it gives members and other ticks (the rules: [`plugins.md`](plugins.md)). Each
tick names the lowest rung that has it (`atLeast`: Viewer, Participant, Editor, Admin; one rung, or one for people and
one for agents), and a party's rung where it reads the thing (its role, target §11) gives it every tick at or below
that rung. Count gives Read here; a drop box (Count without Read) would be a tick of its own (`drop: { label, gives:
["add"] }`).

```ts
// rc-tally/contract.ts
import { messages } from "./messages.ts";

  ticks: {
    read: { label: messages.message("tickRead"), gives: ["count", "goal", "counted"], atLeast: viewer },
    write: { label: messages.message("tickWrite"), gives: ["read", "add"], atLeast: participant },
    many: { label: messages.message("tickMany"), atLeast: editor, here: true },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setGoal"], atLeast: editor },
  },
```

- `for`: `"people"`, `"agents"` or `"all"` (the default); a tick gives only ticks whose `for` covers its own.
- A tick may give ticks at its rung or below only (a rung's ticks are closed); a tick without `atLeast` is Admin's.
- Who holds which rung is roles: a row per party at a place or on one thing (Share sets them; server code
  `Things.setRole`). A Viewer of the tally reads it; a Participant counts; an Editor counts many at once (Many, read at
  the place: the next recipe) and sets the goal.

Test: `rc-tally/test/server.test.ts`, "who gets what".

See: target [§3](target-api.md#3-things-definething), [§11](target-api.md#11-roles-who-may).

### I want a tick read at the place my thing is opened through

A thing from above (living at Pi, opened in a project or a session) gives at most Participant through the place below
(target §11): an Editor of a project without a role at Pi is Participant on it there, as is someone invited to one
session. A tick that should follow the role at the place itself is declared `here: true`: through a place below the
thing's own, the caller gets the ticks of their capped role on the thing and the `here` ticks of their role at that
place, uncapped; at the thing's own place nothing changes; a None on the thing or no presence at the place gives
nothing. A tally living at Pi: a project's Editors count many at once through the project, someone invited to one of
its sessions as a Participant counts one at a time.

```ts
// rc-tally/contract.ts
import { messages } from "./messages.ts";

    // Adding more than one at a time: an Editor's where the tally is counted from (`here`: a project's Editors through
    // the project, though a tally from above gives them only Participant there). A flag `add` reads: no member.
    many: { label: messages.message("tickMany"), atLeast: editor, here: true },
```

- A here tick gives no member of its kind, only other ticks, nor a member through the ticks it gives; it names no
  plugin role, and no tick naming one gives it (each refused at declaration): a member would let a place's Editor
  change or read the thing for everyone where it lives, and a plugin role is never read at a place below. So it is a
  flag: the code that acts on it reads it at the place the caller holds the thing through, and enforces what it means.
- The kind's own code reads it from `granted`, the caller's ticks at the place they hold the thing through:

```ts
// rc-tally/server.ts
import { forbidden } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

      add: async ({ by }, ctx) => {
        // Many is the caller's at the place they hold the tally through: `granted` is that place's.
        if (by > 1 && !granted.has("many")) {
          throw forbidden("tally: counting more than one needs Many here", {
            message: messages.message("oneAtATime"),
          });
        }
        return counting.add({ by }, ctx);
      },
```

- Another plugin's code reads it from the caller's answer at the place its object is held for, never from a role:
  `givesTo(self, workspace, caller)` (an admission, live) or `Things.answerOf` (a call). The machine interface's Use is
  one (`use: { …, atLeast: editor, here: true }`), read through `MachineRules`
  (`/v1/server/environments`): "I want my plugin to work on a machine for a person".
- `here` is the things layer's live data, like `atLeast`: no part of an interface's identity, so changing it (or a
  rung) is no new interface or kind version; the kind's next registration records it.

Test: `rc-tally/test/server.test.ts`, "counting many at once, read at the place a tally is counted from"; the layer's:
`test/things/here-ticks.test.ts` (Admin at Pi, a project's Editor, a session's Participant and Editor, a None on the
thing, no presence, a Private place).

See: target [§3](target-api.md#3-things-definething), [§11](target-api.md#11-roles-who-may).

### I want to say who may make one, and what a make hands over

`make: { atLeast, for? }` says who may make things of the kind: the rung the maker needs where it is made (one, or one
for people and one for agents) and who may (`for`: people, agents or all); without `make` only its plugin's server
code makes one. `input` is the schema of what a make hands over, checked on the server; `making` runs before the commit
that makes the thing and prepares its contents (a throw makes nothing), `deleted` after it goes.

```ts
// rc-tally/server.ts
import { TallyStore } from "./store.ts";

    /** A new tally's start, before the commit that makes it; a throw makes nothing. */
    making: async ({ thing, input }, ctx) => {
      if (input.start === undefined || input.start === 0) return;
      await (await ctx.get(TallyStore, {})).add({ tally: thing, by: input.start }, ctx);
    },
```

- Where one may make one is `Workspace.makes`: every kind whose `make` the caller's rung there reaches; an agent is
  offered only kinds that give agents a tick. A refused make names why (the rung it needs, people only, one here).
- A person maker is Admin of what they made (a row the make's commit writes); a session's agents get no such row.
- A kind whose input needs a form gives `thingPage` a make part (`make: { component }`); without one a required input
  can't be made on the page.

```ts
// rc-tally/test/server.test.ts
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, Workspace } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { TallyKind } from "../contract.ts";

  it("starts at the make's start, made by an Editor (its make)", async () => {
    const ann = await k.person("Ann");
    const tally = await k.host.root(
      async (ctx) => {
        const pi = await ctx.get(Workspace, { workspace: k.pi });
        await until(pi.state, () => pi.makeThing !== undefined, within("Make in Pi", ctx));
        const input = { start: 10 };
        return (await pi.makeThing!({ kind: TallyKind.name, name: "Pushups", input }, ctx)).thing;
      },
      context,
      { principal: ann },
    );
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      await until(ref.count!, (count) => count === 10, within("the start", ctx));
    });
  });
```

See: target [§3](target-api.md#3-things-definething), [§8 `makes` and
`make`](target-api.md#makes-and-make).

### I want a setting on a thing

There are no settings: a setting is state plus a method behind a tick. The tally's goal is `goal` and `setGoal`, given
by Edit (people only); the Settings part shows it and offers the field where Edit is granted.

```tsx
// rc-tally/tally-settings.tsx
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["goal"] as const;

/** The goal: a field for Edit (unless shown read-only), a line for a reader; the part draws nothing without Read. */
export function TallySettings({ held, readOnly }: ThingSettingsProps<typeof TallyKind, typeof SETTINGS_READ>) {
  const { goal } = held.data;
  const edit = readOnly ? undefined : held.can.edit;
  const action = useAction(held);
  const { t } = useMessages(messages);
  // What the person typed and the server hasn't taken yet; none: the field shows the goal as it is now.
  const [draft, setDraft] = useState<string>();
  const save = async () => {
    if (edit === undefined || draft === undefined) return;
    // Typed back to the goal: nothing to write, and the field follows the goal again; unless a write is out (a
    // revert of it is a write of its own).
    if (draft === String(goal) && !action.pending) return setDraft(undefined);
    const sent = draft;
    // A save while the last one is out goes too (`overlap`): each text typed counts.
    const result = await action.overlap((ctx) => edit.setGoal({ goal: Number(sent) }, ctx));
    // Taken: the field follows the goal again, unless the person typed on since.
    if (result.kind === "done") setDraft((now) => (now === sent ? undefined : now));
  };
  return (
    <Stack gap="xSmall">
      {edit === undefined ? (
        <Text>{goal === 0 ? t("noGoal") : t("goalOf", goal)}</Text>
      ) : (
        <Input
          data-tally-goal
          aria-label={t("goal")}
          value={draft ?? String(goal)}
          inputMode="numeric"
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={save}
        />
      )}
      <ErrorLine text={action.error} />
    </Stack>
  );
}
```

```tsx
// rc-tally/web.tsx
import { SETTINGS_READ, TallySettings } from "./tally-settings.tsx";

    settings: { component: TallySettings, read: SETTINGS_READ },
```

- The generic Settings view embeds the kind's Settings part below the thing's name; it never sees the store.
- The part gets the thing as the person reads it: `held.data` has what its `read` names, and `held.can.edit` is
  `undefined` without Edit, so no field is drawn. The part draws nothing while it loads or where the reader can't read
  the thing (the Settings face shows its own rows around it), the failure's words when its hold failed.
- A field that writes on blur keeps what was typed (`draft`) until the server took it: a refusal leaves it to correct,
  and a value someone else set meanwhile shows once nothing typed is unsent. An uncontrolled field with
  `defaultValue` would show the old value after another's change and write it back at the next blur (test:
  `rc-tally/test/tally-page.test.tsx`, "the goal's field").
- `readOnly` is set where the screen showing the part writes elsewhere (an app's level screen showing a thing from
  above): show the value, offer no write. A form keeping unsaved edits drops them when it turns read-only (key it by
  the mode).
- An agent changes the setting with a tool calling the same method, under the same tick.

Test: `rc-tally/test/server.test.ts`, "the goal, a setting".

See: target [§3, "No settings"](target-api.md#3-things-definething),
[§5](target-api.md#5-a-things-page-side-thingpage).

### I want one thing of my kind in Pi

`seed: { name, input }` makes the plugin's single thing of the kind in Pi when the kind registers (also for a plugin
installed later), fixed there: nobody removes or moves it. Server code finds its id with `OneThing { kind }`: `""`
until it is made.

```ts
// rc-team/contract.ts
import { editor, method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";

/** The message of the day: one in Pi, seeded when the kind registers, fixed there. */
export const MotdKind = teamPlugin.thing("motd", {
  version: 1,
  state: { text: str() },
  methods: { setText: method(obj({ text: str({ max: 500 }) })) },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["text"], atLeast: viewer },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setText"], atLeast: editor },
  },
  seed: { name: "Message of the day", input: {} },
});
```

- The name is data: people rename it; never compare it.
- A seeded thing has no `make`: only its plugin makes it; a thing people may make and remove is no seeded thing.

Test: `rc-team/test/server.test.ts`, "the message of the day".

See: target [§3](target-api.md#3-things-definething),
[§8](target-api.md#things-a-workspace-is-made-with) (its last paragraph).

### I want my kind to be restrictable by an admin

An entry of device policy (`/etc/pi/pi.json`'s `kinds`) naming a kind applies only when its server says it may; an
entry naming an interface its owner lets policy restrict (`thingInterface(host, Face, { restrict: true })`) also
binds the kinds implementing it that don't (seeded ones excepted). For `make` alone (no
more of these made, the existing ones blocked):

```ts
thingServer(host, ModelProviderKind, { policy: { restrict: {} }, implement: ... });
```

For a kind whose things connect somewhere, `allow` and `deny` judge what each thing runs. The kind gives a `prepared`
value (its input placed once, after the caller's permission), what that value runs, and how to settle a thing whose
row an older version or a crash left unjudged:

```ts
thingServer(host, ServerKind, {
  policy: { restrict: { runs: {
    prepared: ServerPrepared,                                   // checked when a keeper hands one in
    prepare: async ({ url }, { workspace, by }, ctx) => ({ url }),
    runsOf: ({ url }) => ({ kind: "url", url }),                 // pure
    recover: (thing, ctx) => store.recover(thing, ctx),         // mark, read the document, settle
  } } },
  making: async ({ prepared }) => ...,                          // gets the prepared value
  implement: ...,
});
```

- A change of what a thing runs after its make goes through one write: `Things.markRuns`, the document's write with
  `writeBlock` in its `tx.check`, then `Things.settleRuns` with what committed (target §4, "What a thing runs").
- A blocked thing gives no answer anywhere, server code included: nothing to check in its methods. A connection kept
  open holds `ThingBlocks { thing, kind }` and runs an attempt only while its `block` is `null`; a runs kind's, only
  while `runBlock(judged, captured)` admits what the attempt captured.
- Seeded kinds and workspace kinds can't be restricted; an entry naming one is reported, never applied.

Test: `test/things/policy-answers.test.ts` (a blocked thing, a registration change, what follows a judgement),
`test/things/runs-facts.test.ts` (the mark and the settle).

See: target [§4](target-api.md), "Device policy: a kind an admin may restrict".

### I want my seeded kind to take values from pi.json

A seeded kind's thing (one per Pi, `seed`) may take its fields' values from the config files, `pi.json`'s
`kinds["<kind>"].value`, and a layer may lock them (`"lock": true`). The kind says which fields, their stored form,
how to read and write them; the things layer pushes each field when the file's value changes (a person's later change
stands until then) and keeps a lock (target §4, "Device policy: a seeded kind's values and locks"):

```jsonc
// ~/.config/pi/server/default/pi.json
{ "kinds": { "pi.tools.coding": { "value": { "disabled": ["bash"] }, "lock": true } } }
```

```ts
// tools/server.ts (shortened)
thingServer(host, CodingToolsKind, {
  implement: ...,
  policy: {
    value: {
      fields: { disabled: Disabled },                            // the stored form
      // file: { … }                                             // the file's form where it differs (a thing by key)
      convert: async (_thing, { disabled }) => {                 // per field: converted, leftOut (why) or waiting
        if (disabled === undefined) return {};
        if (disabled.kind === "invalid") return { disabled: { kind: "leftOut", why: disabled.why } };
        return { disabled: { kind: "converted", value: inKindOrder(disabled.value as CodingTool[]) } };
      },
      read: async (thing, ctx) => ({ disabled: await storedDisabled(thing, ctx) }),
      apply: async (thing, { disabled }, ctx) => {               // through the kind's own store writes
        if (disabled === undefined) return {};
        await (await ctx.get(CodingToolsStore, {})).set({ codingTools: thing, disabled: [...disabled] }, ctx);
        return { disabled: { kind: "written" } };
      },
    },
    lock: { withholds: ["edit"] },                               // ticks taken out of every rung while in force
  },
});
```

- **Every store write of a value field checks the lock in its commit**, with the field's value before and after:
  `tx.check(() => checkLocks(policy, Kind.name, thing, [{ field, from, to }], ctx))`, `policy = policySnapshot(self)`
  declared in the store's factory, `ctx` the write's call context (a call cancelled by the commit is refused there). A
  document write moves to `self.tx` + `tx.draft` to read `from`.
- **`apply` never waits on an effect the same lock gates** (a pass, an upload): it writes the switch and answers.
- **Reasons of your own** (a `leftOut` or `failed` with your plugin's message): hand over your `messages` in
  `policy.value` (`messages,`), so `pi-roam config` and agents read them in words, not as keys.
- **Effects follow the lock:** an effect acting on the stored values runs only while `effectsOpen(self, Kind.name)` is
  open and stops when it closes (backup's uploads, Radius's sync and link).
- **The page:** a field a lock fixes is read only on the kind's Settings part, `useLockedFields(Kind.name, thing)`,
  with the lock's words (`thingsMessages`' `policyLocked`); the things plugin draws the 🔒 line on the seed itself.
- `lock.withholds` non-empty is a whole-switch lock (every field fixed); empty, only the fields the files set. A kind
  that takes values but no lock (session defaults) leaves `lock` out.

Test: `test/things/policy-push.test.ts` (pushes, locks, records and removals through a real config reader), your
kind's `policy.value` hooks through `valueHooksOf` (`test/things/kind-server.ts`), and a lock through the real file
(`lockedOn`, `heldClosedOn`).

See: target [§4](target-api.md), "Device policy: a seeded kind's values and locks"; [plugins.md](plugins.md) §3.

### I want to tell holders something happened: events

An event is a fire-and-forget member: nothing is stored, a holder not listening misses it. Every caller's object hands
out the same source, from one local object (`tallyPlugin.local`) per thing, so admission still decides who hears it; the
method that changes state emits after its write committed.

```ts
// rc-tally/counting.ts
import { event, type FacetHost, int, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Counted, TallyId } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyStore } from "./store.ts";

/** Tally `tally`'s counting: `add` writes, then fires `counted` to every caller granted it. */
export const TallyCounting = tallyPlugin.local("counting", {
  version: 1,
  params: { tally: TallyId },
  members: {
    counted: event(Counted),
    add: method(obj({ by: int() }), int()),
  },
});

/** Serves `TallyCounting` on `host`. */
export function serveCounting(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(TallyCounting, ({ tally }, self) => {
    const store = self.get(TallyStore, {});
    const counted = self.events<{ count: number }>();
    return {
      counted,
      add: async ({ by }, ctx) => {
        const count = await store.add({ tally, by }, ctx);
        counted.emit({ count }); // after the write committed
        return count;
      },
    };
  });
}
```


- Emit after the commit, never before: a listener that reads state must find the write.
- A tick gives an event like any member (`gives: ["counted"]`); in `implement` it is a builder (`counted: () => …`).
- Events are no queue: for "what happened while I was away" keep state.
- On the page `useEvents(member, listener)` calls the latest listener while mounted; on a worker
  `await ref.counted.on(listener, ctx)` listens until `ctx` ends (the test below).

```ts
// rc-tally/test/server.test.ts
import assert from "node:assert/strict";
import { it } from "node:test";

  it("fires counted after the add, to a reader", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      const heard = Promise.withResolvers<number>();
      await ref.counted!.on(({ value }) => heard.resolve(value.count), ctx);
      await ref.add!({ by: 3 }, ctx);
      assert.equal(await heard.promise, 3);
    });
  });
```

See: target [§3 "Events"](target-api.md#3-things-definething),
[§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store).

### I want to change a kind after it shipped

A kind has one version, its Chord contract's (members and ticks together). The next version is `Kind.evolve(edits,
data?)`: Chord's member and tick edits, and the things layer's data that changes with it (`for` and `atLeast` of a new
tick). Its plugin then serves the newest kind, and the older versions its server's `accepts` names.

```ts
// rc-tally/contract-v2.ts
import { editor, obj } from "@earendil-works/pi-roam/v1";
import { TallyKind as TallyKindV1 } from "./contract.ts";
import { messages } from "./messages.ts";

export const TallyKind = TallyKindV1.evolve(
  (e) =>
    e
      .addMethod("reset", obj({}), obj({}))
      .addTick("clear", { label: messages.message("tickClear"), gives: ["reset"] }),
  { for: { clear: "people" }, atLeast: { clear: editor } },
);
```

- Tick rows follow the history: a renamed tick reads under its new name, a removed one counts for nothing.
- **Plugins built against version 1 are served only if your server says so:** `accepts: { 1: {} }` in `thingServer`
  beside `implement`, also where you only added a member, as here. A member you renamed or whose type changed gets its
  mapping there: [`data.md`](data.md), "A kind's next version".

Test: `rc-tally/test/contract-v2.test.ts`.

See: target [§4 "Older holders"](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§23](target-api.md#23-data).

### I want many kinds behind one contract: an interface

An interface is a contract many kinds implement, each from its own plugin; a consumer holds a thing through it
without naming its kind. Its owner registers it (`thingInterface`); a kind implements it with `implements`, its
contract the interface's members merged with its own.

```ts
// rc-gauge/contract.ts
import { editor, type IdOf, int, method, obj, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { gaugePlugin } from "./plugin.ts";

/** A meter, whatever measures it: its level, read through Read. */
export const Meter = gaugePlugin.interface("meter", {
  version: 1,
  state: { level: int({ min: 0, max: 100 }) },
  ticks: { read: { label: messages.message("tickRead"), gives: ["level"], atLeast: viewer } },
});

/** A meter's id, whatever its kind: a thing implementing `acme.gauge.meter`. */
export type MeterId = IdOf<typeof Meter>;
export const MeterId = str<MeterId>();

/** A meter set by hand: the interface's level and Read, plus its own Set. */
export const ManualMeter = gaugePlugin.thing("manual", {
  implements: Meter,
  version: 1,
  make: { atLeast: editor, for: "people" },
  methods: {
    setLevel: method(obj({ level: int({ min: 0, max: 100 }) })),
    /** Sets the level to another meter's in the same workspace: refused unless the caller may read that one. */
    copyFrom: method(obj({ meter: MeterId })),
  },
  ticks: {
    set: {
      label: messages.message("tickSet"),
      for: "people",
      gives: ["read", "setLevel", "copyFrom"],
      atLeast: participant,
    },
  },
});
```

```ts
// rc-gauge/alarm.ts
import { type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingAs } from "@earendil-works/pi-roam/v1/server";
import { Meter } from "./contract.ts";

export function serveAlarm(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(GaugeAlarm, (_params, self) => {
    const asMeter = thingAs(self, Meter); // in the factory: the registries are its dependencies
    return {
      high: async ({ workspace, meter }, ctx) => {
        const held = await asMeter({ workspace, thing: meter }, ctx); // the real object, admitted by its kind
        try {
          return (held.level?.value ?? 0) > 90;
        } finally {
          held.release();
        }
      },
    };
  });
}
```

```ts
// rc-gauge/server.ts
import { thingInterface } from "@earendil-works/pi-roam/v1/server";
import { Meter } from "./contract.ts";

  thingInterface(host, Meter); // one owner per interface: its history
```
```tsx
// rc-gauge/web.tsx
import { BuildIcon, interfaceHeading, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ManualMeter, Meter } from "./contract.ts";
import { messages } from "./messages.ts";

  interfaceHeading(self, Meter, { title: messages.message("meter"), icon: BuildIcon });
  thingPage(self, ManualMeter, { title: messages.message("manual"), icon: BuildIcon, views: [] });
```
```ts
// rc-gauge/worker.ts
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ManualMeter } from "./contract.ts";

  thingHarness(self, ManualMeter);
```

- Registration and ticks across an interface: [`plugins.md`](plugins.md) §4.
- The kind comes from an authority (the caller's answer, the held list, `useLocate`), never from a list row.
- On the worker: `thingHarness(self, Meter, part)` over every implementing kind (the page holds a kind's own things
  only); `makes` lists each implementing kind the caller may make.

Test: `rc-gauge/test/server.test.ts`, "is held through the interface by server code".

See: target [§7](target-api.md#7-interfaces-one-contract-many-kinds).

### I want my plugin to work on a machine for a person

A person reaches a machine at a place by their ticks on it there (`MachineRules`): Use reaches all of it, Read alone
only the place's folders and the place's uploads folder (`<machine uploads>/<workspace>`); a session's agents with Work
reach all of it, as Use. Which folders a place has is its kind's plugin's to say: it serves a folders source and
contributes it to `pi.files`' `PlaceFolders` (a session's: where its main conversation and each subagent not archived
work); `PlaceFoldersOf { workspace, machine }` follows every source for a place, live, a sorted set. Files, the Changes
pane and the prompt lists check through two registries, `MachineRules` (`/v1/server/environments`: who may use a machine)
and `PlaceRules` (`/v1/server/files`: which files a caller reaches from a place); a plugin of your own that reads a
machine for a person asks the same ones and reads only the path they answer. The desk (`rc-desk`) is a place
kind with a folder, and a note its people read there:

```ts
// rc-desk/server.ts
import { type Admission, allow, constant, defineFacet, deny, invalid } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, Things, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, MachineRules, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { PlaceFolders, PlaceRules } from "@earendil-works/pi-roam/v1/server/files";
import { Desk, Note } from "./contract.ts";

	host.serve(
		Note,
		({ workspace, machine, path }, principal, _admitted, own) => {
			const things = own.get(Things, {});
			const keep = own.registry(MachineConnections);
			const rules = own.registry(PlaceRules);
			const caller = callerOfPrincipal(principal);
			return {
				read: async (_args, ctx) => {
					// Links followed, then checked at each read, so a role taken back or a folder the desk no longer has
					// counts at once: for Read only in the place's folders or its uploads folder, for Use anywhere.
					const real = await rules.value.realPath({ workspace, machine, caller, path }, ctx);
					const at = await reachMachine(things, keep.value, workspace, machine, ctx);
					if (at === undefined) throw invalid("args", `desk: machine ${machine} can't be reached`);
					const text = await at.env.readTextFile(real, ctx);
					if (!text.ok) throw invalid("args", `desk: ${path}: ${text.error.message}`);
					return { text: text.value };
				},
			};
		},
		{
			// The caller's access to the machine at the desk, from its ticks there alone.
			admit: (params, principal, own) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				const { workspace, machine } = params;
				return own.derive([givesTo(own, workspace, caller), own.registry(MachineRules)], ([given, rules]) => {
					const decision = rules.decideIn({ given, machine, caller });
					return decision.kind === "none" ? deny(decision.denial.text, decision.denial.message) : LET_IN;
				});
			},
		},
	);
```

- `rules.decideIn({ given, machine, caller })` is for an admission: what the caller may do by the machine's ticks at the
  place alone (`use`, `read`, or `none`, the latter two with the machine rule's words), so an admission waits on nothing
  else. A role changed admits afresh. In a call, `rules.value.decide({ workspace, machine, caller }, ctx)` asks now, and
  `check(…)` throws unless the caller may use the machine.
- `realPath({ workspace, machine, caller, path }, ctx)` is the check before each use of a path: who may see the machine,
  links followed, then for Read the resolved path inside the place's folders or its uploads folder, as they are now. Use
  the path it answers. A path outside is refused the same whether it exists or not, a link leading out (to a file or to
  nothing) too, so a person with Read never learns what exists there.
- `reach({ workspace, machine, caller }, ctx)` gives the folders themselves, for a plugin that checks paths it found
  (`Vcs`: a repository's root): `inside({ folders, path })` is the plain test of a path already resolved, without the
  uploads folder, and `outside(path)` the refusal.
- Both are the running plugins' functions: read `.value` at each use, never keep a function. Without `pi.files`
  `PlaceRules` isn't there: ask it only for Read, so Use and the agents work without it.
- A place kind of your own gives its folders by a source: a local of `PLACE_FOLDERS_SOURCE`'s shape (`folders`
  followed), contributed by kind. Every source is asked for every place, so it answers `[]` for a workspace not of its
  kind; read what decides the folders whole (no capped read: a lost row may put another folder in its place). A
  source that fails or ends counts as none (Read reaches less, never more):

```ts
// rc-desk/place-folders.ts
import type { FacetHost, FolderPath, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { PLACE_FOLDERS_SOURCE } from "@earendil-works/pi-roam/v1/server/files";
import { deskPlugin } from "./plugin.ts";
import { DeskStore } from "./store.ts";

/** A desk's folders on a machine, for people with Read there. */
export const DeskFolders = deskPlugin.local("place-folders", PLACE_FOLDERS_SOURCE);

/** Serves `DeskFolders` on `host`. */
export function serveDeskFolders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DeskFolders, ({ workspace, machine }, self) => {
		const store = self.get(DeskStore, {});
		const row = self.liveQuery(store.folders.of, { desk: workspace }, { first: 1 });
		return {
			folders: self.derive([row], ([{ rows }]) => (rows[0]?.machine === machine ? [rows[0].folder] : NONE)),
		};
	});
}
```
```ts
// rc-desk/server.ts
	// Its folders source, by its kind: what a person with Read reaches at a desk.
	self.contribute(PlaceFolders, { kind: Desk.name, source: DeskFolders });
```

Test: `rc-desk/test/server.test.ts` (Read reads in the desk's folder, is refused outside and through a link, Use reads
anywhere); `plugins/files/test/place-folders.test.ts` (the sources followed: one failing, ending, installed later);
`plugins/files/test/server.test.ts`, "a session's participant".

See: [`plugins.md`](plugins.md) §3, "No access check"; the recipe above, "I want a tick read at the place my thing
is opened through".

### I want my plugin to bring the plugins it needs

A plugin that can't work without another one names it in `plugin.json`'s `requires`; `requiresFrom` says where it comes
from, so whoever installs yours gets it too, with one yes:

```json
{
  "name": "acme.creature",
  "version": "1.0.0",
  "title": "Creature",
  "description": "Draws a creature on the desktop that talks.",
  "requires": ["pi.harness", "acme.desktop", "acme.voice"],
  "requiresFrom": {
    "acme.desktop": { "source": "git:github.com/acme/desktop" },
    "acme.voice": { "source": "npm:@acme/voice", "atLeast": "1.2.0" }
  }
}
```

- **Require it, or only use its contract?** Require a plugin whose running code yours can't work without: an object it
  calls, a component it draws inside, a registry it waits on. A contract you import (`@acme/voice/contract`) is a
  dependency in `package.json`, copied into your plugin: for its types, a contribution to its registry, or a feature
  yours can do without, that is all you need, and nothing is installed for it. One you require you usually import too:
  then name it in both. The two files spell a git repository differently:

| `plugin.json`, `requiresFrom` (what is installed) | `package.json`, `dependencies` (the contract you import) |
| --- | --- |
| `"source": "git:github.com/acme/desktop", "atLeast": "1.2.0"`, the newest | `"@acme/desktop": "github:acme/desktop#v1.2.0"`, the version you built against |
| `"source": "npm:@acme/voice", "atLeast": "1.2.0"` | `"@acme/voice": "1.2.0"` |

- **On the page, hold what you require with `required: true`.** It can still be missing, off or too old: somebody
  turned it off or removed it. The place then says so, and what helps, instead of loading for good:

  ```tsx
  import { Voice } from "@acme/voice/contract";
  import { ErrorLine, NotAvailable, useHeld } from "@earendil-works/pi-roam/v1/web";

  function LastSaid() {
  	const voice = useHeld(Voice, {}, ["last"], { required: true });
  	switch (voice.kind) {
  		case "loading":
  			return null;
  		case "unavailable":
  			return <NotAvailable />; // not for this person
  		case "failed":
  			return <ErrorLine text={voice.error} />; // "This needs Voice, which is turned off. …"
  		case "ready":
  			return <p>{voice.held.data.last.text}</p>;
  	}
  }
  ```

  A registry you wait on: `useRegistryHold(Sounds)`, which says it by itself. Of a plugin you don't require, leave the
  option out: the hold stays `loading`, `useRegistry` and `useComponent(MapView)` answer `undefined`, and your place goes
  without. The words and when they come: [`page.md`](page.md), "Another plugin that doesn't answer". Server code that
  asks for a plugin that isn't there waits, and fails after a minute.
- **`source`** is its npm package or git repository, or a branch of it (`git:github.com/acme/desktop@next`), without a
  version: the newest is installed, for every plugin that uses it.
- **`atLeast`** is at least the release whose contract you import: built against 1.6.0's contract, your plugin asks for
  its version 3, which a 1.5.0 doesn't serve, also where you use only what 1.5.0 had. Newer still where you need what a
  later release does. A full version (`1.6.0`), of its `plugin.json`; raise it whenever you raise the one in
  `package.json`. Leave it out only where you import nothing of it and any will do.
- **Pi Roam's own plugins** (`pi.harness`) get no entry: every Pi has them, and your package's peer range of
  `@earendil-works/pi-roam` says which versions do.
- The required plugin's own `requiresFrom` counts too, so name only what yours uses itself.
- **`package.json`** is any plugin's, nothing in it says this: `examples/hello/package.json` in Pi Roam's folder is a
  complete one. It needs no `files`; with one, list `plugin.json` and every source file, or the package is no plugin.
- `pi-roam plugin check` warns about a plugin you require without a source.

**Try it before you publish**, in a Pi of its own (`pi-roam start --pi try`, then `--pi try` on each command):

- *Working together*, with nothing pushed: a required plugin can't come from a folder, but one that is here is kept,
  wherever it came from. So install its folder first, then yours: `pi-roam plugin install ./voice --pi try`, `pi-roam
  plugin install ./creature --pi try`.
- *Being brought along* needs its source to be reachable: push the required plugin (a private repository will do, where
  git on your machine can read it) and name the branch: `git:github.com/acme/voice@try`. Your own stays a folder. The
  install prints yours, then "comes with it, version …:" and each other plugin, and asks "Install? [y/N]"; `n` installs
  nothing. To see it again, `pi-roam plugin remove` them first (their data stays).
- *An update that brings something*: install yours from a branch too, push a version that requires more, then `pi-roam
  plugin update <source> --pi try`. An Apply of a folder brings nothing along.
- *In your tests*: `testServer({ plugins: [ROOT, "node_modules/@acme/voice"] })`, and in a component test the line
  `// roam-test: plugins node_modules/@acme/voice` after its head comment. A plugin you require is a dependency in
  `package.json` there too (a dev dependency where you don't import it): [`testing.md`](testing.md), "A plugin that
  requires another".

If others use a contract of yours, your releases have to keep serving it: the next recipe.

See: [`plugins.md`](plugins.md) §1, "What an install brings along" (what is kept, updated or refused).

### I want to change a contract other plugins use

Another plugin calls yours through a contract it copied when it was built, and runs beside whatever version of yours a
Pi has. So your newest server serves every version you released. The voice: version 1 speaks a text; version 2 gives
`speak` an optional argument and adds `speakAll`; version 3 drops `speak` and says more in its state `last`, and nobody
built against an older one notices.

```ts
// rc-voice/contract.ts
import { arr, evolve, int, method, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { voicePlugin } from "./plugin.ts";

/** How long speaking takes. */
const Spoken = obj({ seconds: int() });

/** Released with 1.0.0, there named `Voice`. `last`: what was spoken last. */
export const VoiceV1 = voicePlugin.remote("voice", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { last: str() },
	methods: { speak: method(obj({ text: str() }), Spoken) },
});

/** A text to speak, in a voice of its own if it has one. */
export const Line = obj({ text: str(), voice: opt(str()) });

/** Released with 1.5.0: `speak` takes an optional `voice`; `speakAll` is new. */
export const VoiceV2 = evolve(VoiceV1, (e) =>
	e.args("speak", Line).addMethod("speakAll", obj({ lines: arr(Line) }), Spoken),
);

/** Released with 1.6.0: `speak` is gone, `speakAll` does it; `last` says the voice too. */
export const VoiceV3 = evolve(VoiceV2, (e) => e.removeMethod("speak").state("last", Line));

/** The newest: what a plugin written now imports. */
export const Voice = VoiceV3;
```

**The exports' names are yours to change.** A caller asks for the name in `remote("voice", …)` and a version, never for the
export. So your first release says plain `export const Voice`; when a version 2 comes, you rename that one to `VoiceV1`,
unedited otherwise, and `Voice` is the newest again. The same for a registry and its types.

The server serves the newest, and names each older version in `accepts` with what changed since. As 1.5.0 released it:

```ts
// rc-voice/test/releases/1.5.0/server.ts
export default defineFacet((host) => {
	host.serve(Sounds, { compose: (table) => table.flatMap(({ value }) => value) });
	host.serve(
		VoiceV2,
		(_params, _principal, self) => {
			const last = self.writable("");
			return {
				last: self.derive([last], ([text]) => text),
				speak: async (line) => {
					last.set(line.text);
					return speakLines([line]);
				},
				speakAll: async ({ lines }) => {
					last.set(lines.at(-1)?.text ?? "");
					return speakLines(lines);
				},
			};
		},
		// Version 1's arguments as version 2 takes them: the same, `voice` left out. `speakAll` is new: nothing to map.
		{ accepts: { 1: { methods: { speak: { args: (old) => old } } } } },
	);
});
```

and as 1.6.0 does. An object's function gets its params, who holds it and `self`, what it is made of (its values, stores,
other objects); with an `admission`, what `admit` answered comes before `self`:

```ts
// rc-voice/server.ts
export default defineFacet((host) => {
	serveSounds(host); // its registry, over two versions: rc-voice/sounds.ts
	host.serve(
		VoiceV3,
		// Its params, who holds it, and `self`, what it is made of.
		(_params, _principal, self) => {
			const last = self.writable<Static<typeof Line>>({ text: "" });
			return {
				last: self.derive([last], ([line]) => line),
				speakAll: async ({ lines }) => {
					last.set(lines.at(-1) ?? { text: "" });
					return speakLines(lines);
				},
			};
		},
		{
			accepts: {
				// `speak` is gone from version 3: a caller built against an older one gets it through `speakAll`. `call`
				// takes that version's arguments and answers its result; `current` is what the function above returned.
				1: {
					state: { last: (current) => current.text },
					methods: { speak: { call: ({ text }, ctx, current) => current.speakAll({ lines: [{ text }] }, ctx) } },
				},
				2: {
					state: { last: (current) => current.text },
					methods: { speak: { call: (line, ctx, current) => current.speakAll({ lines: [line] }, ctx) } },
				},
			},
		},
	);
});
```

- **An older version stays served for as long as `accepts` names it**, and each entry maps from that version straight to
  the newest: with version 4 you add an entry for 3 and look at 1 and 2 again. Inside an entry the types say what it must
  map. **TypeScript won't tell you that an entry is missing:** who asks for version 1 then gets `contract_mismatch`
  ("acme.voice.voice v1 is not served here"). `pi-roam plugin check --published` says it, and so does the test with your
  releases, below. The edits and their mappings: [`data.md`](data.md), "A contract's version".
- **TypeScript says `'"remote"' is not assignable to type '"registry"'`?** It means what the function returned. A state
  member is a derived value, never the writable itself: `self.derive([last], ([text]) => text)`. A method declared
  without a result answers `null`.
- **Other params** are no edit (`evolve` has none for them): declare a contract of another name beside it and serve both.
- **Your plugin's version:** a minor one (1.5.0, 1.6.0) while every released version of the contract is served, also when
  a method went, and for a new version of a registry that maps the older ones. A major one when an entry leaves `accepts`:
  that ends it for those built against it, so say it in `CHANGELOG.md`.
- **`local` or `remote`?** When in doubt, `local`: only server code of other plugins calls it, in `contract.server.ts`;
  it can hand over functions and live queries, and no page can reach it. A `remote` where pages or agents' tools (a
  session's worker) call it too; its arguments and results are data.
- **Who may hold a `remote`:** without `admit`, everybody signed in, a guest with a role in one session too, and every
  session's agents. The voice may be that open; one that reads files, spends money or shows what is someone's may not.
  Declare an `admission` and answer it with `admit` in `host.serve`: owners alone, recipe "I want an object only owners
  hold"; by what someone may do at a place, recipes "I want my plugin to work on a machine for a person" and "I want to
  check a caller's ticks from server code".
- **Calling it:** in server code `const voice = await ctx.get(Voice, {})`, then `voice.speakAll({ lines }, ctx)`; on a
  page `useHeld(Voice, {}, [], { required: true })` where the caller requires your plugin (the recipe above).
- **Another kind of contract:** a `local` changes the same way (`evolve`, `accepts` in `host.serve`). A thing's kind does
  with `Kind.evolve` and `accepts` in `thingServer`: "I want to change a kind after it shipped". An interface that
  other plugins' kinds implement stays as you released it, as nothing maps an older kind: what is new goes into a second
  interface beside it. A registry is declared anew with the next `version`, and its `host.serve` maps both ways,
  `accepts: { 1: { contribution: (old) => …, value: (current) => … } }` (`rc-voice/sounds.ts`). A function others
  call is handed out by a registry too, so it is always today's: [`plugins.md`](plugins.md) §6, "Functions the running
  plugin hands out". Registries, components, schemas and helper code: the same §6, "When other plugins use yours".
- **A contract only your own plugin uses** (a store's, `own*.ts`) needs none of this: its two sides are always the same
  release, so write it anew with a higher `version`.

**Before you publish,** `pi-roam plugin check --published` says what your contract files break for plugins built with your
last version: a contract edited at its version, one that `accepts` no longer names ([`plugins.md`](plugins.md) §6).

**Test it with the releases you made.** Keep an older one whole under `test/releases/<version>/` (`git archive v1.5.0`,
less its own tests), every contract file of it: nothing loads it, as a repository is one plugin, its top folder, unless
`chord.plugins` says otherwise. The tests import the older contracts from there, never a version 1 written anew or your
newest file's: so an edit of a released one shows. A caller built against version 1 goes on through the update, on the same
reference:

```ts
// rc-voice/test/versions.test.ts
import { VoiceV1 as VoiceV1Then } from "./releases/1.5.0/contract.ts";

/** Whether a file of the plugin's folder is one a person installs: not the tests, nor what npm put there. */
const shipped = (path: string) => !["test", "node_modules"].some((folder) => path.startsWith(join(ROOT, folder)));

it("goes on serving a caller of version 1 while it is updated under it", async () => {
	const t = await testServer({}, context);
	try {
		// Installed as 1.5.0 was, then updated as a person does: its files replaced, one apply.
		const installed = join(t.userRoot, "voice");
		await cp(RELEASE, installed, { recursive: true });
		await t.apply(context);
		await t.host.root(async (ctx) => {
			const voice = await ctx.get(VoiceV1Then, {});
			assert.deepEqual(await voice.speak({ text: "good morning" }, ctx), { seconds: 2 });
			await rm(installed, { recursive: true });
			await cp(ROOT, installed, { recursive: true, filter: shipped });
			const { stopped, record } = await t.apply(context);
			assert.equal(stopped, undefined);
			assert.ok(record.steps.every(({ hosts }) => hosts.every((host) => host.kind !== "failed")));
			assert.deepEqual(await voice.speak({ text: "still here" }, ctx), { seconds: 2 }, "the same reference");
			await until(voice.last, (text) => text === "still here", within("its last text", ctx));
			assert.deepEqual(await (await ctx.get(VoiceV3, {})).speakAll({ lines: [{ text: "new" }] }, ctx), {
				seconds: 1,
			});
		}, context);
	} finally {
		await t.close(context);
	}
});
```

Test: `rc-voice/test/versions.test.ts` (also each version's caller against the newest server), `rc-voice/test/sounds.test.ts`
(a plugin built with 1.5.0's registry beside one built with today's).

See: [`plugins.md`](plugins.md) §6, "Your contracts have users" (what happens to one you stop serving) and "When other
plugins use yours" (everything a contract file exports besides contracts).

---

## Workspaces and apps

### I want a workspace kind

A workspace kind is data (`teamPlugin.workspace`), hooks on the server (`workspaceServer`) and a look on the page
(`workspacePage`); every workspace has the same contract, `Workspace`, whose ticks come from the caller's rung there
(Move and Rename at Editor, Hide at Editor for people and Admin for agents, Share at Admin); everyone present is let
in, and `makes` lists what they may make there.

```ts
// rc-team/contract.ts
import { bool, editor, obj, opt } from "@earendil-works/pi-roam/v1";
import { teamPlugin } from "./plugin.ts";

/** A team's board (`acme.team.board`), the team kind's own view. */
export const BoardView = teamPlugin.view("board");

/** A team: a workspace kind with a view of its own, `acme.team.board`. */
export const Team = teamPlugin.workspace("team", {
  leaf: false,
  make: { atLeast: editor, for: "people" },
  input: obj({ quiet: opt(bool()) }),
  showsThings: true,
});
```
```ts
// rc-team/server.ts
import { workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Team } from "./contract.ts";
import { TeamStore } from "./store.ts";

  workspaceServer(host, Team, {
    /**
     * Before the team's commit: a quiet team starts with things from above hidden (written in the same commit); asked
     * neither way, the owners' setting decides (`TeamSettings`).
     */
    making: async ({ input }, ctx) => {
      const store = await ctx.get(TeamStore, {});
      try {
        return (input.quiet ?? store.quietByDefault.value) ? { showsThings: false } : {};
      } finally {
        store.release();
      }
    },
  });
```
```tsx
// rc-team/web.tsx
import { GroupIcon, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { BoardView, Team } from "./contract.ts";
import { messages } from "./messages.ts";
import { TeamBoard } from "./team-board.tsx";

  workspacePage(self, Team, {
    title: messages.message("team"),
    icon: GroupIcon,
    views: [{ id: BoardView, title: messages.message("board"), component: TeamBoard }],
  });
```

- `making` answers what the make's commit writes (`private`, `showsThings`, `opensWith`, the `things` it is made
  with, `requires`); work after the commit is `made` ([`plugins.md`](plugins.md) §4).
- `leaf: true` holds no workspaces (a session); a workspace kind is made wherever `makes` offers it.
- Custom state goes into a fixed thing made with it (`making`'s `things` with `fixed: true`), never onto the
  workspace: the coding app's project keeps its Defaults so.

Test: `rc-team/test/server.test.ts`, "the team workspace kind".

See: target [§8 "A workspace kind"](target-api.md#a-workspace-kind).

### I want an app

An app draws the whole main area for a path and a focus, its own way. It draws wherever a place on the address's path
opens with it (Opens with, holding below) or the address names it (`?app=`: Switch app's pick, lasting until a move
reaches a workspace whose own Opens with names another registered app);
a workspace kind whose workspaces should open in it answers `opensWith` from its `making`. It gets the path rows from
Pi (inert ancestors named), the focus, and its own piece after `-`, decides what the focus shows, and says so where it
can't show a place (`AppCannotShow`). It isn't on Home by itself: give it [a tile](#i-want-my-app-on-home-a-tile). An icon of its own on a
phone's home screen takes a page of its own, not an app: [an app on a phone](#i-want-my-plugin-to-be-an-app-on-a-phone-beside-pi). Its links and moves (`useLinks()`, by a target's ids alone) stay in it, but for
a workspace whose own Opens with names another app. The hub app's piece is `~settings` or nothing ([a settings screen
per level](#i-want-a-settings-screen-per-level-in-my-app)).

```ts
// rc-team/contract.ts
import { editor, obj } from "@earendil-works/pi-roam/v1";
import { teamPlugin } from "./plugin.ts";

/** The hub: it opens with the hub app (`server.ts`), so it and its teams below draw in it. */
export const Hub = teamPlugin.workspace("hub", {
  leaf: false,
  make: { atLeast: editor, for: "people" },
  input: obj({}),
});
```
```ts
// rc-team/server.ts
import { workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Hub, HubApp } from "./contract.ts";

  /** A hub opens with the hub app from its first commit: it and the teams below draw in it (Settings may change it). */
  workspaceServer(host, Hub, { making: async () => ({ opensWith: { kind: "app", app: HubApp } }) });
```
```tsx
// rc-team/web.tsx
import { appView, GroupIcon, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { Hub, HubApp } from "./contract.ts";
import { HubAppView } from "./hub-app.tsx";
import { hubRoute } from "./hub-route.ts";
import { messages } from "./messages.ts";

  workspacePage(self, Hub, { title: messages.message("hub"), icon: GroupIcon });
  appView(self, {
    id: HubApp,
    title: messages.message("hub"),
    icon: GroupIcon,
    component: HubAppView,
    route: hubRoute,
  });
```
```tsx
// rc-team/hub-app.tsx
import { Container, Stack, Text } from "@earendil-works/elanor-react";
import { AppCannotShow, type AppProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { HubApp } from "./contract.ts";
import type { HubMode } from "./hub-route.ts";
import { messages } from "./messages.ts";

export function HubAppView({ root, path, focus, route }: AppProps<HubMode>) {
  const { t } = useMessages(messages);
  // An app draws the main area to its edges: `Container` insets what it draws.
  return (
    <Container>
      {root === null ? (
        focus === null ? <Text>{t("noHub")}</Text> : <AppCannotShow app={HubApp} target={focus} />
      ) : (
        <Stack direction="row" gap="medium">
          <Teams root={root} />
          <Main root={root} path={path} focus={focus} route={route} />
        </Stack>
      )}
    </Container>
  );
}
```
```tsx
// rc-team/hub-app.tsx
import { HostedView, type Target, type ViewRoute } from "@earendil-works/pi-roam/v1/web";

/** The focus's own view by the order (a team's board, a document's view), hosted; its Settings face if it has none. */
function Focused({ target, route }: { readonly target: Target; readonly route: ViewRoute<HubMode> }) {
  return (
    <HostedView
      target={target}
      piece={route.inner}
      onPiece={(piece, how) => (how === "push" ? route.go("main", piece) : route.replace("main", piece))}
    />
  );
}
```

- The focus shows its view by the view order (`HostedView` with no `view`), hosted with the app's piece; no view: its
  Settings face; not offered to the reader: "Not available".
- `root === null` (no place opening with the hub app reaches the target: Switch app's pick, or home) comes before any
  hook needing the root: at home a line, for a target `AppCannotShow` ("Hub can't show <place>.", its own view, the
  other apps).
- Which app draws; links and moves inside it: [`apps.md`](apps.md), [`page.md`](page.md).
- A guest of one team gets the app, the hub an inert path row; the rail links present rows.
- The rail's teams are links by id (`useLinks().href({ kind: "workspace", workspace })`): they read nothing while they
  render (fifty rows are fifty strings), and the page finds each team's path on arrival, where the team opens in its
  own Opens with's app if it names one, else in the hub app the link was made in.

Test it from its address or a tile: [`testing.md`](testing.md) "UI tests" ("An app from its address"),
`plugins/chrome/test/corner-button.test.ts`.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app), [§21 "Views and
apps"](target-api.md#views-and-apps).

### I want my app's sidebar to stay loaded

What an app shows on every screen (a sidebar, a phone's drawer) stays mounted for the app's whole life, and each of its
components holds what it draws with the ordinary hooks: a collapsed sidebar hides it, a phone's drawer keeps it while
closed (`Drawer.Portal keepMounted`, hidden and inert), so its holds, folds and scroll position wait for its return, and
a drawer reopened or a navigation inside the app sends nothing. The example is the coding app's rail:
`plugins/coding/app-frame.tsx` (the drawer kept mounted), `plugins/coding/rail-sections.tsx` (a component per open
level, each holding that level) and `plugins/coding/rail-data.tsx` (what outlives the rail's components: which levels
are open). A group of your own in the coding rail holds in its `component` the same way ([my own group in the coding
rail](#i-want-my-own-group-in-the-coding-rail)).

- A tree holds what is open: a component per open level, holding it; a folded level draws from its parent's rows and
  holds nothing, so folding lets its hold go (after the page's linger).
- What outlives a component (which levels are open) is the app frame's state, or a page slot (`pageSlot`) where it must
  outlive a plugin reload; no cache of your own (holds are the page's, `useHeld`).
- A paged list without `screen` belongs to the history entry: right for a view's own list, wrong for an app's chrome.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("An app's persistent chrome stays mounted").

### I want a header item or a side pane in a session

What any plugin adds to a session view is `SessionParts` (`/v1/web/transcript`): header items, and side entries with
their own piece of the address. The coding app's session frame shows them; the session's own view shows none of them
yet. A side entry has a token in your `contract.web.ts`, its type parameter the value its piece holds; contribute from
your web facet (`rc-team/web.tsx`, `rc-team/session-chip.tsx` for a header item):

```tsx
// files/contract.web.ts
export const FilesPane = filesWeb.sidePart<FilesSpot | undefined>("pane");
// rc-team/web.tsx: a header item
self.contribute(SessionParts, [{ slot: "header", part: teamPlugin.id("chip"), component: SessionChip }]); // gets { session }
// files/web.tsx (shortened): a side entry
self.contribute(SessionParts, [
	sidePart({
		token: FilesPane,
		title: messages.message("title"),
		icon: FolderIcon,
		component: FilesPaneView, // gets { session, route: ViewRoute<FilesSpot | undefined> }
		route: filesRoute,
	}),
]);
```

- `header` items show in the session's header, every plugin's, in plugin order. Each `side` entry is offered in the
  "+" menu after each pane's tabs (on a phone the "+" opens a bottom sheet after the strip's tabs). An entry with one
  tab is offered only while it isn't open. A pick opens a view as its placement says, from the pane whose "+" the person
  used: a tab of that pane, except from the transcript's pane, which stays the chat's alone (there below it, or beside
  it: a tab of the pane right of it, else a new pane to its right); else from the transcript, or wherever the person
  drags it. An entry that only opens at something (the File pane, at a file)
  takes `opens: "open"`: not in the menu; `placement` `"below"` opens it the first time under the transcript,
  `"grouped"` with its own other tabs, else in a pane of its own right beside the transcript. `tabs: "each"` gives it a tab per piece (the File pane: a tab per file, titled by
  `tabTitle`, the file's name), and each pick from "+" another tab, at the piece its shape gives for no value; left out,
  one tab whose piece moves.
- The token's part is `<plugin>.<short>`: the address carries the focused entry's, `~side/<part>/<piece…>`.
- A side entry's piece is its own: declare its `RouteShape` of the token's type (as a view's), read `route.value`,
  move with `route.go` (opening a file: a Back step on a desktop) or `route.replace` (another folder). On a phone one
  view shows at a time and a `go` there is a replace: don't rely on Back inside the entry.
- `sidePart` keeps the token, your component and your route shape of one type, and parses the piece itself: a
  component that reads `route.value` needs the shape (without one, the token's type is `undefined`).
- To open it from inside the session (a tool card's "open beside"): `useSessionSide()?.open(FilesPane, spot)`, or a
  thing by its id: `useSessionSide()?.open(thing)`; `{ focus: false }` places it without moving the person's focus;
  `{ pending: true }` opens it as the area's pending tab (in italics, as a code editor's preview tab): the next pending
  open takes its place, in place while it is shown, until the person keeps it with a double-click or double tap
  on its tab. The Files pane opens a tapped file so, and a double-clicked one kept. The pending tab is the pane
  grid's own (`PaneGroup.pending` in its tree): any host of `PaneLayout` opens one with `openPending` (`/v1/web/layout`)
  and the grid draws and keeps it.
  `useSessionSide()` is `undefined` where a session shows without an area (its own view, a hosted view): offer
  nothing there.
- A control in the entry that opens something (`route.go`, `useSessionSide()?.open`, a link's `open`, a first sheet)
  is a link or a button: a press on it in a pane not focused is then that open alone. A plain element with a click
  handler focuses the entry's pane first, and Back from the open skips the view shown before.

See: target [§18](target-api.md#18-reusing-built-ins) (`SessionParts`),
[§20](target-api.md#20-writing-an-app-the-coding-app) ("The session frame", "The session's area").

### I want files of a type shown my way

A file shows in the File pane by every viewer listing its extension. Add yours from your web facet with `fileViewer`
(`/v1/web/files`); your component draws the file in the pane and reports how it stands:

```tsx
// md/web.tsx
fileViewer(self, {
	viewer: mdPlugin.id("rendered"), title: messages.message("rendered"), extensions: ["md", "markdown"],
	holds: "text", // the text viewer stays a choice after yours; "bytes" leaves it out
	component: ({ file, onStatus }) => { /* file.text(ctx), file.url("once", ctx); onStatus({ kind: "shown" }) */ },
});
```

- The viewers listing an extension are the choices of the pane's viewers menu, in plugin order; the first shows at the
  start.
- `onStatus`: nothing reported is loading (the pane says so); `{ kind: "shown" }` shows your media;
  `{ kind: "failed", text }` says `text` in its place. Your component stays mounted through all three.
- Read through `file`: `text(ctx)` (the text up to `Files.read`'s limit), `url(lasts, ctx)` (a download address:
  `"once"` for a fetch, `"day"` for a player's ranged reads), `page(ctx)` (an HTML file as a sandboxed page). The page's
  CSP is the page's: a blob URL shows in an `img`, a frame or a player; anything else a plugin's own `Http` `csp`.
- A file type your plugin knows (its extension's MIME type):
  `fileTypes(self, [{ extension: "rs", type: "text/x-rust" }])` (`/v1/files`), from your page facet for the File
  pane's foot and from your server facet for the download route's type. A download stays an attachment (never shown
  on Pi's origin), so a type makes nothing run; how a file shows is your viewer's.
- The transcript's `PathChip { path }` is a file's chip, opening it in the File pane's pending tab (a folder's, its
  label ending in a slash, in the Files pane).

See: target [§18](target-api.md#18-reusing-built-ins) (`FileViewers`, `FilePane`).

### I want another transcript or composer for every session

The transcript and the composer are the tokens `Transcript` and `SessionComposer`. Replace one everywhere (the coding
app, the session's own view, a hosted view) from your web facet:

```tsx
self.contribute(Components, [componentOf(Transcript, TerseTranscript, { replaces: true })]);
```

- `replaces` wins over the transcript plugin's own whatever your plugin's place in plugin order; a second plugin
  replacing it too is reported, the first kept.
- A transcript gets `TranscriptProps` with `onShown`: call it with the newest answer's time shown, and the frame marks
  the session read.
- A preference of your own: contribute a watchable that holds the entry only while it is on.
- For less than the whole transcript, change a part of it, in any transcript: [a card for a
  tool](#i-want-a-card-for-my-tool) (`toolCard`), [your own entries](#i-want-to-draw-my-entry-kind-in-the-transcript)
  (`entryRenderer`), [above each run of the agent](#i-want-to-show-who-is-speaking-or-something-else-above-each-run-of-the-agent)
  (`RunHead`), [under a message](#i-want-something-under-a-message-a-link-to-it-what-it-cost) (`MessageFoot`), [the
  agent's steps](#i-want-the-agents-steps-shown-in-the-chat-not-only-one-line) (`RunLine`), the row under an answer
  (`AnswerFoot`). A transcript of your own places these itself.

See: target [§18](target-api.md#18-reusing-built-ins) ("A component's token is a component").

### I want a settings screen per level in my app

An app shows one settings screen per level in its own piece of the address (Back returns, a link names it): for each
`override` kind, the thing that applies, read-only from above, with Override here and Disable here, by the things
layer's one rule set (`overrideStateOf`, `/v1/web`). Simplest is the built-in face: the hub app shows `Settings` under
`~settings`; an app that declares that piece (`appView`'s `settingsPiece`, as the coding app does) gets every Settings
face opened while it draws in its own main area instead of the base's full page.

```ts
// rc-team/hub-route.ts
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The app's piece: none is its main area, `~settings` the focused level's screen. */
export const hubRoute: RouteShape<HubMode> = {
  parse: (segments) =>
    segments[0] !== "~settings"
      ? { value: "main", inner: segments }
      : segments.length === 1
        ? { value: "settings", inner: [] }
        : undefined,
  format: (value) => (value === "settings" ? ["~settings"] : []),
};
```

- A thing the app hosts has no level screen: its gear opens its own Settings face, `useLinks().open(target, { kind:
  "settings" })` (or a link to it, `href(target, { kind: "settings" })`).
- In the coding app you don't build a screen: a place's settings are its Settings face, where your kind shows ([my
  plugin's settings on a place's Settings face](#i-want-my-plugins-settings-on-a-places-settings-face)).

See: target [§20 "A place's Settings"](target-api.md#a-places-settings),
[§18](target-api.md#18-reusing-built-ins) (`ThingPart`'s `readOnly`, `overrideStateOf`).

### I want my plugin's settings on a place's Settings face

A place's settings are its Settings face (the coding app's ⚙, a rail row's Settings): it lists the things living there
and those coming down from above, each opening its own face with its kind's Settings part. There is no section
registry: a setting is a thing. Declare a thing kind with a Settings part, and it appears in Things like any other.
A thing made at the place (+ New here) shows its name alone; an inherited one adds `(from <place>)`. An `override`
kind shows only the one in effect, with Override here and Disable here on one from above. A row of your part that
opens a sheet or another page is a row with `onChoose` or `href` (a button or a link): a thing's face can show in a
pane, where a press on it is then that open alone.

```tsx
// rc-team/web.tsx
	thingPage(self, MotdKind, {
		title: messages.message("motd"),
		icon: GroupIcon,
		views: [], // no view of its own: its face's Settings part shows the text
		settings: { component: MotdSettings, read: MOTD_READ },
	});
// rc-team/motd-settings.tsx
/** What the part reads: its registration's `read` (`web.tsx`). */
export const MOTD_READ = ["text"] as const;

/** The text: a field for Edit (unless shown read-only), a line for a reader. */
export function MotdSettings({ held, readOnly }: ThingSettingsProps<typeof MotdKind, typeof MOTD_READ>) {
	const { text } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	// … the field, written on blur (`rc-tally/tally-settings.tsx`'s pattern), and `<ErrorLine text={action.error} />`
}
```

- A kind that implements an interface whose owner gives a heading (`interfaceHeading`) groups with its siblings
  ("Model provider", "Machines").
- Each control needs its tick: without it a row is read only, never hidden.
- A Settings face can show in a pane (a session's area shows a kind with no view of its own by its face): a row that
  opens a sheet or another page is a button or a link (`onChoose`, `href`), so a press on it there is that open alone.
- An install-wide setting uses `PiSettings` (`/v1/web`), owners only: `self.contribute(PiSettings, [{ slot:
  "this-pi", part: "acme.sync.account", order: 20, component: SyncAccountRow }])`, in This Pi (`slot: "this-pi"`,
  after the chrome's Plugins 10 and Policy 11 by `order`) or after Pi's things (`slot: "things"`).

**Example: Coding tools.** Give the kind one body for Global and Session Settings. The hosts supply the title,
navigation, origin and inherited actions. Don't add another drawer around the part. The tools plugin registers
two components because editing an existing thing and choosing its initial values have different save rules:

```tsx
// plugins/tools/web.tsx
thingPage(self, CodingToolsKind, {
  title: messages.message("kindTitle"),
  icon: TerminalIcon,
  views: [],
  configuration: true,
  make: { component: CodingToolsMake },
  settings: { component: CodingToolsSettings },
  hiddenLine: messages.message("hiddenLine"),
});
```

- In `CodingToolsSettings`, read live values with `useWatch`. Derive `const edit = readOnly ? undefined :
  held.can.edit` before offering a write. An inherited copy may be read-only here even for someone allowed to edit
  the original. Show the values without edit actions. Check locks too when the kind has lockable fields.
- A switch changes one existing permission now. The Lines and Bytes limits each have their own `useAction(held)`
  and send only their own field. A failure belongs beside that control, not in place of the whole list.
  In `CodingToolsMake`, checkboxes change a draft; New here or Override here submits the initial choices together.
  Use a labeled radio group for one choice when each alternative needs an explanation.
- For a short list use `PickRow` with `presentation="dropdown"`; it opens at the row even on a phone.
  Use `ModelPicker` with `variant="rows"` for model search and thinking. The long model list alone needs a
  sheet on a phone. For folders use `LocationPicker` with `look="row"`: Browse stays in its command menu.
  Picking calls `onChange` and closes the menu; cancel returns to the same page or drawer without writing.
- For fields that must agree, validate and save one draft. Keep Save visible and disabled until dirty, submit the
  same form on Enter in a single-line field, and keep refused edits for retry. A multiline editor keeps Enter for
  line breaks. A short explanation can expand inline. Give an action a button, a destination a link, and a task
  needing its own space a `RowSheet`. On close, check that focus returns to a usable control in the parent.

See: target [§20 "A place's Settings"](target-api.md#a-places-settings), [apps.md "Settings
screens"](apps.md#settings-screens).

### I want my workspace kind's rows to look different in the rail

A contribution to the coding app's registries (this recipe and the two after it) needs the coding plugin installed:
on a Pi without it, it is reported (`registry_undeclared`) and ignored.

The coding rail draws a row's icon, its line (its end's words: a count, a time) and its mark (a status) from
`CodingRailRows` (`/v1/web/coding`), one entry per kind, the first in plugin order winning a kind; without one, the
kind's own icon, no line and no mark.

```tsx
// rc-team/coding.tsx
export const TEAM_ROWS: CodingRailRow = { kind: Team.name, icon: () => <GroupIcon />, line: TeamLine };
// rc-team/web.tsx
	self.contribute(CodingRailRows, [TEAM_ROWS]);
```

- `icon`, `line` and `mark` get `{ row }` (a `RailRow`: a workspace, or in the things view a thing); a thing kind's
  entry styles its rows in the things view.
- `mark` draws at the row's end in the line's place while it draws something (the line then stays for assistive
  technology alone), so the marks and lines of a level all end at one edge; no box is kept where it draws nothing. A
  kind with a mark has no lead: its rows start with their name, as a
  session's do; only a row that folds (a present place) keeps its fold as its lead.
- A line that holds something holds per row while the row shows, for the rail's whole life: draw it from the row's own
  facts (a session's time is the coding plugin's own entry; the teams' line says "On the way" for a team the reader is
  only on the path through), never from a hold per row (a team's whole children list, to count it).

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("The coding app's own registries").

### I want a menu item on the coding rail's rows

Contribute your item to `CodingRailActions` (`/v1/web/coding`). It shows on every row of the sidebar, and in the ⋯ of
a thing's row in a place's Settings, unless you limit it with `appliesTo`. For a kind's own items, use `actions` in its `CodingRailRows` entry.

Set `order` to place your item among the base items. The usual slots are 70-89. A tie puts your item after the
base item. The roles rules decide which base items appear. Their slots are Pin or Unpin (sessions) 2, Open in 10,
New 20, Rename 30, Move 40, Disable here 45, Share 60 and Settings 65, so at 70-89 your item follows Share and
Settings, as in a tab's menu. Archive and Delete… always come last, apart from the other items because neither can be undone.

On a desktop, open the row's menu with a right click, ⋯ or Shift+F10 on a focused row. On a phone, use ⋯ only.

```tsx
// rc-team/coding.tsx
export const OPEN_BOARD: RailAction = {
	id: teamPlugin.id("open-board"),
	title: messages.message("openBoard"),
	order: 70,
	appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Team.name,
	run: async (row, _ctx, links) =>
		links.open({ kind: "workspace", workspace: row.workspace }, { kind: "view", view: BoardView }),
};
// rc-team/web.tsx
	self.contribute(CodingRailActions, [OPEN_BOARD]);
```

- `run` gets the row, a context and `links`, the rail's `useLinks().open` (`run` is no component: no hook of its own);
  a refusal it throws shows above the menu's items, the menu staying open.
- The menu's ticks are read when it opens: an item of yours checks its own (a call refused says so).
- An item on what is open in a tab, not on a rail row: [a tab's menu](#i-want-my-item-in-a-tabs-menu).

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("The rail").

### I want my item in a tab's menu

Every tab has a menu of its own: on a desktop by a right click on the tab, and under ⋯ beside the pane's "+" for the
tab that pane shows, below its name; on a phone by the ⋯ of its row in the sheet of tabs.
A thing or a place shown by itself, in no session's tab, has the same menu under a ⋯ in the title bar.
Contribute to `TabMenuActions` (`/v1/web/layout`) to have an item there, above Close. Its shape is a rail item's, but it
gets the tab:

```ts
// rc-pad/tab-item.ts
export const OPEN_ALONE: TabMenuAction = {
	id: padPlugin.id("open-alone"),
	title: messages.message("openAlone"),
	order: 50,
	icon: OpenInFullIcon,
	appliesTo: (tab) => tab.kind === "thing" && tab.thingKind === PadKind.name,
	run: async (tab, _ctx, links) => {
		if (tab.kind === "thing") links.open(tab.target, { kind: "view", view: PadView });
	},
};
```
```tsx
// rc-pad/web.tsx
import { TabMenuActions } from "@earendil-works/pi-roam/v1/web/layout";
import { OPEN_ALONE } from "./tab-item.ts";

	self.contribute(TabMenuActions, [OPEN_ALONE]);
```

- `tab` says what the tab shows (`TabShows`), by its `kind`: a `thing` (`target`, `thingKind`), a `workspace` (`target`,
  `workspaceKind`; a session's Chat is its session), or a plugin's side view, a `part` (no `target`; below). Its `host`
  is the session it is open in, `{ kind: "session", session }`, or another host's workspace. For any thing or place
  alike: `appliesTo: (tab) => tab.target !== undefined`.
- It is the tab whose menu is open, often not the one in use. Never ask the address which one is meant.
- More kinds of `tab` and of `host` may come. Test for the ones you take, as above; where you switch on `kind`, give a
  `default` that does nothing, so a new kind is none of yours.
- `order` is among the items of all plugins; the coding app's own, Share… (1) and Settings (2), come first. Ties come in
  plugin order. `appliesTo` runs while the page draws: answer from
  `tab` alone. One that throws is reported once and its item isn't offered. An item that doesn't apply isn't there, and
  a tab showing a thing the reader can't see has none.
- `run` is called in the press itself, so what a browser allows only in a press (its install prompt) works as its first
  call. Done, the menu closes; a refusal it throws shows above the items, the menu staying open.

**An item for an open file, or another side view.** `part` names the view, by its token's `part`; `piece` is what it has
open, the segments of its address, decoded already. An open file is a tab of `FilePane` (`FilesPane` is the tree beside
it), its piece the machine, then the path, which `segmentsPath` (`/v1`) puts together again, on Windows too: don't join
the segments yourself, a `\` or `%` in a name is still written `%5C` or `%25` in them.

```ts
import { segmentsPath } from "@earendil-works/pi-roam/v1";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";

  appliesTo: (tab) => tab.kind === "part" && tab.part === FilePane.part,
  run: async (tab, ctx) => {
    if (tab.kind !== "part") return;
    const [machine, ...names] = tab.piece; // ["01a2…", "home", "ann", "notes.md"]
    const path = segmentsPath(names);      // "/home/ann/notes.md"; undefined: no full path
    if (machine === undefined || path === undefined) return;
    // … tab.host is the session it is open in
  },
```

**An item that calls your own thing.** `run` is no component: it has no hook and gets no host. A page hold, which is
there on every page, keeps the page's host for it; `run` then gets the thing, calls it with the `ctx` it is given, and
lets it go. What it throws people read in the menu: give it a message of your catalog, or they read the error's English.
(Page code calls only through `useAction`, [page.md](page.md) says; an item's `run` is the exception, as a rail item's:
the menu runs it through its own, which is where `ctx` comes from.)

```ts
// rc-tally/tab-item.ts
let page: Host | undefined;

/** The page hold keeping it; draws nothing. */
export function TallyPageHost() {
	const host = useHost();
	useLayoutEffect(() => {
		page = host;
		return () => {
			page = undefined;
		};
	}, [host]);
	return null;
}

export const COUNT_ONE: TabMenuAction = {
	id: tallyPlugin.id("count-one"),
	title: messages.message("countOne"),
	order: 50,
	appliesTo: (tab) => tab.kind === "thing" && tab.thingKind === TallyKind.name,
	run: async (tab, ctx) => {
		if (tab.kind !== "thing" || page === undefined) return;
		const { workspace, thing } = tab.target;
		const tally = await page.get(TallyKind.contract, { workspace, thing }, ctx);
		try {
			const write = withTicks(tally, "write");
			if (write === undefined)
				throw forbidden(`tally: no Count on ${thing}`, { message: messages.message("readOnly") });
			await write.add({ by: 1 }, ctx);
		} finally {
			tally.release();
		}
	},
};
```
```tsx
// rc-tally/web.tsx
	self.contribute(TabMenuActions, [COUNT_ONE]);
	pageHold(self, TallyPageHost);
```

**A sheet of your own** opens once the menu has closed, so that two never lie on each other: let `run` end and open it
right after. It lives in a page hold too:

```tsx
  run: async (tab) => {
    setTimeout(() => window.dispatchEvent(new CustomEvent("acme.install.open", { detail: tab.target })));
  },
```

**On an older Pi Roam too.** 1.12.0 has no `TabMenuActions`, and builds your plugin with its own files, whatever version you
develop with: importing a name that isn't there fails the whole page part. The peer range `"^1.13.0"` says so, and such a
Pi neither installs your plugin nor updates to that version. To run on 1.12.0 too, leave the range at `"^1.12.0"`, import the
module and look: a missing name is `undefined` then, nothing is contributed and nothing reported. Types may be imported as
always. Everything else this recipe uses is in 1.12.0 (`FilePane`, `segmentsPath`, `pageHold`, `useHost`, `withTicks`,
`forbidden`). Test with both versions.

```tsx
import * as layout from "@earendil-works/pi-roam/v1/web/layout";

if (layout.TabMenuActions !== undefined) self.contribute(layout.TabMenuActions, [OPEN_ALONE]);
```

**You place `PaneLayout` in an app of your own?** Say what each pane shows (`Pane.shows`), and its tabs get every
plugin's items; without it they have none.

Test: `docs/recipes/rc-pad/test/tab-item.test.tsx`, `docs/recipes/rc-tally/test/tab-item.test.tsx`; the menus, `apps/roam/plugins/layout/test/tab-menu.test.tsx`; a
plugin's sheet after one, `apps/roam/test/plugins/tab-menu/web.tsx`. See: target
[§21](target-api.md#the-pane-grid) ("The pane grid").

### I want my own group in the coding rail

Contribute your group to `CodingRailSections` (`/v1/web/coding`) at `slot: "body"`, named by its `part` and drawn by its
`component`. The rail draws groups by `order`. The coding plugin gives Pinned order 10, Places (the tree) order 50 and
Archive order 90. Set `order` to put your group above, between or below them.

The rail draws `title` above your group even when the group draws nothing. If your group can be empty, omit `title`
and draw the label yourself, as Pinned does. Draw nothing while the group is empty.

```tsx
// rc-team/coding.tsx
/** The teams right below the root, each a rail row (the rail's own rows of its root's level, its full paths). */
function TeamsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const level = model.source.useLevel(root, model.rootPath);
	switch (level.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <Unavailable why={level.why} />;
		case "failed":
			return <ErrorLine text={level.error} />;
		case "ready":
			return model
				.level(level.value)
				.places.filter((row) => row.kind === "workspace" && row.workspaceKind === Team.name)
				.map((row) => <RailRowView key={row.workspace} model={model} row={row} />);
	}
}
export const TEAMS_SECTION: CodingRailSection = {
	slot: "body",
	part: teamPlugin.id("teams"),
	title: messages.message("teams"),
	order: 20,
	component: TeamsSection,
};
// rc-team/web.tsx
	self.contribute(CodingRailSections, [TEAMS_SECTION]);
// rc-team/unavailable.tsx
/** An unavailable answer: `why` where the host gave it, else the base's Not available. */
export function Unavailable({ why }: { readonly why: string | undefined }) {
	return why === undefined ? <NotAvailable /> : <Text>{why}</Text>;
}
```

- The section holds what it draws: the rail stays mounted for the app's life (a phone's drawer keeps it while closed),
  so its hold stays and a drawer reopened sends nothing. `model.source.useLevel(root, model.rootPath)` holds the root's
  level as the rail's own tree does (one reference for both) and answers its states: draw nothing while it loads, a
  refusal's words where the host gave some, else the base's `NotAvailable` (the words every host draws for unavailable),
  a failure's line (`ErrorLine`), so a failure never looks like no teams. The plugin says unavailable in one small
  component of its own (`Unavailable`), which its board, overview, sessions view and team rows draw too.
- `model.level(held)` gives all the level's rows, each with its path from Pi. Unchanged rows keep the same objects.
  Pass each row and the model to `RailRowView` for the row's look, link (including Opens with) and menu.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("The coding app's own registries", "The rail"),
[apps.md "The rail's extension points"](apps.md#the-rails-extension-points).

---

## Making things

### I want to make a workspace and things in it from server code

Server code is trusted: `makeWorkspace(things, Kind, { workspace, name, input, by }, ctx)` makes a workspace right
below one, `makeThing(things, Kind, ...)` a thing in any workspace, both typed by the kind's input; `things.pi()` is
Pi's id. `by` names whom it is for: a person (its maker: Admin of what is made) or the plugin (an automated source,
cleaned up with it). Such code lives in a
plugin's server facet (`server.ts`, or a file it imports): an object's method or a hook calls it with `Things` from
`ctx.get(Things, {})`; here a test calls it as the server, on a real server ([against a real
server](#i-want-to-test-against-a-real-server-with-a-model); commands: [`testing.md`](testing.md) "Commands").

```ts
// rc-ops/setup.ts
import { type Context, type FolderPath, type PersonId, type Reference, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, type Things } from "@earendil-works/pi-roam/v1/server";

/** Makes the project "Home" below Pi for person `owner`, working in `folder`, with the document "Groceries"; their ids. */
export async function setUpHome(
  things: Reference<typeof Things>,
  { owner, folder }: { owner: PersonId; folder: FolderPath },
  ctx: Context,
): Promise<{ readonly home: WorkspaceId; readonly document: DocumentId }> {
  const pi = await things.pi({}, ctx);
  const by = { kind: "person", person: owner } as const; // made for them: their maker's row makes them its Admin
  const input = { folder }; // the project's sessions start there, on this device
  const { workspace: home } = await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by }, ctx);
  const { thing: document } = await makeThing(
    things,
    DocumentKind,
    { workspace: home, name: "Groceries", input: {}, by },
    ctx,
  );
  return { home, document };
}
```

- The make runs the kind's `making` and checks the input against the kind's schema, as any make. `Project` is the
  coding plugin's workspace kind (`/v1/coding`; its `making` adds the project's fixed "Session defaults"): Pi Roam has
  no generic one, so a place to hold things is some plugin's kind, yours ([a workspace kind](#i-want-a-workspace-kind))
  or a built-in's through its `/v1/<plugin>` contract. Another repository's kind comes through its package
  (`@acme/team/contract`, [`plugins.md`](plugins.md) §1), never a path into its folder.
- Server code has no "current workspace": the parent's id is your plugin's (a setting, a hook's argument).
- Server code is no party: it makes and reads (`answerOf`, `archivedOf`), and deletes, renames and names a thing it
  keeps in step with the world outside wherever it lives (`remove`, `rename`, `nameOf`; `owner` for a make by the
  machine's owner). People give roles, move and archive through their own `Workspace` reference over their link, as
  the recipes below drive them.

```ts
// rc-ops/test/ops.test.ts
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";

/** Runs `fn` as trusted server code. */
function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
  return t.host.root(fn, context);
}
```
```ts
// rc-ops/test/ops.test.ts
/** Runs `fn` as `who`, over a link signed in as them: what their page or a script of theirs does. */
async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
  return (await t.client(who, context)).root(fn, context);
}
```
```ts
// rc-ops/test/ops.test.ts
import { callerKey, Things } from "@earendil-works/pi-roam/v1/server";

/** The ticks a principal (its `callerKey`) has on `thing` in `workspace` now; none: not let in. */
function ticksOf(workspace: WorkspaceId, thing: ThingOrWorkspaceId, callerKey: CallerKey): Promise<readonly string[] | undefined> {
  return asServer(
    async (ctx) => (await (await ctx.get(Things, {})).answerOf({ workspace, thing, callerKey }, ctx))?.ticks,
  );
}
```

See: target [§8 `makes` and `make`](target-api.md#makes-and-make); the test's setup in
[against a real server](#i-want-to-test-against-a-real-server-with-a-model).

### I want to make a thing from the page

On the page a person makes as themselves: `useMakeIn()` answers `makeIn(workspace, Kind, { name, input }, ctx)`, the
same checks as the add dialog. Offer it only while the workspace's `makes` offers the kind.

```tsx
// rc-team/new-document.tsx
import { mayMake, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";

/** What the button reads of the workspace: what the reader may make there. */
const MAKES = ["makes"] as const;

export function NewDocument({ workspace }: { readonly workspace: WorkspaceId }) {
  const hold = useWorkspace(workspace, MAKES);
  if (hold.kind !== "ready" || !mayMake(hold.held.data.makes, DocumentKind)) return null;
  // The sheet's owner is mounted only while the make is offered: losing it unmounts the owner, and its open sheet
  // leaves its history entry with it.
  return <NewDocumentSheet workspace={workspace} />;
}
```

- `mayMake(makes, Kind)` decides the button; the commit checks again.
- The sheet's Make runs `makeIn` through `useAction`, then moves to the new document with `useLinks().open({ kind:
  "thing", workspace, thing })`: the page navigates, a host showing targets in its own parts shows it its way.
- The form is a component inside the open sheet: each opening starts with no name and no old refusal, and a make that
  answers after its sheet closed (Back) checks it is still shown before it moves or closes anything, so it never acts
  on a sheet opened since. The make itself commits either way (test: `rc-team/test/team-page.test.tsx`, "New
  document").
- A workspace kind is made with the parent's `Workspace.makeWorkspace({ kind, name, input })`; what it starts with is
  its kind's `making`'s.
- The built-in "+ New" is the add sheet, `AddThing { workspace, kind?, start?, opens?, onAdded, onClose }` (`opens`:
  what it made opens; `start: { kind, overrides? }` opens on one kind's make form): Recommended here first
  (`Recommended`), then everything `makes` offers (in a session the configuration kinds, `thingPage`'s `configuration:
  true`, folded under "Configuration": `workspacePage`'s `configuration`). A button of yours opens it; a place's
  Settings face has + New here.

See: target [§8](target-api.md#makes-and-make), [§18](target-api.md#18-reusing-built-ins).

---

## People and roles

### I want to give a person a role, invite, and remove them

Share (Admin) on a workspace gives `setRole`, `setRoleExtra`, `unsetRole`, `setPrivate`, `invite`, `revokeInvite`,
`makeGroup` and `removeGroup` (a group the caller manages) on its `Workspace`: a party (a person, a group, or one
session's agents) given a rung here or on one thing here (its plugin roles kept; `"none"` takes them out here and
below, its plugin roles with it), a plugin role turned on or off (`setRoleExtra`), its row removed ("Use inherited"), and an invite link giving a
rung, whose secret is only in its fragment. Hold the workspace as the person doing it and narrow
by the tick.

```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INVITE_PATH, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";

describe("people", () => {
  const ANN = () => ({ kind: "person", person: ann.person }) as const;

  it("gives Ann a role in Home, and removes it", async () => {
    await as(owner, async (ctx) => {
      const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
      await share.setRole({ party: ANN(), role: "editor" }, ctx);
    });
    assert.deepEqual(await ticksOf(home, document, callerKey(ann)), ["read", "write"]);
    await as(owner, async (ctx) => {
      const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
      await share.unsetRole({ party: ANN() }, ctx);
    });
    assert.equal(await ticksOf(home, document, callerKey(ann)), undefined);
  });

  it("gives Ann a role on the document alone", async () => {
    await as(owner, async (ctx) => {
      const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
      await share.setRole({ party: ANN(), role: "viewer", thing: document }, ctx);
    });
    assert.deepEqual(await ticksOf(home, document, callerKey(ann)), ["read"]);
  });

  it("invites by a link whose secret is only in its fragment", async () => {
    const { url } = await as(owner, async (ctx) => {
      const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
      return share.invite({ note: "for Bo", role: "editor", uses: 1 }, ctx);
    });
    assert.match(url, new RegExp(`^${INVITE_PATH}#.+`)); // the sign-in plugin's invite page
  });
});
```

- `setRole` takes a party the picker offers the caller (`usePicker`); one it doesn't offer is refused, so are a group
  a workspace manages outside its subtree and an owner's own row at Pi. A role on a thing needs Admin on it as seen
  from here too.
- Who wins: a party's own nearest row decides over group rows farther up; a nearer group row only raises; its own
  None takes them out here and below; an Admin row from above passes None and Private (target §11).
- A row for a session's agents outside their session makes that session Private in the same commit.
- Links expire (7 days by default, at most 90); `uses` is a count or `"unlimited"`; `inviteLink({ invite })` answers an
  open link's address again (`null` for one made before links were kept); `revokeInvite({ invite, removePeople })`
  ends one (its people's rows too with `removePeople`). `note` names the link for its Admins ("for Bo"); the newcomer
  types their own name on the link's page, which offers the note for a one-use link.

See: target [§10](target-api.md#10-people-persons-groups-invites), [§11](target-api.md#11-roles-who-may).

### I want an invite button

On the page, `Workspace.invite({ target?, role, uses?, expires?, note?, group? })` answers the link's path (its secret
after `#`) and the page adds its origin. It is given by Share, so `useWorkspace(workspace, [])`'s `held.can.share`
decides whether to draw anything (`undefined` without Share; a new object when the grant changes), and
`useAction(held)` runs the invite.

The button, nothing without Share: `rc-team/invite-button.tsx` (pending while the link is made, so a second press makes
no second link; a refusal on its `ErrorLine`). Test: `rc-team/test/team-page.test.tsx`, "Invite".

- An invite gives a rung (Viewer, Participant, Editor or Admin; an Admin link of more than one use makes everyone who
  opens it an Admin here: share it with care); a guest is a person with a role, nothing more.
- `Invite { workspace, thing?, note?, onClose }` is the built-in sheet (a link to the place or to `thing`: name, rung,
  and under Options uses, expiry, group); `useInviteLinks(workspace)` lists the open links (for Admins there), as the
  built-in `Share` does with Show link and Revoke.

See: target [§10](target-api.md#10-people-persons-groups-invites).

### I want a role on one thing

`setRole({ party, role, thing })` gives a party a rung on one thing living or coming down here: an invite to one
thing, never capped by where it is opened; on a thing from above, its rows count where it lives, and a place below
gives at most Participant (target §11, "A thing from above"). `role: "none"` on a thing takes the party out of it from
every side, through a place below too; an Admin row from above still passes it. The share list of the thing
(`usePeople(workspace, { thing })`, `ShareList`) shows who has which rung on it and where that comes from. An invite
link to the thing opens it where it lives, its path inert crumbs for a newcomer with no other role.

Test: `rc-ops/test/ops.test.ts`, "gives Ann a role on the document alone".

See: target [§11](target-api.md#11-roles-who-may).

### I want a view of a person or a group

The things plugin's `pi.things.person` and `pi.things.group` are the default pages of
persons and groups. A plugin adds another view of them with `personView` or `groupView`: the first in plugin order
(a plugin before the things plugin by name comes first) is the one a person's or group's address opens, any other by
`?view=<id>`.

```tsx
// rc-team/web.tsx
import { personView } from "@earendil-works/pi-roam/v1/web";
import { Badge } from "./badge.tsx";
import { BadgeView } from "./contract.ts";
import { messages } from "./messages.ts";

  personView(self, { id: BadgeView, title: messages.message("badge"), component: Badge });
```

- A person's view gets them where `Locate` placed them among the place's people (`located`: their row, `through`, the
  path), and a group's view the group's row there or the group at its home; the host draws loading, Not available
  (also a person or group placed nowhere among the place's people) and failed. The badge (`rc-team/badge.tsx`) shows
  `located.row.name`; one present only through a group is located through it (`located.through`).
- `usePerson(person, read)` is the person's own object (`info`, `groups`, `renamePerson`) for themself and the owners;
  hold it only for them (`useMe()`), as `PersonDetails` does.

See: target [§10](target-api.md#10-people-persons-groups-invites).

### I want a share form of my own

`usePeople(workspace, { thing? })` is the share list without its look (`ShareList`: one row per party with a role
there, its rung, where its row sits, who set it, what it would have without its row here); `Workspace.setRole` and
`unsetRole` change a row.

The switches: `rc-team/write-switches.tsx` (a Participant row on the document for each person listed, or none). A
switch changes only the row it writes: where Write comes from elsewhere (a role from above, a higher row of their own
there) it shows on and is disabled, never an off that changes nothing or takes Edit with it (`switchOf`); one change at
a time (`action.pending`), a refusal on its `ErrorLine`.

- Draw what the row says (`role`, `from`, `set`, `rowHere`, `by`): the server computes it by the World's rules, so a
  form never works out roles itself. `by` is who set the deciding row (`ShareSetter`), or for a row an invite link wrote
  `{ kind: "link", maker }`; `set` the rung that row was set to (above `role` where a thing from above caps it). What a
  party would have without its own row (`PartyInherited`) and who Private would stop (`usePrivatePreview`) are objects
  of their own, held only where a sheet shows them.
- Offer a role on a thing only where its row says `shares` (the reader's per-thing Share, as the write checks).
- `<Share workspace thing? />` is the built-in one with role menus, Why?, Add access for one recipient, Share by link
  (Create link, the open links), and Private.

Test: `rc-team/test/team-page.test.tsx`, "the may write switch".

See: target [§11](target-api.md#11-roles-who-may), [§14](target-api.md#14-lists-and-locate).

### I want an object only owners hold

An object outside the things layer that only owners may hold declares `admission: obj({})` and is served with
`{ admit: admitOwner }`: admitted while the caller has the owner flag, live; every other person, guest, agent and the
server are denied.

```ts
// rc-team/team-settings.ts
import { bool, method, obj, Server } from "@earendil-works/pi-roam/v1";
import { teamPlugin } from "./plugin.ts";

export const TeamSettings = teamPlugin.remote("settings", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: { quietByDefault: bool() },
  methods: { setQuietByDefault: method(obj({ quiet: bool() })) },
});
```
```ts
// rc-team/team-settings.ts
import { admitOwner } from "@earendil-works/pi-roam/v1/server";

    { admit: admitOwner },
```

- No check of who calls inside the factory: admission already decided.
- Server code that needs the setting reads it where it is kept, the store (the team kind's `making` above reads
  `TeamStore`'s `quietByDefault`), never through the owners' object, which admits owners only.
- An install-wide setting everyone reads but owners write is a tick instead (`DefaultApp`'s `set`).

Test: `rc-team/test/server.test.ts`, "the owners' team settings".

See: target [§10 "Owner-only objects"](target-api.md#10-people-persons-groups-invites).

### I want to check a caller's ticks from server code

A kind's method never checks access to its own thing again: what isn't granted isn't on the object. A method that
names another thing (Files names a machine; here, a meter copying another's level) holds that thing as the caller
(the call's `ctx`): its own kind admits them, and what they may read there is what the hold gives. Through an
interface it reads any implementing kind's member, never its own store's copy. To check without holding, read the
caller's answer there: `givesTo(self, workspace, caller)` live, declared in the factory, or `things.answerOf(...)` once.

```ts
// rc-gauge/server.ts
import { forbidden, isChordError } from "@earendil-works/pi-roam/v1";
import { thingAs } from "@earendil-works/pi-roam/v1/server";
import { type MeterId, Meter } from "./contract.ts";
import { messages } from "./messages.ts";
import { GaugeStore } from "./store.ts";

    implement: ({ thing, workspace, self }) => {
      const store = self.get(GaugeStore, {});
      const asMeter = thingAs(self, Meter); // in the factory: the registries are its dependencies
      return {
        // …
        // A method naming another thing holds it as the caller (`ctx`), through the interface: its own kind admits
        // them and serves its level, whatever kind it is. Its own thing needs no check.
        copyFrom: async ({ meter }, ctx) => {
          const other = await asMeter({ workspace, thing: meter }, ctx).catch((error: unknown) => {
            throw isChordError(error, "forbidden") ? mayNotRead(meter) : error;
          });
          try {
            const level = other.level?.value; // undefined without Read there
            if (level === undefined) throw mayNotRead(meter);
            return await store.setLevel({ meter: thing, level }, ctx);
          } finally {
            other.release();
          }
        },
      };
    },

/** The refusal of a meter the caller may not read: English for logs and agents, a message for people. */
function mayNotRead(meter: MeterId) {
  return forbidden(`gauge: you may not read ${meter}`, { message: messages.message("mayNotRead") });
}
```

- A stream that must end when the caller loses a tick holds `abortWhenLost(ref, member, controller, ctx)`.
- Server code of other plugins reads ticks, never writes them: roles are written by `setRole` (Share).
- The refusal says it for both: English for logs and agents, a message for people.

Test: `rc-gauge/test/server.test.ts`, "a method naming another thing" (a meter of another kind too).


See: target [§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§11](target-api.md#11-roles-who-may).

---

## Moving and archiving

### I want to move or remove a thing

Every thing lives in one place. Move on a workspace gives `moveThing` (from another workspace where it lives, in one
commit) and `removeThing` (removing is deleting: its kind's `deleted` runs).

```ts
// rc-ops/test/ops.test.ts
import { it } from "node:test";
import { Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { callerKey } from "@earendil-works/pi-roam/v1/server";

  it("moves a thing below in one commit, and deletes it", async () => {
    const { thing: list } = await as(owner, async (ctx) => {
      const make = withTicks(await ctx.get(Workspace, { workspace: home }), "make")!;
      return make.makeThing({ kind: DocumentKind.name, name: "To do", input: {} }, ctx);
    });
    await as(owner, async (ctx) => {
      const move = withTicks(await ctx.get(Workspace, { workspace: work }), "move")!; // Move here and at `from`
      await move.moveThing({ thing: list, from: home }, ctx); // gone from Home, living in Work
      await move.removeThing({ thing: list }, ctx); // removing is deleting: every thing lives in one place
    });
    assert.equal(await ticksOf(work, list, callerKey(owner)), undefined);
  });
```

- A move needs Move here and at `from`, Share's check on the thing at `from` (Share there and Admin on it: a move
  changes who gets it), the thing not hidden on the way and
  not fixed, and one thing of an `override` kind a place; a fixed thing is never removed or moved (`fixedStays`).
- What comes from above is hidden here, not removed (`hideThing`, Hide); a thing of an `override` kind is never
  hidden (make one here instead), but in a quiet place (`showsThings: false`) one may be shown again.
- A workspace is no thing: it moves with `moveWorkspace` (next recipe).

See: target [§8](target-api.md#8-workspaces-and-their-workspace-kinds).

### I want people to move a workspace

A workspace moves with everything below it in one commit: `moveWorkspace({ workspace, to })` on its parent's
`Workspace`, with Move there and at `to` and Share in the workspace (a move changes who gets it); `MovePreview { parent, workspace, to }` (held, live, nothing written) says
first what stops coming down. Ids, places, role rows and transcripts stay. On the page, `MoveDialog` picks a destination, shows the report and
moves; a row's Move to opens it, on a desktop and a phone alike.

```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { MovePreview, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";

  it("moves Work under another workspace, after a report of what stops coming down", async () => {
    const away = await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: owner.person } as const;
      const pi = await things.pi({}, ctx);
      return (await makeWorkspace(things, Project, { workspace: pi, name: "Away", input: { folder }, by }, ctx)).workspace;
    });
    const parent = await as(owner, async (ctx) => {
      // The report, live while held (Move on the parent); nothing written.
      const preview = await ctx.get(MovePreview, { parent: home, workspace: work, to: away });
      // What comes down from Home now and won't below Away: the document and the model provider.
      assert.deepEqual(preview.report.value.things.map(({ name }) => name).sort(), ["Faux", "Groceries"]);
      const move = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!; // Move on the parent, and at `to`
      await move.moveWorkspace({ workspace: work, to: away }, ctx); // one commit, with everything below it
      const info = (await ctx.get(Workspace, { workspace: work })).info.value;
      return info.present ? info.parent : undefined;
    });
    assert.equal(parent, away);
  });
```
```tsx
// rc-team/team-rows.tsx
import { Button, Stack } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, MoveDialog, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** The workspaces right below `team`, each with its Move to. */
export function TeamRows({ team }: { readonly team: WorkspaceId }) {
  const hold = useWorkspace(team, CHILDREN);
  const { t } = useMessages(messages);
  // Move to's dialog is the list's, not the row's: the row leaves when the move commits, and a step after it that
  // fails must still show its refusal.
  const [moving, setMoving] = useState<ChildRow | undefined>(undefined);
  switch (hold.kind) {
    case "loading":
      return null;
    case "unavailable":
      return <Unavailable why={hold.why} />;
    case "failed":
      return <ErrorLine text={hold.error} />;
    case "ready":
      return (
        <Stack gap="xSmall">
          {moving === undefined ? null : (
            <MoveDialog
              kind={moving.kind}
              moving="workspace"
              onClose={() => setMoving(undefined)}
              parent={team}
              workspace={moving.workspace}
            />
          )}
          {hold.held.data.children.rows.map((row) => (
            <span key={row.workspace}>
              {row.name}
              {hold.held.can.move === undefined ? null : (
                <Button onClick={() => setMoving(row)}>{t("moveTo")}</Button>
              )}
            </span>
          ))}
        </Stack>
      );
  }
}

/** What the list reads of the team: its children, whole and live. */
const CHILDREN = ["children"] as const;
```

- A row's Move to shows only where the reader has Move on the team (the move is the parent's method); the dialog
  offers only the destinations the reader may move to (Move there, a kind holding workspaces, never the workspace
  itself or below it), reading Move there once one is chosen: the rows hold nothing of their own.
- The report names what the caller may see and counts the rest, with each plugin's stored choices naming a lost
  thing (`ThingReferences`); stored choices aren't rewritten (a location there reads as unavailable).
- An open page follows the new path in place; a cold link to the old path is Not available.

See: target [§8 "Moving a workspace"](target-api.md#moving-a-workspace).

### I want a line of my own in the Move dialog

A workspace kind's plugin adds a step to moves of its workspaces with `moveOption` (`/v1/web`): asked before the move,
its `offer` answers a line with a checkbox and a step run after the move, or nothing, on or off at first as its
`byDefault` says.

```ts
// rc-team/move-board.ts
import {
  type Context,
  forbidden,
  type Host,
  type PiRoamPrincipal,
  Workspace,
  type WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MoveOption } from "@earendil-works/pi-roam/v1/web";
import { BoardView, Team } from "./contract.ts";
import { messages } from "./messages.ts";

export const opensOnBoard: MoveOption = {
  kinds: [Team.name],
  offer: async ({ workspace, host }, context) => {
    if (!(await mayRename(host, workspace, context))) return undefined;
    return {
      label: messages.message("opensOnBoard"),
      byDefault: false,
      run: async (ctx) => {
        const team = await host.get(Workspace, { workspace }, ctx);
        try {
          // Rename may be gone since the offer: the step then fails, saying so, never passes doing nothing.
          const rename = withTicks(team, "rename");
          if (rename === undefined) {
            throw forbidden(`team: no Rename on ${workspace} any more`, {
              message: messages.message("noRename"),
            });
          }
          await rename.setOpensWith({ opensWith: { kind: "view", view: BoardView } }, ctx);
        } finally {
          team.release();
        }
      },
    };
  },
};

/** Whether the person may rename `workspace` and set what it opens with (Rename there), read through `host` and let go. */
async function mayRename(host: Host<PiRoamPrincipal>, workspace: WorkspaceId, context: Context): Promise<boolean> {
  const there = await host.get(Workspace, { workspace }, context);
  try {
    return withTicks(there, "rename") !== undefined;
  } finally {
    there.release();
  }
}
```

- Offer only what the mover may do (here Rename on the team), so the line never promises a refused step; a step
  refused anyway shows its error, and the move stands. A tick read at the offer may be gone by the step: read it
  again there and fail with words, never `withTicks(...)?.call()`, which passes doing nothing.
- An offer is no component: it reads the ticks of a reference it gets for that one question (`host.get`, released at
  once) with `withTicks`, as server code does; a component reads them from its hold's `held.can`.
- The sessions plugin's (`plugins/sessions/follow-folder.ts`) offers a moved session its new place's folder; its
  browser test is `plugins/things/test/move-dialog.test.ts`.

Test: `rc-team/test/server.test.ts`, "the board line in a move's dialog".

See: target [§19](target-api.md#19-registries-and-extension-points-per-host) (`MoveOptions`).

### I want to archive a workspace and restore it

`archiveWorkspace({ workspace, archived })` on the parent's `Workspace`, given by Move there, archives a workspace right
below with everything in it, in one commit; `archived: false` restores exactly what that archive took. Server code
asks `Things.archivedOf({ workspaces })`.

```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";

  it("archives Work with everything in it, and restores it", async () => {
    const archive = (archived: boolean) =>
      as(owner, async (ctx) => {
        const move = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!; // Move on the parent
        return move.archiveWorkspace({ workspace: work, archived }, ctx);
      });
    const archivedNow = () =>
      asServer(
        async (ctx) => (await (await ctx.get(Things, {})).archivedOf({ workspaces: [work] }, ctx))[0]?.archived,
      );
    await archive(true);
    assert.equal(await archivedNow(), true);
    await archive(false);
    assert.equal(await archivedNow(), false);
  });
```

- Archived is unreadable until restored: every hold at or below it is denied, a new one refused as for a workspace
  that doesn't exist, and only the archive lists of the workspaces above it list it (`useArchived(workspace)` on the
  page: every archived workspace below that a restore brings back, newest first, each with its `parent`).
- No confirm: Restore undoes it. `removeWorkspace({ workspace })` removes it for good, and that is the one to confirm.
- An archive is refused while a make in the subtree hasn't run its `made` ("still being set up").
- A plugin keeping something per workspace or session learns of archives, restores and removals through
  `WorkspaceChanges`: "I want to clean up when a workspace goes away", below.

See: target [§8 "Archived workspaces"](target-api.md#archived-workspaces).

### I want to clean up when a workspace goes away

A plugin keeping something per workspace or session outside the things store (a session's browser profile, a cache
folder, a process) contributes a handler to `WorkspaceChanges` (`/v1/server`): every commit that archives, restores or
removes workspaces queues its change for the handler, told after the commit with each workspace's kind (a session's
subtree too). What went while the plugin was off it reads at its start with `Things.archivedOf`. A kind's own rows need
none of this: they go in its `deleted` and `workspaceGone` hooks, a session's rows in `SessionRemoved` ("Rows of a
session or a person go with it", [plugins.md](plugins.md) §7).

```ts
// rc-scratch/server.ts
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { type Ctx, contribute, defineFacet, type PiRoamPrincipal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, WorkspaceChanges } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { scratchPlugin } from "./plugin.ts";

	contribute(host, scratchPlugin.id("cleanup"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const remove = (workspace: WorkspaceId) =>
			rm(join(rootOf(runtime.value.cacheDir), workspace), { recursive: true, force: true });
		// Contributed before the pass reads: a session going meanwhile is the handler's.
		self.contribute(WorkspaceChanges, {
			owner: scratchPlugin.name,
			changed: async ({ change, workspaces }) => {
				// Archived can come back: only what is made again goes. A restored session makes its folder at its next use.
				if (change === "restored") return;
				for (const { workspace, kind } of workspaces) if (kind === SessionWorkspace.name) await remove(workspace);
			},
		});
		// Once at each start; a pass that throws runs again after the backoff.
		self.onLive((ctx) => removeGone(rootOf(runtime.value.cacheDir), remove, ctx));
	});

/** The plugin's folder in cache directory `cacheDir`: one folder per session, named by its id. */
function rootOf(cacheDir: string): string {
	return join(cacheDir, "acme.scratch");
}

/**
 * Removes the folders in `root` of sessions archived or removed while the plugin was off: one read of all of them
 * (`archivedOf` leaves out an id of no workspace, a removed one).
 */
async function removeGone(
	root: string,
	remove: (workspace: WorkspaceId) => Promise<void>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	await mkdir(root, { recursive: true });
	// The folders this plugin named by their sessions' ids.
	const workspaces = (await readdir(root)) as WorkspaceId[];
	if (workspaces.length === 0) return;
	const standing = await (await ctx.get(Things, {})).archivedOf({ workspaces }, ctx);
	const live = new Set(standing.filter(({ archived }) => !archived).map(({ workspace }) => workspace));
	for (const workspace of workspaces) if (!live.has(workspace)) await remove(workspace);
}
```

- **Where it lives:** `ServerRuntime` (`/v1/server`) gives the Pi's folders: `cacheDir` for what can be made again
  (this scratch folder), `dataDir` for what a person would lose (a browser profile they signed in to). Name a folder by
  its workspace's id: a UUID, a safe file name.
- **What it is told:** `changed(change, ctx)`, `change` being `{ change, top, workspaces }`: `"archived"`,
  `"restored"` or `"removed"`, `top` the workspace the call named, `workspaces` each changed one with its `kind`
  (`SessionWorkspace.name` for a session), `top` first. An archive of a project names it and every live session in
  it; a removal tells each workspace as its sweep clears it, deepest first; more than 500 come in several changes.
  `ctx` is the server's, a scoped root of its own per call (what you get with it is released at the call's end): use
  it for `ctx.get`, and heed its abort.
- **In order, at least once, safe to repeat:** a handler gets its changes one at a time in commit order, after the
  commit. One that throws gets the same change again with backoff, each failure reported; changes queued while its
  plugin is off or the server down wait for it. A crash right after it answered tells it again. A change is told only
  for the workspaces it still holds for (an archive's not restored since, a restore's not archived again), so a late
  one never tells a state that's over.
- **Work outside Pi:** stop a process of the session's in the handler too; the session's own worker stops by itself.
- **`owner` is your plugin's declared name** (`<plugin>Plugin.name`): the queue is kept under it across restarts, so
  it must not change.
- **Off at the commit, nothing queued:** read what you keep with `Things.archivedOf` at your start (`self.onLive`: at
  every start of your plugin's server objects, a server start, an apply of your plugin, its switch turned on), after
  contributing the handler, so nothing falls between. `archivedOf` takes any number of ids and leaves out an id of no
  workspace (a removed one, a folder name that is none). Two races stay, each costing only something made again: a
  session restored between the read and the removal loses its folder; a folder made for a session whose make hasn't
  committed yet reads as none.
- **Archived is not removed:** a restore brings the session back as it was. Clear at `"archived"` only what can be
  made again; keep what a person would lose.
- **Its test**, on a `testServer` with your plugin: make the thing a session keeps, archive and remove the session
  (as server code, on the parent's `Workspace`: `archiveWorkspace`, `removeWorkspace`) and wait until it is gone; for
  the catch-up, make one for a session archived and one removed already, `t.restart`, and wait until both are gone
  while a live session's stays (`rc-scratch/test/server.test.ts`).

See: target [§8 "Telling plugins"](target-api.md#telling-plugins), [§19](target-api.md#19-registries-and-extension-points-per-host).

---

## Lists and rows

### I want a list of things in a view

`useThings(workspace, { kind?, from? })` lists the things living in a workspace or coming down to it that the reader is
let in on, whole and live, nearest last; the page sorts them by name to show them (`compareNames`). Every screen
asking the same list shares one. It lists that one workspace: for what is in the
sessions and projects below it too, see "I want every document in a project, with those of its sessions and the
projects below it".

```tsx
// rc-team/team-board.tsx
import { ButtonLink, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, type ThingListRow } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
  ErrorLine,
  SettingsIcon,
  useLinks,
  useMessages,
  useNarrowViewport,
  useThings,
  type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { memo, useMemo } from "react";
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewDocument } from "./new-document.tsx";
import styles from "./team-board.module.css";
import { Unavailable } from "./unavailable.tsx";

/** The board: the documents linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps) {
  const documents = useThings(workspace, { kind: DocumentKind });
  const narrow = useNarrowViewport();
  const links = useLinks();
  const { t } = useMessages(messages);
  // Sorted once per list: an unchanged row keeps its props (its row and its address, a string) and doesn't render.
  const rows = useMemo(() => (documents.kind === "ready" ? [...documents.rows].sort(compareNames) : []), [documents]);
  return (
    <Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
      <Stack direction="row" gap="small">
        <NewDocument workspace={workspace} />
        <InviteButton workspace={workspace} />
        <IconButton
          aria-label={t("settings")}
          data-team-settings=""
          onClick={() => links.open({ kind: "workspace", workspace }, { kind: "settings" })}
        >
          <SettingsIcon />
        </IconButton>
      </Stack>
      {documents.kind === "unavailable" ? (
        <Unavailable why={documents.why} />
      ) : documents.kind === "failed" ? (
        <ErrorLine text={documents.error} />
      ) : documents.kind === "loading" ? (
        <Text>{t("loading")}</Text>
      ) : (
        <div className={styles.grid}>
          {rows.map((row) => (
            <DocumentLink
              key={row.thing}
              row={row}
              href={links.href({ kind: "thing", workspace, thing: row.thing })}
            />
          ))}
        </div>
      )}
    </Stack>
  );
}

/** One document's link: rendered again only when its row or its address changes. */
const DocumentLink = memo(function DocumentLink({ row, href }: { readonly row: ThingListRow; readonly href: string }) {
  return (
    <ButtonLink data-team-document={row.thing} href={href}>
      {row.name}
    </ButtonLink>
  );
});
```

- `useManagedThings` adds bare rows (things the reader manages but isn't let in on: Move, Hide or Share on them
  there), each opening the thing's Settings; `useThings` never carries bare rows. A thing a reader can neither open
  nor manage is in no list of theirs.
- A row's `fixed`, `available` and `from` say what to offer: no Remove on a fixed thing, where it comes from with
  `<FromLabel from={row.from} />` (`null`: set here).
- `kind` takes a kind or an interface token; the hook sends its name.
- Every state of the list shows: "Loading…" while it loads, `Unavailable` where the reader may not hold it
  (`unavailable`: the host's words, else the base's Not available), the failure's words in an `ErrorLine` where its
  hold failed (`failed`: never as a refusal).
- The answer is one object per change of the list (page.md, "Identity"): the sort above runs once per change.
- Each document is a link (`useLinks().href(target)`): its address names the target's ids, reads nothing while the
  list renders, and opens in a new tab or copies as any link does; the page finds the path on arrival. Inside an app
  it stays in that app (the hub shows the document's view there); a `{ kind: "view", view }` destination would name
  the view outright and leave the app. The gear is a move (`useLinks().open(target, { kind: "settings" })`).

See: target [§14](target-api.md#14-lists-finding-things).

### I want every document in a project, with those of its sessions and the projects below it

`useThings` lists one workspace. A Selection lists rows across everything below one, live and a page at a time: a
plugin says in its contract which kinds, how deep, which of them and in what order, registers it on the server
(`serveSelections`) and shows it with `useSelection`. The server gives each reader the rows they may open and no other,
and keeps them so: a role given or taken, a move, an archive changes the list by itself. Here it is a view of teams; for
coding projects (a project may hold projects, there is no folder kind), name `Project` (`/v1/coding`) in the view's
`kinds`, or leave `kinds` out for every workspace.

```ts
// rc-team/contract.ts
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { teamPlugin } from "./plugin.ts";

/** Every document of a team (`acme.team.documents`), a view of teams. */
export const DocumentsView = teamPlugin.view("documents");

/** Every document of a workspace and of everything below it, sessions too, the newest first. */
export const TeamDocuments = teamPlugin.selection("documents", {
  kinds: [DocumentKind],
  depth: "everything",
  sort: [{ by: "madeAt", dir: "desc" }],
});
```
```ts
// rc-team/server.ts (shortened)
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { TeamDocuments, TeamSessions } from "./contract.ts";

export default defineFacet((host) => {
  serveSelections(host, [TeamSessions, TeamDocuments]);
});
```
```tsx
// rc-team/documents.tsx
import { Button, ButtonLink, Stack, Text } from "@earendil-works/elanor-react";
import type { SelectionRow, ThingId } from "@earendil-works/pi-roam/v1";
import {
  ErrorLine,
  useAction,
  useLinks,
  useMessages,
  useSelection,
  useTargetNames,
  type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { TeamDocuments } from "./contract.ts";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** Every document in `workspace` and below it. */
export function Documents({ workspace }: WorkspaceViewProps) {
  const documents = useSelection(TeamDocuments, { workspace });
  // The places' names, asked once for all the rows shown.
  const names = useTargetNames({
    workspaces: documents.kind === "ready" ? documents.rows.map(({ parent }) => parent) : [],
  });
  const links = useLinks();
  const action = useAction();
  const { t } = useMessages(messages);
  if (documents.kind === "loading") return <Text>{t("loading")}</Text>;
  if (documents.kind === "unavailable") return <Unavailable why={documents.why} />;
  if (documents.kind === "failed") return <ErrorLine text={documents.error} />;
  return (
    <Stack gap="xSmall" data-team-documents="">
      {documents.rows.length === 0 && <Text>{t("noDocuments")}</Text>}
      {documents.rows.map((row) => (
        <DocumentRow
          key={row.row}
          row={row}
          place={names.workspaces.get(row.parent)?.name}
          href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
        />
      ))}
      {documents.moreAfter && (
        <Button
          hierarchy="tertiary"
          pending={action.pending}
          onClick={() => action.run((ctx) => documents.more(ctx))}
        >
          {t("more")}
        </Button>
      )}
      <ErrorLine text={action.error} />
    </Stack>
  );
}

/** One document: a link to it, its place's name beside it once known. */
const DocumentRow = memo(function DocumentRow(props: {
  readonly row: SelectionRow<ThingId>;
  readonly place: string | undefined;
  readonly href: string;
}) {
  return (
    <Stack direction="row" gap="small">
      <ButtonLink hierarchy="tertiary" data-team-document={props.row.row} href={props.href}>
        {props.row.name}
      </ButtonLink>
      {props.place !== undefined && <Text>{props.place}</Text>}
    </Stack>
  );
});
```
```tsx
// rc-team/web.tsx (shortened)
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { workspaceView } from "@earendil-works/pi-roam/v1/web";
import { DocumentsView, Team } from "./contract.ts";
import { Documents } from "./documents.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  workspaceView(self, {
    id: DocumentsView,
    title: messages.message("documents"),
    component: Documents,
    kinds: [Team],
  });
});
```

- **`kinds`** takes kinds' tokens, of things and of workspaces (`SessionWorkspace`), `{ implementing: Interface }`, or
  `"all"`. **`depth`:** `"here"` is right in the workspace, `"below"` also in the workspaces below it but not inside
  sessions, `"everything"` inside sessions too.
- **`sort`** takes `madeAt`, `touchedAt`, a mark or a summary's field, then at most one of `name`, `kind` and `where` (by
  place). **`touchedAt` is not "last changed":** it is when the kind's own plugin last said a row was active
  (`setRowFacts`), and its making until then. Sessions say so; documents don't, so nothing sorts them by their last edit. A
  kind of your own does with one `setRowFacts(things, Kind, { row, touchedAt }, ctx)` after each change.
- **`where`** narrows it (`touchedWithin(ms)`, `marked(Mark, value)`, `unread(Mark, field)`, `attention(...)`, `anyOf`,
  `allOf`, from `/v1`). All of it is fixed in the contract: a page names a Selection and never sends one, so another
  filter is another Selection.
- **Who sees what is not yours to check.** Whoever is present in the workspace holds the list. It has the things their
  role gives them at least one tick of (`atLeast` in the kind's contract): a kind only Editors read is in no Viewer's list.
  A thing shared with them alone is in it, also from a place they aren't present in.
- **A row** has `row` (the thing's id), `name`, `kind`, `parent` (the workspace it is in), `touchedAt` (when a document
  was made, as above; there is no `madeAt` on it), `summary` and `marks`; it holds nothing of the thing's own data. Link
  it by its ids; never hold a thing per row.
- **Where each one is:** `useTargetNames`, asked once for all the rows, names the workspace a row is in and no path to it (a
  document's page has the path in its crumbs). It has a name for every row, also for a place the reader can't open:
  what they may open leads there. One is missing only while it loads.
- **How people get to it.** Registering a view offers it on the workspace; it opens where nothing else is asked for
  only if it comes first ("I want a view for a workspace"). Link it (`useLinks().href({ kind: "workspace", workspace },
  { kind: "view", view: DocumentsView })`); in the coding app, which draws a project itself, add a menu item to its rail:
  "I want a menu item on the coding rail's rows". A view asked for by its address has no app around it.
- The page asks for more with `documents.more(ctx)` while `documents.moreAfter`; there is no count of all of them.
- A session's agents hold no Selection. Server code does, and sees every row: `ctx.get(SelectionList, { screen,
  selection: TeamDocuments.name, workspace })`.

Tested as a reader holds it, on a real server and with `/v1/testing` alone, so in a plugin of any repository
(`rc-team/test/documents.test.ts`):

```ts
// rc-team/test/documents.test.ts (shortened)
const ann = await person(t, { name: "Ann", in: [acme], role: "viewer" }, context);
await t.host.root(
  async (ctx) => {
    const params = { screen: "test", selection: TeamDocuments.name, workspace: acme };
    const { list } = await ctx.get(SelectionList, params);
    (await list.watch(ctx)).start(async () => {});
    await until(list, ({ rows }) => rows.length === 2, within("the two she may open", ctx));
  },
  context,
  { principal: ann },
);
```

See: target [§14](target-api.md#14-lists-finding-things) ("Selections"); a list of sessions with their unread marks: "I want a
list that shows a mark it doesn't filter by".

### I want the workspaces below, or the reader's topmost ones

A workspace's hold has its level: `useWorkspace(workspace, ["children"])`'s `held.data.children`, the workspaces right
below that the reader is present in or on their way through (inert: a level that opens nothing), whole and live; the
hold reads it from its first answer ([`page.md`](page.md)).
`useWorkspace(PI_WORKSPACE, ["children"])` holds Pi, whose children are the reader's topmost places. A workspace's view
needs no hold of its own: registered with `read: ["children"]`, it gets the workspace held (`held`), its host drawing
loading, unavailable and failed (`Overview` below). Archived ones are their own list, every one below that a restore
brings back: `useArchived(workspace)`.

```tsx
// rc-team/overview.tsx
import { ButtonLink, Stack, Text } from "@earendil-works/elanor-react";
import { type ChildRow, compareNames, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
  type AppProps,
  ErrorLine,
  Share,
  useLinks,
  useMessages,
  useWorkspace,
  type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** What the overview and a level read: the children, whole and live, there with the hold's first answer. */
export const CHILDREN = ["children"] as const;

/**
 * Every workspace's overview: the workspaces right below that the reader is present in (its host holds the workspace
 * with its children, `read: CHILDREN`), and who is here.
 */
export function Overview({ workspace, held }: WorkspaceViewProps<typeof CHILDREN>) {
  return (
    <Stack gap="medium">
      <Rows rows={held.data.children.rows} />
      <Share workspace={workspace} />
    </Stack>
  );
}

/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
  return <Workspaces workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />;
}

/** The workspaces right below `workspace` (`PI_WORKSPACE`: Pi), held here with their states said. */
function Workspaces({ workspace }: { readonly workspace: WorkspaceId }) {
  const hold = useWorkspace(workspace, CHILDREN);
  const { t } = useMessages(messages);
  switch (hold.kind) {
    case "loading":
      return <Text>{t("loading")}</Text>;
    case "unavailable":
      return <Unavailable why={hold.why} />;
    case "failed":
      return <ErrorLine text={hold.error} />;
    case "ready":
      return <Rows rows={hold.held.data.children.rows} />;
  }
}

/** Workspaces by name, each a link to it in its own view; an inert one gives the places below it in its stead. */
function Rows({ rows }: { readonly rows: readonly ChildRow[] }) {
  const links = useLinks();
  // Sorted once per list: a change elsewhere in the page sorts nothing again.
  const sorted = useMemo(() => [...rows].sort(compareNames), [rows]);
  return (
    <Stack gap="xSmall">
      {sorted.map((row) =>
        row.presence.kind === "present" ? (
          <ButtonLink
            key={row.workspace}
            hierarchy="tertiary"
            data-team-workspace={row.workspace}
            href={links.href({ kind: "workspace", workspace: row.workspace })}
          >
            {row.name}
          </ButtonLink>
        ) : (
          <Workspaces key={row.workspace} workspace={row.workspace} /> // inert: the places below it in its stead
        ),
      )}
    </Stack>
  );
}
```

- Big trees expand on demand: each open node is a component holding its own `children`; a closed one draws from its
  parent's rows and holds nothing, so folding it lets its hold go.
- A row is a link by its id (`useLinks().href(target)`): no hold per row, a real `<a href>` (a new tab, Copy link);
  the page finds its path on arrival ([`page.md`](page.md)).

See: target [§14](target-api.md#14-lists-finding-things),
[§21](target-api.md#21-views-apps-routes-and-super-admin).

### I want one thing by id

`useThing(Kind, workspace, thing, read)` and `useWorkspace(workspace, read)` answer a `Hold`: `loading`,
`unavailable`, `failed` (its words in `error`) or `ready` with `held` (the members `read` names in `held.data`, what
each granted tick lets the person do in `held.can`); `useLocate(target)` answers where a target sits
(its path and row) for a deep link, one identical `unavailable` for everything no list would show. `NewDocument` above
holds its workspace so; a thing id of `undefined` holds nothing (`loading`).

- Never page through lists to find one id: `useLocate` is a keyed read.
- `unavailable` names nothing the reader may not know: a page shows it the same for gone, hidden and never let in
  (`why` carries a refusal's own words where the host gave some).

See: target [§5](target-api.md#5-a-things-page-side-thingpage), [§14 "Locating a target by
id"](target-api.md#14-lists-finding-things).

### I want a mark that only rises (a read-at)

A person's "read up to" on a row is a number mark declared rising: a set below the stored value is refused at the
write's turn, so a stale tab or device can't move it back, and setting the stored value again writes nothing. The
sessions plugin's `ReadAt` is one; the tally's `SeenAt` (the last count a person saw) is declared the same way, served
with `serveMarks`, and set through the person's own `MyMarks` by whatever shows the tally: the newest count reported
is kept and written once the marks are held ([`sessions.md`](sessions.md) "Footguns").

```ts
// rc-tally/contract.ts
import { int } from "@earendil-works/pi-roam/v1";
import { tallyPlugin } from "./plugin.ts";

/** The last count a person has seen on a tally, per person and tally: it only rises. */
export const SeenAt = tallyPlugin.mark("seen-at", int({ min: 0 }), 0, { rises: true });
```
```ts
// rc-tally/server.ts
import { serveMarks } from "@earendil-works/pi-roam/v1/server";
import { SeenAt } from "./contract.ts";

  serveMarks(host, [SeenAt]);
```
```ts
// rc-tally/seen.ts
import { isChordError, MyMarks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messageOf, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SeenAt, type TallyId } from "./contract.ts";

/** What `useMarkSeen` answers: `onShown` reports a count the person saw; `error`, the last refused write's words. */
export type MarkSeen = { readonly onShown: (shown: number) => void; readonly error: string | undefined };

export function useMarkSeen(workspace: WorkspaceId, tally: TallyId): MarkSeen {
  const hold = useHeld(MyMarks, {}, NO_READ);
  const marks = hold.kind === "ready" ? hold.held : undefined;
  const action = useAction(marks);
  // The newest count reported, with the tally it was reported for: kept until the marks are held (a report before
  // then isn't lost), and never written for another tally the component shows since.
  const [seen, setSeen] = useState<{ readonly tally: TallyId; readonly shown: number }>();
  useEffect(() => {
    if (marks === undefined || seen?.tally !== tally) return;
    const { shown } = seen;
    action.overlap(async (ctx) => {
      try {
        await marks.plain.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx);
      } catch (error) {
        // Below the stored mark: another tab or device saw further, so this one is done, not refused.
        if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
      }
    });
  }, [marks, seen, workspace, tally, action.overlap]);
  const onShown = useCallback(
    (shown: number) =>
      setSeen((before) => (before?.tally === tally && before.shown >= shown ? before : { tally, shown })),
    [tally],
  );
  return useMemo(() => ({ onShown, error: action.error }), [onShown, action.error]);
}
```

- `rises` is for number schemas only (`int()`, `num()`); on any other the declaration throws.
- A row with no mark stored is at the fallback; a rising mark can't be set back to it (that is below too).
- A lower value is refused as `invalid` with the message key `markBelow` (`messageOf`, no text to match): another tab
  saw further, so it is done, not an error. The call catches that one refusal itself; any other ends the run as a
  refusal (`action.error`), which the hook hands back as `error` for the caller to show (`<ErrorLine text={error} />`):
  a hook that makes an action answers its error too, or nobody can draw it (test: `rc-tally/test/tally-page.test.tsx`,
  "the seen mark").
- The write goes through `action.overlap`: a higher count while the lower one's write is out goes at once, never
  `busy` (each mark counts; the server keeps the highest).
- `MyMarks` has no state and no ticks: `useHeld(MyMarks, {}, [])` reads nothing, and its `set` is in `held.plain`.

See: target [§14 "Row facts, summaries and marks"](target-api.md#row-facts-summaries-and-marks).

### I want a list that shows a mark it doesn't filter by

Every row of a Selection, and every present child of a level, carries every mark its viewer has stored on it
(`row.marks`, by name). So a list that draws unread dots needs no filter on the read mark: it reads the mark from the
row. `markOf` and `SessionMark` (`/v1/web/sessions`) do it for sessions, here over a Selection of a workspace's
sessions.

```ts
// rc-team/contract.ts
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { teamPlugin } from "./plugin.ts";

/** The sessions right in a workspace, each row with its marks (unread among them), newest first. */
export const TeamSessions = teamPlugin.selection("sessions", {
  kinds: [SessionWorkspace],
  depth: "here",
  sort: [{ by: "touchedAt", dir: "desc" }],
});
```
```tsx
// rc-team/sessions.tsx
import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import type { SelectionRow } from "@earendil-works/pi-roam/v1";
import {
  ErrorLine,
  useAction,
  useLinks,
  useMessages,
  useSelection,
  type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { markOf, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { memo } from "react";
import { TeamSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sessions.module.css";
import { Unavailable } from "./unavailable.tsx";

/** The sessions right in `workspace`, each with its marks: the list reads the read mark, it doesn't filter by it. */
export function Sessions({ workspace }: WorkspaceViewProps) {
  const rows = useSelection(TeamSessions, { workspace });
  const links = useLinks();
  const action = useAction();
  const { t } = useMessages(messages);
  if (rows.kind === "loading") return null;
  if (rows.kind === "unavailable") return <Unavailable why={rows.why} />;
  if (rows.kind === "failed") return <ErrorLine text={rows.error} />;
  return (
    <Stack gap="xSmall">
      {rows.rows.map((row) => (
        <SessionRow key={row.row} row={row} href={links.href({ kind: "workspace", workspace: row.row })} />
      ))}
      {rows.moreAfter && (
        <Button hierarchy="tertiary" pending={action.pending} onClick={() => action.run((ctx) => rows.more(ctx))}>
          {t("more")}
        </Button>
      )}
      <ErrorLine text={action.error} />
    </Stack>
  );
}

/** One session: a link to it, its mark and name, bold while unread. */
const SessionRow = memo(function SessionRow({ row, href }: { readonly row: SelectionRow; readonly href: string }) {
  const status = markOf(row);
  return (
    <ButtonLink hierarchy="tertiary" className={status === "unread" ? styles.unread : undefined} href={href}>
      <SessionMark reason={reasonOf(row)} status={status} /> {row.name}
    </ButtonLink>
  );
});
```

- A level's children carry them too: `<SessionMark reason={reasonOf(child.presence)} status={markOf(child.presence)} />`
  for each present child. A token reads the `Components` registry on its first render already, so each row draws it
  as it is.
- A session known by its id is a link (`useLinks().href({ kind: "workspace", workspace })`): no read per row; the
  page finds its path on arrival.
- A row never marked is never unread: no mark is written when a session is made.
- To list only the unread ones, filter on the server: `where: unread(ReadAt, SessionSummary.field("answeredAt"))`.

See: target [§14](target-api.md#14-lists-finding-things) ("Selections"),
[§20](target-api.md#20-writing-an-app-the-coding-app) ("Sessions in lists").

---

## Sessions

### I want to make a session and send it an input

A session is a workspace of kind `SessionWorkspace` (`pi.sessions.session`, a leaf); server code makes
one like any workspace, its input naming what the session defaults don't (`model`, `location`, `shared`, `opensWith`).
Its agents live in its fixed agent thing; a person with Send there writes to them through `AgentConversation`
(`/v1/sessions`), one conversation of the session on its worker: `submit({ parts, whenBusy, requestId })` (Send:
words, and mentions as
`{ kind: "mention", type, subject, label }`; `whenBusy` how it reaches an agent that is working, `"steer"` at its next
step or `"followUp"` once its run ended), `abort()` (Stop), `returned` (followed state) and `take({ item })` (the caller's queued messages a Stop withdrew). The first hold
starts the worker.

```ts
// rc-ops/setup.ts
import {
  type Context,
  type PersonId,
  type Reference,
  type SessionId,
  sessionOf,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, type Things } from "@earendil-works/pi-roam/v1/server";

/** Makes session `name` in `workspace` for person `owner`, its agents on `model`; its id. */
export async function startSession(
  things: Reference<typeof Things>,
  { workspace, name, owner, model }: { workspace: WorkspaceId; name: string; owner: PersonId; model: ModelChoice },
  ctx: Context,
): Promise<SessionId> {
  const by = { kind: "person", person: owner } as const;
  const { workspace: session } = await makeWorkspace(
    things,
    SessionWorkspace,
    { workspace, name, input: { model }, by },
    ctx,
  );
  return sessionOf(session); // a session's workspace is the session
}
```
```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, ThingsList, until, uuidv7, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { within } from "@earendil-works/pi-roam/v1/testing";

describe("a session", () => {
  it("takes Ann's input and answers; she reads the answer in its transcript", async () => {
    await as(owner, async (ctx) => {
      const share = withTicks(await ctx.get(Workspace, { workspace: home }), "share")!;
      // A Participant sends to the agents in the sessions there.
      await share.setRole({ party: { kind: "person", person: ann.person }, role: "participant" }, ctx);
    });
    const answer = await as(ann, async (ctx) => {
      // The session's main conversation is its agent thing's `main` (A: the one thing of its kind living in it; once A
      // has the session's id, ERNDL-1484, held by that id directly).
      const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
      const [row] = (await until(things.list, (list) => list.rows.length > 0, within("A's row", ctx))).rows;
      const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
      const main = (await until(agent.main, (key) => key !== null, within("A's main", ctx)))!;
      const feed = await ctx.get(AgentConversation, { session, conversation: main });
      // A new id per input: a retry with the same id is taken once.
      await withTicks(feed, "send")!.submit({ parts: ["Hi!"], whenBusy: "steer", requestId: uuidv7() }, ctx);
      const read = withTicks(feed, "read")!;
      // The feed's `view` and entries are Durable's shapes, sent as `unknown()` (no schema): typed here as Durable's.
      await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx));
      const { items } = await read.entries({ limit: 20, order: "descending" }, ctx);
      return textOf((items as EntryRecord[]).find((entry) => entry.kind === "pi.assistant"));
    });
    assert.equal(answer, "Hello, Ann.");
  });
});
```

- The agent thing's ticks come from the rung in the session: a Viewer reads the transcripts, a Participant sends and
  stops, an Editor configures (the session's own agents are its Editors, a person maker its Admin); an unshared session
  (`shared: false`) is Private from its make: rows from above stop at it, an Admin's pass.
- Pick a random `requestId`: a submit repeating one (a retry) is taken once; the id is its sender's own, so two people
  with one id both send.
- The model must be one a new session's agents are offered there; later choices are `setModel` on the agent thing.
- Send an input as a person: from their page (`SessionComposer`) or over their link, as Ann does
  here; `submit` refuses the server and the session's own worker, whose code submits through `SessionHarness`
  ([`sessions.md`](sessions.md)).
- `answered`, `textOf`: [the next recipe](#i-want-to-read-a-sessions-transcript).

See: target [§9](target-api.md#9-sessions-and-the-agent-thing); [`sessions.md`](sessions.md).

### I want to read a session's transcript

Read on the agent thing gives `AgentConversation`'s `view` (Durable's conversation view: a window over the newest
entries, live, and the conversation's documents) and `entries({ minEntry?, maxEntry?, order?, limit })`, pages of at
most 100 entries before what a view holds. Entries are Durable's `EntryRecord`s: `kind` (`pi.user`, `pi.assistant`, a
plugin's own), `model` (the messages they add to the model's context) and `data`; images come as references
(`image(ref)` gives the bytes). A system message comes without its text (`content` empty, no `sections`),
`emptied.chars` saying how long it was, its tools as they are: the prompt is for who has Configure, in Session Info.

```ts
// rc-ops/test/ops.test.ts
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

/** Whether a conversation's window holds an answer. */
function answered(view: ConversationView | null): boolean {
  return view?.entries.some((entry) => entry.kind === "pi.assistant") ?? false;
}
```
```ts
// rc-ops/test/ops.test.ts
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord | undefined): string | undefined {
  const message = entry?.model?.[0];
  if (message?.role !== "assistant") return undefined;
  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
```

- Wait on `view`, which follows each commit; `entries` pages back from it.
- The main conversation is the agent thing's `main`, published in the session's summary (`useMainConversation(session)`
  on a page reads it there); subagents' keys are in the agent thing's `conversations`.
- On the page, `<Transcript>` and `SessionComposer` (`/v1/web/transcript`) draw and write it; don't build a transcript
  of your own.
- The feed sends Durable's shapes as `unknown()`: type them with `ConversationView` and `EntryRecord` from
  `/v1/web` (an `import type` in a server test loads nothing).

See: target [§9 "Reaching the worker"](target-api.md#reaching-the-worker),
[§18](target-api.md#18-reusing-built-ins).

---

## Secrets and the backup

### I want to keep a secret for a thing

`Secrets` (`/v1/server/secrets`, server code only) encrypts bytes for an ordinary thing with Pi's active vault key: `put` answers
an opaque `token` that your plugin keeps in its store; `withSecret` hands the value to a callback and zeroes it
after; `replace` and `remove` change it. The secret goes with its thing.

```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { within } from "@earendil-works/pi-roam/v1/testing";

describe("a secret", () => {
  it("keeps a value for a thing: read in a callback, gone once removed", async () => {
    await asServer(async (ctx) => {
      // Pi's file vault, a `one` thing, is made when its kind registers: a put before it is refused.
      const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
      await until(vault, (id) => id !== "", within("the file vault", ctx));
      const secrets = await ctx.get(Secrets, {});
      const token = await secrets.put({ thing: document, value: new TextEncoder().encode("sk-123") }, ctx);
      // Keep `token` in your plugin's store, never the value; read it back only for as long as the callback runs.
      const value = await withSecret(
        secrets,
        { thing: document, token },
        (bytes) => new TextDecoder().decode(bytes),
        ctx,
      );
      assert.equal(value, "sk-123");
      await secrets.remove({ thing: document, token }, ctx);
      await assert.rejects(secrets.get({ thing: document, token }, ctx));
    });
  });
});
```

- Never the value in state, a make input, a log or a feature plugin's store row: a credential comes into a make as a
  one-time sign-in attempt that `making` puts into `Secrets` (the model provider kinds).
- Every `put` uses Pi's active vault. The owner can change it under Settings → Things → Vault. To offer a vault,
  serve a `Vault` kind and contribute its backend to `VaultBackends` on compatible hosts. Set `migration.label` for
  the name shown in Settings and provide `migration.input` if the kind's make needs input beyond an empty object.
- Secrets stores authenticated ciphertext and the vault's expected key fingerprint; the file vault stores its one
  32-byte key. A Chord backup carries ciphertext and the fingerprint, not the key. Keep and restore the key file
  separately, or use the owner's recovery key from Backup Settings or the completion sheet after a change to a file
  vault. The restore card checks and writes the typed key before the restart. A Pi restored without its file key adopts
  the new Pi's vault and drops the unreadable file-vault values (target §15, "The vault over a restore"). Use `valueUnavailable(error)` to
  tell when a value can't be read here (`vault-failed` passes on).
- A successful write promotes pending Things metadata only after its ciphertext exists. Before going live Secrets
  removes abandoned reservations and provisional ciphertext and sweeps encrypted rows with no committed `things.records`
  record.
- Model Providers keep only the token and safe account metadata. Sign-in selects a new secret; refresh replaces the
  leased secret.
- Workers and pages can't hold `Secrets`: Provider server code answers a worker with one request's authorization, never
  the stored credential, token, ciphertext or key.

See: target [§15](target-api.md#15-secrets-the-vault).

### I want to keep Pi's vault key in macOS Keychain

When the Pi server itself runs on macOS, open **Settings → Things → Vault** and choose **macOS Keychain** under
**Current vault**. Review the confirmation and select **Migrate vault**. To rotate the key in the same backend,
choose the current vault and select **Rotate key**. If macOS prompts for access, respond on the Mac that runs the server.
Opening Settings does not read the key. Pi creates a fresh key and moves the saved secrets without changing their
bindings. If migration stops before the switch, you can resume or cancel it; after the switch, resume to move the
remaining secrets.

Keep the original keys for old backups. Pi does not include Keychain keys in a backup and does not show them as a
recovery key. To restore Keychain-backed secrets, the same items must be readable from the macOS account that runs the
restored Pi. Start a restore on a fresh Pi still using its file vault. On macOS, if the original Keychain items cannot
be read, the vault step of the restore waits without deleting those secrets. On another operating system, the restored
Pi uses its file vault instead and you must sign in again for secrets stored under Keychain.

To return to a file vault, migrate to **File vault** while the Keychain key is still readable, save the new recovery
key and take a new backup.

### I want to give the backup a target

The backup is Pi's one `BackupKind` thing (`/v1/backup`), found with `OneThing`; Manage on it (the owner's until given)
gives `setTarget({ type, settings })` and `setEnabled`. The `folder` target type takes a machine living in Pi (This
device's one thing) and a full path on it.

```ts
// rc-ops/test/ops.test.ts
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { until, withTicks } from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";

describe("the backup", () => {
  it("is given a folder on this device as its target by the owner", async () => {
    const folder = await mkdtemp(join(tmpdir(), "pi-roam-recipe-backup-"));
    try {
      const [pi, machine, backup] = await asServer(async (ctx) => [
        await (await ctx.get(Things, {})).pi({}, ctx),
        await until(
          (await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
          (id) => id !== "",
          within("This device", ctx),
        ),
        await until(
          (await ctx.get(OneThing, { kind: BackupKind.name })).thing,
          (id) => id !== "",
          within("the backup", ctx),
        ),
      ]);
      const target = await as(owner, async (ctx) => {
        const manage = withTicks(await ctx.get(BackupKind.contract, { workspace: pi, thing: backup }), "manage")!;
        await manage.setTarget({ type: "folder", settings: { machine, path: folder } }, ctx); // opened once, or refused
        return until(manage.target, (chosen) => chosen !== null, within("the target", ctx));
      });
      assert.deepEqual([target?.type, target?.settings], ["folder", { machine, path: folder }]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
```

- `setTarget` opens the choice once: a folder that isn't there, or a machine not reachable, is refused with why.
- On the page the backup's Settings part picks the folder with the folder picker (`LocationPicker`, target §18): a
  pick is a `setTarget` at once, its refusal shown under the row.

See: `plugins/backup/contract.ts` (`BackupKind`), `plugins/backup/folder.ts`.

---

## The agent

### I want to give agents tools

The agents' tools come from a **set**: a thing with a switch per tool. Your plugin declares its kind with
`toolSwitches`, and one is seeded at Global with every tool on. A person finds it under Settings → Things → Agent tools, switches
single tools off, sets it differently for a project (Override here) or takes it out there (Disable here); in a closed
place there is none until someone puts one in. So a place has only the tools that should be active there, and none of
that is yours to write: one call per facet. The names `make`, `config`, `switch` and `manage` belong to the set: a tool of
yours named so is left out, as one named by its verb alone is (`roll`). The Plugins page doesn't tell you; the server's log
does, and so does the output of the plugin's own test, which calls each tool by its whole name and fails without it. The
whole plugin (`rc-dice`), beside its `plugin.ts`:

```ts
// rc-dice/contract.ts
import { type IdOf, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { dicePlugin } from "./plugin.ts";

/** The switches, each its tool's last part (`acme__dice__tools__roll`), in the order Settings shows them. */
export const DICE_SWITCHES = ["roll", "pick"] as const;

/** The dice tools: which of them are off, who switches them, and the one in Pi. */
export const DiceToolsKind = dicePlugin.thing("tools", toolSwitches(DICE_SWITCHES, "Dice tools"));

/** A dice tools thing's id. */
export type DiceToolsId = IdOf<typeof DiceToolsKind>;
export const DiceToolsId = str<DiceToolsId>();
```
```ts
// rc-dice/server.ts
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";
import { dicePlugin } from "./plugin.ts";

/** The switches off, per dice tools thing. */
const DiceSwitches = dicePlugin.thingValue(DiceToolsKind, "switches", switchesValue(DICE_SWITCHES));

export default defineFacet((host) => {
  serveToolSwitches(host, DiceToolsKind, DICE_SWITCHES, DiceSwitches);
});
```
```ts
// rc-dice/worker.ts
import { agentTool, arr, defineFacet, int, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";

export default defineFacet((_host, self) => {
  switchedTools(self, DiceToolsKind, [roll(), pick()]);
  switchesTools(self, DiceToolsKind, {
    // The namespace's one line in every request: what the agent decides by whether to look the tools up.
    description: "Dice: roll dice, pick one of several at random.",
    names: DICE_SWITCHES,
    seed: "Dice tools",
  });
});

/** acme__dice__tools__roll: rolls dice. */
function roll() {
  return defineTool({
    name: agentTool(DiceToolsKind.name, "roll"), // the whole name; its last part is its switch
    description:
      "Rolls a die with `sides` sides (6 unless said) `times` times (once unless said). Answers `{ rolls }`.",
    parameters: obj({ sides: opt(int({ min: 2, max: 1_000 })), times: opt(int({ min: 1, max: 100 })) }),
    structuredOutputSchema: obj({ rolls: arr(int()) }),
    replay: "safe", // changes nothing: a restart may roll again
    execute: async ({ sides = 6, times = 1 }) =>
      answered({ rolls: Array.from({ length: times }, () => 1 + Math.floor(Math.random() * sides)) }),
  });
}

/** acme__dice__tools__pick: picks one of several texts. */
function pick() {
  return defineTool({
    name: agentTool(DiceToolsKind.name, "pick"),
    description: "Picks one of the texts in `from` at random. Answers `{ picked }`.",
    parameters: obj({ from: arr(str(), { min: 1, max: 1_000 }) }),
    structuredOutputSchema: obj({ picked: str() }),
    replay: "safe",
    execute: async ({ from }) => answered({ picked: from[Math.floor(Math.random() * from.length)]! }),
  });
}
```
```tsx
// rc-dice/web.tsx
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BuildIcon, CheckRow } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { DICE_SWITCHES, DiceToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  switchesPage(self, DiceToolsKind, {
    title: messages.message("toolsTitle"),
    icon: BuildIcon,
    makeRow: CheckRow,
    note: messages.message("toolsNote"),
    hiddenLine: messages.message("toolsHidden"),
    switches: DICE_SWITCHES,
    labels: {
      roll: { label: messages.message("toolRoll") },
      pick: { label: messages.message("toolPick") },
    },
  });
  self.contribute(Translations, messages.translations);
});
```
```ts
// rc-dice/messages.ts
import { dicePlugin } from "./plugin.ts";

export const messages = dicePlugin.messages({
  en: {
    toolsTitle: "Dice tools",
    toolsNote: "Agents can roll dice and pick at random.",
    toolsHidden: "Disabled here: agents here and below get no dice tools.",
    toolRoll: "Roll dice",
    toolPick: "Pick one of several",
  },
});
```
```json
// rc-dice/plugin.json: the set is the harness's block
  "requires": ["pi.harness"]
```

- **A tool's `name` is whole**: `agentTool(DiceToolsKind.name, "roll")`, `acme__dice__tools__roll`. Its last part is its
  switch, so it stands in `DICE_SWITCHES`. A bare `"roll"` is refused and reported in the session's log, and the agent
  doesn't get it.
- The agents call the tools from scripts (code mode). Every request carries only the namespace's one line,
  `description`: it decides whether the agent looks further. How to use a tool goes in the tool's `description`, so it
  goes away with its switch; `instructions` (beside `description`) holds only what every tool needs.
- `switchesTools` adds the set's own `make`, `config` and `switch`, for an agent a person made Admin. "Agents in here can
  change this", the last row on the page, takes them away.
- Disable here takes the tools, not the things from sight: people work with your things as before, and agents still see
  them listed (`pi__things__workspace__things`). What nobody should see there is a matter of roles.
- Never give tools with `thingTools` or an always-installed extension: every session would have them, and no place could
  take them out.
- A tool that needs your server calls an object of yours for the call:
  `chord(async (ctx) => (await ctx.get(Contract, params)).method(args, ctx), context)`
  ([`harness.md`](harness.md) "Tools").
- Tools over things of your kind: the next recipe. A tool added after the plugin shipped is a new version of the kind and
  of its switches ([`harness.md`](harness.md) "Agent tools").

Test it with an agent on a faux model: the seeded set, held by the session's worker, then a script.

```ts
// rc-dice/test/harness.test.ts
beforeEach(async () => {
  t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
  h = await testHarness(t, { plugins: [ROOT] }, context);
  const { thing } = await t.host.get(OneThing, { kind: DiceToolsKind.name }, context);
  // The seeded thing of the kind asked for.
  dice = (await until(thing, (id) => id !== "", within("the dice tools", context))) as DiceToolsId;
  // The session's worker holds the set a moment after it opens; from then on the agent has its tools.
  await h.held(dice, (held) => held.granted.has("use"), within("the dice tools held", context));
});
```

`rc-dice/test/harness.test.ts` is the whole file: a tool goes with its switch, all of them with the set. See:
[an agent tool's test](#i-want-to-test-an-agent-tool), [`harness.md`](harness.md) "The rule", "Agent tools".

### I want an agent tool for my kind

Tools that act on things of your kind come from a set too ([the recipe before](#i-want-to-give-agents-tools)): the set
says which tools a place's agents have, each thing's ticks what they may do with it. Nothing is held for them: each
tool opens what it acts on for its call, as the agents, with the tick it needs there (`getThingWith`). They are named
under your kind (`acme__tally__tally__add`), so you give `switchedTools` that namespace, and the set's own tools go in it
too: one line in every request for both. Each declares `structuredOutputSchema` and returns `structuredOutput`
(`answered`); the model looks them up with `api("acme__tally__tally")` and calls them from scripts.

```ts
// rc-tally/contract.ts
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";

/** The switches of the agents' tools over tallies, each its tool's last part (`acme__tally__tally__add`). */
export const TALLY_SWITCHES = ["read", "add", "make"] as const;

/**
 * The tally tools: the set a place's agents get the tools over tallies from, a switch per tool. Which tallies they may
 * read and count with them is each tally's Read and Count.
 */
export const TallyToolsKind = tallyPlugin.thing("tools", toolSwitches(TALLY_SWITCHES, "Tally tools"));
```
```ts
// rc-tally/worker.ts
import { agentKind, agentTool, defineFacet, int, obj, opt, str, Workspace, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
  answered,
  defineTool,
  getThingWith,
  MAKER_NOTE,
  makeAsAgents,
  type SessionObjects,
  switchedTools,
  switchesTools,
  WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ADD_TOOL, TALLY_SWITCHES, TallyId, TallyKind, TallyToolsKind } from "./contract.ts";

/** The tools' namespace, the tally kind's: its one line in every request. */
const TALLIES = { name: agentKind(TallyKind.name), description: "Tallies: numbers people count up, with goals." };

export default defineFacet((_host, self) => {
  switchedTools(self, TallyToolsKind, ({ here }) => [read(), add(), make(here)], TALLIES);
  // The set's own make, config and switch, listed in the same namespace: no second line in every request.
  switchesTools(self, TallyToolsKind, {
    namespace: TALLIES,
    makes: "a tally", // two tools named `make` stand there: the set's own says "…, not a tally"
    names: TALLY_SWITCHES,
    seed: "Tally tools",
  });
});

/** Where a tally's id comes from, as the tools' descriptions say it. */
const TALLY_FROM = `\`tally\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** acme__tally__tally__add: counts a tally up. */
function add() {
  return defineTool({
    name: ADD_TOOL, // agentTool(TallyKind.name, "add"): whole, its last part its switch
    description:
      `Adds \`by\` (1 to 1000) to a tally you may count (${TALLY_FROM}). More than 100 waits for a person's yes. ` +
      "Answers `{ count }`.",
    parameters: obj({ tally: TallyId, by: int({ min: 1, max: 1_000 }) }),
    structuredOutputSchema: obj({ count: int() }),
    execute: async ({ tally, by }, _api, context) =>
      answered({
        // Counted as the agents may now, at the call.
        count: await chord(
          async (ctx) => (await getThingWith(TallyKind, tally, "write", ctx)).add({ by }, ctx),
          context,
        ),
      }),
  });
}

/** acme__tally__tally__make: a tally in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
  return defineTool({
    name: agentTool(TallyKind.name, "make"),
    description:
      `Makes a tally in your session, or in a place (${WORKSPACE_FROM}), starting at \`start\`. ` +
      `Answers \`{ tally }\`. ${MAKER_NOTE}`,
    parameters: obj({
      workspace: opt(WorkspaceId),
      name: str({ min: 1, max: 200 }),
      start: opt(int({ min: 0, max: 1_000_000 })),
    }),
    structuredOutputSchema: obj({ tally: TallyId }),
    execute: async ({ workspace, name, ...input }, _api, context) =>
      answered({
        tally: await chord((ctx) => makeAsAgents(here, workspace, TallyKind, { name, input }, ctx), context),
      }),
  });
}
```

- The server and page parts of the set are `rc-dice`'s: `serveToolSwitches` in `rc-tally/server.ts`, `switchesPage` in
  `rc-tally/web.tsx`. People's own ways to make and change a tally never depend on the set.
- No list tool: the agent finds tallies with `pi__things__workspace__things({ kind: "acme__tally__tally" })`.
- Names: [`names.md`](names.md) (a kind's tool: its verb under the kind's agent form, written whole in a set).
  `getThingWith(Kind, thing, tick, ctx)` opens the thing for the call with that tick, or refuses with what the agents
  may do and the fix; a make tool takes its input by rest-spread (an argument left out is absent, never `undefined`):
  [`harness.md`](harness.md) "Tools".
- Each description names where every id comes from (`tally` from `pi__things__workspace__things` or a make's answer,
  `workspace` from `pi__things__workspace__workspaces`).
- Text that depends on the things (a section naming each tally's count) is shaping: keep a `thingHarness` part for it
  and hold the things ([`harness.md`](harness.md) "Acting or shaping").

Test it: [an agent tool](#i-want-to-test-an-agent-tool). See: target
[§6](target-api.md#6-a-kind-and-the-agent-thingtools-acting-and-thingharness-shaping-behind-code-mode).

### I want my workspace kind made by agents

A `make` tool in a set ([tools for the agents](#i-want-to-give-agents-tools)), named under the workspace kind. It goes
through `makeWorkspaceAsAgents`, which makes right below a place where the agents have a role, as its kind's `make` allows them
(a session holds no workspaces: "s1 is a session, which holds no workspaces").

```ts
// coding/worker.ts: the project kind made by agents, while the project tools in effect have `make` on
switchedTools(self, ProjectToolsKind, ({ here }) => [make(here)], PROJECTS);
switchesTools(self, ProjectToolsKind, {
  namespace: PROJECTS, // { name: agentKind(Project.name), description: "Projects: …" }
  makes: "a project",
  names: PROJECT_SWITCHES, // ["make"]
  seed: "Project tools",
});
// in make(here), named agentTool(Project.name, "make"): `workspace` is required; the rest is the kind's input, passed on as given
execute: async ({ workspace, name, ...input }, _api, context) =>
  answered({
    workspace: await chord((ctx) => makeWorkspaceAsAgents(here, workspace, Project, { name, input }, ctx), context),
  }),
```

- A person making a thing or workspace gets an Admin row on it; a session's agents get none: their role at its place
  decides (`MAKER_NOTE`); a `workspace` argument says where its id comes from with
  `WORKSPACE_FROM`; a place without a role is refused with `noPlace`'s text.
- Sessions and projects are made this way: `plugins/sessions/tools.ts`, `plugins/coding/worker.ts`. A kind whose input
  has `private` (a project; a session's `shared: false`) takes it as a parameter: Private in the make's commit.

See: target [§6](target-api.md#6-a-kind-and-the-agent-thingtools-acting-and-thingharness-shaping-behind-code-mode),
§8.

### I want to put text in the agent's prompt

A part's `prompt` is a list of sections (`{ key, render }`), rendered before each request with live state. A
section that reads the held things is made in the part call with them; one that doesn't is made once
([`harness.md`](harness.md) "Rules"). A contribution tick (instructions' Read, held by an agent) is an ordinary tick
whose holders' text the part renders.

```ts
// a shaping part (the kind's things held): a section naming each held tally's count
thingHarness(self, TallyKind, (things) => ({
  description: "Tallies: numbers people count up, with goals.",
  // Reads the held tallies, so it is made with them: the part reruns only when they or a grant change.
  prompt: [
    {
      key: "tallies",
      render: () => things.map(({ ref }) => `${ref.name.value}: ${ref.count?.value ?? "?"}`).join("\n"),
    },
  ],
}));
```

- `render` reads state at use (`ref.count?.value`): a new count changes the text, not the section.
- A part following live state that is no grant (a folder's files) gives `again: againWhen(watchables, decides)`.
- Prompts are plain English, never messages.

See: target [§6](target-api.md#6-a-kind-and-the-agent-thingtools-acting-and-thingharness-shaping-behind-code-mode).

### I want a gate on my kind's tool

A gate is a Durable `beforeTool` hook: it passes a call (`undefined`), blocks it (`{ block }`) or parks it
(`{ sleep: { signals } }`) until an answer comes. The gate on your kind's tools goes on the kind (`thingTools`, with no
tools of its own: they come from the set) and is always installed, whatever set gives the tool and whether or not a
thing of the kind is held; it matches a call by the tool's installed name (`agentTool(Kind.name, verb)`), never the bare
verb. (A shaping part's `hooks` differ: they apply only while a thing
of the kind is held, [`harness.md`](harness.md) "Hooks while held".)

```ts
// rc-tally/contract.ts
/** The add tool's installed name (`acme__tally__tally__add`): the big-count gate's key and the transcript card's. */
export const ADD_TOOL = agentTool(TallyKind.name, "add");
```
```ts
// rc-tally/worker.ts
import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { defineSignal, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { ADD_TOOL, TallyKind } from "./contract.ts";
import { tallyPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
  // … switchedTools and switchesTools, as above
  // The gate, on the kind: whichever set gives `add`.
  thingTools(self, TallyKind, { description: TALLIES.description, tools: () => [], hooks: BIG_COUNTS });
});

/**
 * A person's answer to a big count: whatever shows the question signals the parked call's task with it. Signal names
 * are every extension's, so the plugin's id.
 */
export const BigCount = defineSignal({
  name: tallyPlugin.id("big-count"),
  version: 1,
  schema: obj({ allow: bool() }),
});

/** The gate, made once: an `acme__tally__tally__add` of more than 100 waits for a yes, asked again on every wake. */
const BIG_COUNTS = [
  hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== ADD_TOOL || Number(call.arguments.by) <= 100) return undefined;
      const key = `${call.arguments.tally}:${call.arguments.by}`; // other arguments, another question
      const answer = await api.readSignal(BigCount, key, context);
      if (answer === undefined) return { sleep: { signals: [BigCount.key(key)] } }; // parked
      if (answer.kind === "value" && answer.value.allow) return undefined;
      return { block: "tally: the count was not approved" };
    },
  }),
];
```

- Key the question by the arguments, so a yes never applies to another call; whatever shows the question hands the
  answer to the parked call with Durable's `harness.signal()` and the slot's task id. Who may answer is your plugin's.
  To ask a person, raise a request from the call: [the next recipe](#i-want-a-person-to-approve-an-agents-tool-call).
- Wakes, order and a throwing hook: [`harness.md`](harness.md) "Hooks while held"; this gate stays installed when
  the last tally goes (it is the kind's, not a part's).

Test it: a hook is a function. Take it from the kind's declaration as the worker facet registers it (`KindTools`:
`entry.hooks[0].handlers`) and call its `beforeTool` with each answer it may read (`rc-tally/test/worker.test.ts`,
"the tally kind's gate").

See: target [§12](target-api.md#12-approvals-and-policies-a-plugins-hooks).

### I want a person to approve an agent's tool call

A gate that asks a person: it parks the call, raises a request from it (its card shows under the call, and in the
Inbox of the people who may answer), and lets the call run or refuses it once the request settles. Declare the request
with `notice: false`: its settlement wakes the parked call (`RequestSettled`, from `/v1/worker`) instead of placing a
status entry that would start a turn of its own.

```ts
// rc-approvals/contract.ts
/** Run `command`? A person in the session (Participant or above) answers; the first answer settles it. */
export const BashApproval = approvalsPlugin.request("bash", {
  version: 1,
  input: obj({ command: str({ max: 20_000 }), because: str({ max: 400 }) }),
  answer: obj({ allow: bool() }),
  answeredBy: { atLeast: participant },
  // Raised by the session's agents, from the call the gate parks: its card shows under that call.
  raisedBy: "agents",
  workerRaise: true,
  // The parked call learns the answer itself (`RequestSettled`): no status entry, so no turn of its own.
  notice: false,
  title: messages.message("requestTitle"),
  describe: ({ command }) => `Run: ${command}`,
  waiting: "Waiting for a person to approve the command",
});
```
```ts
// rc-approvals/worker.ts
import {
  type Context,
  contribute,
  defineFacet,
  type JsonValue,
  type NativeWatchable,
  type RequestId,
  type SessionId,
  SessionRequestWrites,
  until,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import {
  chord,
  defineExtension,
  hook,
  RequestSettled,
  type RequestSettledValue,
  raiseAsAgents,
  ToolTask,
  WorkerRuntime,
  withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { againAll, againWhen, HarnessPlugins, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BashApproval, RulesKind } from "./contract.ts";
import { approvalsPlugin } from "./plugin.ts";
import { type Decision, decide, parseRules, type Rules } from "./rules.ts";

/** The tool the gate is on: Durable's bash, the same name in a script's nested calls. */
const BASH = "bash";

/** Why the request is raised, as its card and the Inbox show it. */
const WHY = "The agent wants to run a command the bash rules ask about.";

/** The longest command a person is asked about: a longer one can't be shown whole, so it is refused. */
const COMMAND_MAX = 20_000;

/** The longest reason (`because`, the rule that asked) the request shows. */
const BECAUSE_MAX = 400;

/** What the gate asked about in a call's task: the request, and the command a person reads in it. */
type Asked = { readonly request: RequestId; readonly command: string };

/** The memo of a call's task holding its `Asked`. */
const ASKED = approvalsPlugin.id("asked");

export default defineFacet((host) => {
  // The gate reads `WorkerRuntime` (the session's id): a registry is read from an object's `self`.
  contribute(host, approvalsPlugin.id("gate"), (self) => {
    const session = self.registry(WorkerRuntime).value.session;
    /** The rules held now, one parsed text per rules thing; not known (`undefined`) until the part was first called. */
    const held = self.writable<readonly Rules[] | undefined>(undefined);
    self.contribute(HarnessPlugins, [
      defineExtension({ name: approvalsPlugin.id("gate"), hooks: [gate(session, held)] }),
    ]);
    // The part only says which rules are held. It is called also with none.
    thingHarness(self, RulesKind, (things) => {
      const readable = things.flatMap((thing) => {
        const read = withTicks(thing.ref, "read");
        return read === undefined ? [] : [read];
      });
      held.set(readable.map((read) => parseRules(read.rules.value)));
      if (readable.length === 0) return {};
      return {
        // A hook that does nothing, new with each change of the rules: an install wakes the parked calls.
        hooks: [hook(ToolTask, {})],
        // Each text as it is: a change calls the part again with the new rules.
        again: againAll(...readable.map((read) => againWhen([read.rules], (text) => text))),
      };
    });
  });
});

/** The gate on session `session`'s bash calls, by the rules held at each pass (`held`). */
function gate(session: SessionId, held: NativeWatchable<readonly Rules[] | undefined>) {
  return hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== BASH) return undefined;
      const command = typeof call.arguments.command === "string" ? call.arguments.command : "";
      const asked = await api.memo<Asked>(ASKED, context);
      if (asked !== undefined && asked.command !== command)
        return { block: "The command changed after a person was asked about it." };
      // A plugin just reloaded waits a moment here: not known yet is not "no rules".
      const rules = (await until(held, (now) => now !== undefined, context)) ?? [];
      const decision = rules.length === 0 && asked !== undefined ? GONE : decide(rules, command);
      if (decision.verdict !== "ask") {
        // Decided without the answer (the rules changed while it waited): the question goes.
        if (asked !== undefined) await withdraw(session, asked.request, context);
        if (decision.verdict === "allow") return undefined;
        return { block: `The bash rules refuse this command (${decision.because}).` };
      }
      if (command.length > COMMAND_MAX)
        return { block: `This command is too long to show a person whole (${command.length} characters).` };
      const settled = asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
      if (settled?.kind === "value") return approved(settled.value) ? undefined : { block: refusal(settled.value) };
      // Not answered yet: raised from the call it gates; the same call raises the same request again.
      const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
      const input = { command, because: decision.because.slice(0, BECAUSE_MAX) };
      let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
      try {
        receipt = await raiseAsAgents(BashApproval, { input, why: WHY }, withRequestInvocation(gated, context));
      } catch (error) {
        // A pass while the type isn't back (its plugin reloading) waits on the request already asked.
        if (asked === undefined) throw error;
        return { sleep: { signals: [RequestSettled.key(asked.request)] } };
      }
      if (asked === undefined) await api.memo<Asked>(ASKED, { request: receipt.request, command }, context);
      // Closed with no wake to come (its session archived while it waited): refused, never parked for good.
      if (receipt.status !== "open" && receipt.status !== "resolved")
        return { block: refusal({ status: receipt.status }) };
      return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
    },
  });
}

/** What decides a call a person was asked about once no rules are held any more: still their answer. */
const GONE: Decision = { verdict: "ask", because: "the rules that asked are gone" };

/** Whether a settlement says run it: resolved with a yes. */
function approved({ status, result }: RequestSettledValue): boolean {
  return status === "resolved" && isAllow(result);
}

/** Whether a resolved request's result is a yes (`{ allow: true }`): stored JSON. */
function isAllow(result: JsonValue | undefined): boolean {
  return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}
```
```ts
// rc-approvals/server.ts
  serveRequestTypes(self, [BashApproval]);
```
```tsx
// rc-approvals/web.tsx: a yes or no, the default form for an answer of one boolean
  requestForm(self, BashApproval);
```

- The gate runs again on every wake (the answer, an install, a reopened harness). It keeps what it asked in the call's
  task (`api.memo`): a pass after the answer reads `RequestSettled` and decides; one before it raises again (the same
  call raises the same request, and its receipt tells a request closed while no wake could come, an archived session's)
  and parks again. A raise that fails then (the type's plugin reloading) parks on the request already asked.
- An approval is for the command a person read: a call whose command changed since (an earlier hook rewrote it) is
  refused, and one too long to show whole is never asked about.
- A call decided without the answer (the rules changed while it waited) withdraws its request: nobody is left asked
  about a command that already ran or was refused.
- **Install a gate that asks a person always** (`HarnessPlugins`), and read what it decides by at each pass. As a hook of
  the rules kind's part it would go with the last rules thing (disabled, deleted, its place closed), and the call it
  parked would wake and run with nobody's answer. Here such a call waits on: only a yes runs it. The part only says which
  rules are held, and gives a hook that does nothing, new with each change, because an install wakes the parked calls.
- Things delivers the settlement to the worker once its parts are back (after a restart too), so the woken call finds
  its gate installed. A gate whose plugin is turned off is gone: a call it parked runs without it.
- `placeAtLeast: admin` on the rules kind: else a session's agent, Editor there, deletes the rules it is held by.
- `RequestSettled` carries the status and a resolved request's result (here `{ allow }`): a "No" resolves, a decline
  declines; both refuse.
- `notice: false` is the type's when the request is raised: a type gone or changed by the settlement decides nothing.
  Raise it at the session (the default): its wake goes with the session.
- An always-installed gate may gate any plugin's tool (here the coding tools' bash); a kind's own gate
  (`thingTools({ hooks })`, the previous recipe) its tools.
- A request raised by server code instead (no call to wake) is followed with `RequestOutcomeOf` (`/v1/server`).

Test it end to end: a real server with real workers and the test model calling bash
(`rc-approvals/test/e2e.test.ts`: allowed, approved, answered no, declined, denied, approved across a server
restart, run once the rules allow it while it waits, its question withdrawn, and never run because the rules went).

See: target [§12](target-api.md#12-approvals-and-policies-a-plugins-hooks),
[§13](target-api.md#13-requests-and-the-inbox) "Deliver".

---

## The page

### I want a view for my kind, and its piece of the address

`thingPage` registers the kind's title, icon, views and Settings part, and whether the kind is configuration; each view
names what it reads (`read`) and gets the thing as the person reads it (`held`: those members' values in `held.data`,
what each granted tick lets them do in `held.can`) and its piece of the address (`route`). A view declares its piece's shape (`RouteShape`) and changes it
with `route.go` (a history step) or `route.replace`; it never writes the address. Nor does it read it off `location`:
what shows beside or outside a view asks `useRoute()`, code outside React `currentAddress()` (`/v1/web`; `pi:page`, "The
address and links").

```tsx
// rc-tally/web.tsx
import { BuildIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { TallyKind, TallyView } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";
import { TallyRoute } from "./tally-route.ts";
import { SETTINGS_READ, TallySettings } from "./tally-settings.tsx";
import { TALLY_READ, TallyScreen } from "./tally-view.tsx";

  thingPage(self, TallyKind, {
    title: messages.message("kindTitle"),
    icon: BuildIcon,
    views: [
      {
        id: TallyView,
        title: messages.message("view"),
        area: "main",
        component: TallyScreen,
        route: TallyRoute,
        read: TALLY_READ,
      },
    ],
    settings: { component: TallySettings, read: SETTINGS_READ },
  });
```

A tally is content: people make one and count in it. A kind whose things shape a place instead (settings, a service it
reaches, credentials, machines: coding tools, model providers, SSH hosts) is configuration, and says so in the same
call, usually with no views and a Settings part:

```tsx
  thingPage(self, SpeechKind, {
    title: messages.message("speech"),
    icon: CloudIcon,
    views: [],
    configuration: true, // shared through its place, folded under Configuration in a session's "+ New"
    settings: { component: SpeechSettings, read: SPEECH_READ },
  });
```

Left out, a registered kind counts as content (`pi:plugins` §2, "Configuration or content").
```ts
// rc-tally/tally-route.ts
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The view's piece: no segment (the count) or `goal`; nothing is hosted below it. */
export const TallyRoute: RouteShape<TallyMode> = {
  parse: (segments) => {
    if (segments.length === 0) return { value: "count", inner: [] };
    return segments.length === 1 && segments[0] === "goal" ? { value: "goal", inner: [] } : undefined;
  },
  format: (mode) => (mode === "goal" ? ["goal"] : []),
};
```
```tsx
// rc-tally/tally-view.tsx
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingViewProps, useAction, useEvents, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TallyMode } from "./tally-route.ts";

/** What the view reads: its registration's `read` (`web.tsx`), there in `held.data` from the first render. */
export const TALLY_READ = ["count", "goal"] as const;

export function TallyScreen({ held, route }: ThingViewProps<typeof TallyKind, typeof TALLY_READ, TallyMode>) {
  const { count, goal } = held.data;
  const write = held.can.write; // undefined without Count
  const [flash, setFlash] = useState(0);
  // Someone counted: the count they reached, on `data-tally-flash` (what a test reads; a look of yours animates it).
  useEvents(held.can.read?.counted, ({ value }) => setFlash(value.count));
  const action = useAction(held);
  const { t } = useMessages(messages);
  return (
    <Stack gap="small" data-tally={route.value}>
      <Text data-tally-count={count} data-tally-flash={flash}>
        {goal > 0 && count >= goal
          ? t("reached", count)
          : route.value === "goal"
            ? t("progress", count, goal)
            : count}
      </Text>
      {write === undefined ? (
        <Text>{t("readOnly")}</Text>
      ) : (
        <Button
          data-tally-add
          pending={action.pending}
          onClick={() => action.run((ctx) => write.add({ by: 1 }, ctx))}
        >
          {t("add")}
        </Button>
      )}
      <Button
        hierarchy="tertiary"
        data-tally-mode
        onClick={() => route.go(route.value === "goal" ? "count" : "goal")}
      >
        {t("goal")}
      </Button>
      <ErrorLine text={action.error} />
    </Stack>
  );
}
```

- `views` is the kind's one list of views (the kind declares no view ids); the first is its default.
- `thingPage` holds the thing with the view's `read` (the first answer carries the count and the goal), keys the view
  by the thing (another tally is another mount, so no state leaks across), and draws loading, "Not available" and a
  failure itself: a view renders only once its hold is ready, its `held.data` complete.
- Read what you show from `held.data`; what a tick lets the reader do from `held.can.<tick>` (`undefined` without it;
  a new object when the grant changes, so a `memo` child given it renders again); a member only some readers have
  (here the `counted` event, Read's) through `held.can.<tick>?.member` with `useWatch` or `useEvents`.
- Call through `useAction(held)` from handlers, never in render: `run` answers the call's result (`done`, `failed`, or
  `busy` while a call is out), never throws, and its `pending` and `error` belong to this thing, so a late answer for
  another tally shows nothing here. A child that only calls takes the tick (`useAction(held.can.write)`), not the
  whole `held`.
- A malformed piece (parse answers `undefined`) falls back to the view's start with a replace.
- A control that opens something (a `route.go`, `useSessionSide()?.open`, a link's `open`, a first sheet) is a link or
  a button: in a session's area, where any kind's view can show, a press on it is then that open alone. A plain
  element with a click handler focuses its pane first, and Back from the open skips the view shown before.
- `data-<plugin>…` attributes on what a test finds.

Test: `rc-tally/test/tally-route.test.ts`.

See: target [§5](target-api.md#5-a-things-page-side-thingpage),
[§21](target-api.md#the-address-the-base-owns-the-front-each-view-and-app-its-piece).

### I want a view for a workspace

A workspace kind's own views come with its `workspacePage` ([a workspace kind](#i-want-a-workspace-kind)); a view on
every workspace of every kind is `workspaceView`, and with `kinds` a view on other plugins' workspace kinds only. Each
gets `{ workspace, held, route }`: the workspace held with the members its `read` names (`read: CHILDREN`, the
overview's: `held.data.children` there from the first render; none named, a `held` reading nothing), its host drawing
loading, unavailable and failed, as `thingPage` does for a kind's view.

```tsx
// rc-team/web.tsx
import { Pi } from "@earendil-works/pi-roam/v1";
import { workspaceView } from "@earendil-works/pi-roam/v1/web";
import { OverviewView, SessionsView } from "./contract.ts";
import { messages } from "./messages.ts";
import { CHILDREN, Overview } from "./overview.tsx";
import { Sessions } from "./sessions.tsx";

  workspaceView(self, { id: OverviewView, title: messages.message("overview"), component: Overview, read: CHILDREN });
  workspaceView(self, {
    id: SessionsView,
    title: messages.message("sessions"),
    component: Sessions,
    kinds: [Pi],
  });
```

- Which view opens when no app draws: the address's `?view=`, Opens with, the workspace kind's own views, the views
  offered on its kind (`kinds`), those on every kind, Settings.
- So a view beside a kind's own is one people get to by a link (`useLinks().href({ kind: "workspace", workspace }, { kind:
  "view", view })`), as the workspace's Opens with (its Settings), or, where the coding app draws the workspace, by a menu
  item ("I want a menu item on the coding rail's rows").
- `nests: false` keeps a view out of hosts; `area: "page"` takes the whole page.
- View ids: `<plugin>Plugin.view(name)` made once in `contract.ts`, `<plugin>.<name>` (`VIEW_ID_PATTERN`: a plugin
  name's characters).

See: target [§21 "Views and apps", "Which app or view draws"](target-api.md#views-and-apps).

### I want my app on Home: a tile

No app shows on Home by itself: Home draws Coding's tile, then one for every plugin that adds a `tile` part, in plugin
order. The part draws nothing. It tells Home a title in the reader's language, an icon on the brand's pixel grid, the address it
opens, and `null` where this reader should see none. The icon (`PixelGlyph`) is five rows high and as many columns wide as you say:
each cell its row and column, counted from 0, and one of the logo's colors, `coral`, `yellow`, `blue` or `cyan`. Without a tile people reach an app
through ⌘K's Switch app, or where a place opens with it.

```tsx
// rc-team/web.tsx
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { TeamsTile } from "./home-tile.tsx";
import { teamPlugin } from "./plugin.ts";

  homePart(self, { slot: "tile", part: teamPlugin.id("tile"), component: TeamsTile });
```
```tsx
// rc-team/home-tile.tsx
import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { TeamsHomeApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Two people on the brand's pixel grid: each cell its row, column and color. */
const PEOPLE: PixelGlyph = {
  columns: 5,
  cells: [
    [0, 1, "coral"],
    [0, 3, "blue"],
    [2, 0, "coral"],
    [2, 1, "coral"],
    [2, 3, "blue"],
    [2, 4, "blue"],
  ],
};

/** Tells Home the tile before the page paints, and draws nothing itself (`onTile(null)`: no tile for this reader). */
export function TeamsTile({ onTile }: HomeTileProps) {
  const { t } = useMessages(messages);
  const title = t("home");
  useLayoutEffect(() => {
    onTile({ title, glyph: PEOPLE, path: homePath([], TeamsHomeApp) });
  }, [onTile, title]);
  return null;
}
```

- `useLayoutEffect`, not `useEffect`: the tile is there with the page, not after it.
- A tile that depends on something (a role, a setting): any hook works in the part. Tell `null` until you know and while the
  answer is no; Home takes the tile in or out at each call.
- The home plugin needn't be in `plugin.json`'s `requires`: without it there is no Home, and the part goes nowhere.

See: the home plugin's README (`pi.home` in the docs tools), "What it adds"; a tile only owners see: `ShowAroundTile` in
`plugins/onboarding/show-around.tsx`.

### I want an app for home

Home is drawn by an app with no path and no focus: `?app=`, the install's default (an owner's Start app in
Preferences under This Pi), the first listed app in plugin order. A Pi's default is the home plugin's launcher (`pi.home.app`, set
at its first start), so a new app shows in Switch app (unless it registers `listed: false`), on Home only with [a
tile](#i-want-my-app-on-home-a-tile), and draws home itself only by its tile or entry (`?app=`), or when an owner makes it the start app. Every app is an `appView`; it
also draws anywhere the address names it.

```tsx
// rc-team/web.tsx
import { appView, GroupIcon } from "@earendil-works/pi-roam/v1/web";
import { TeamsHomeApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { TeamsHome } from "./overview.tsx";

  appView(self, { id: TeamsHomeApp, title: messages.message("home"), icon: GroupIcon, component: TeamsHome });
```
```tsx
// rc-team/overview.tsx
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { type AppProps } from "@earendil-works/pi-roam/v1/web";

/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
  return <Workspaces workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />;
}
```

- At home it gets `{ root: null, path: [], focus: null }`.
- Link to it with `homePath(piece, app)`: the chrome's Plugins chip links its own Plugins app so,
  `homePath([], PluginsApp)`; another plugin links an app it can't import by the app's id as data.
- The global apps to read are the coding app (`plugins/coding/web.tsx`) and the home app (`plugins/home`).

See: target [§21 "Home"](target-api.md#home).

### I want my plugin to be an app on a phone, beside Pi

An icon of its own on the home screen, a window and an entry of its own in recent apps: an [installed app](names.md#the-words)
of a page your plugin serves itself, with a web app manifest. The page is plain HTML you answer, not a view of Pi's page.

```ts
// rc-clock/plugin.ts
import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const clockPlugin = plugin("acme.clock");

/** Where the clock's page is, and all that belongs to it: the app's scope, so it ends in a slash. */
export const CLOCK_PATH = clockPlugin.route("app/");
```

```ts
// rc-clock/server.ts
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { clockPage } from "./clock-page.ts";
import { ICON } from "./icon.ts";
import { CLOCK_PATH, clockPlugin } from "./plugin.ts";

/** The app as a browser installs it: its identity, its start and its scope are all the plugin's own path. */
const MANIFEST = JSON.stringify({
	id: CLOCK_PATH,
	start_url: CLOCK_PATH,
	scope: CLOCK_PATH,
	name: "Clock",
	display: "standalone",
	background_color: "#1b1b1b",
	theme_color: "#1b1b1b",
	icons: ["any", "maskable"].map((purpose) => ({
		src: `${CLOCK_PATH}icon.png`,
		sizes: "512x512",
		type: "image/png",
		purpose,
	})),
});

export default defineFacet((host) => {
	contribute(host, clockPlugin.id("page"), (self) => {
		self.contribute(Http, {
			routes: {
				[`GET ${CLOCK_PATH}`]: {
					public: true,
					page: true,
					handler: async ({ nonce }) => ({ kind: "html", body: clockPage(nonce) }),
				},
				[`GET ${CLOCK_PATH}manifest.webmanifest`]: {
					public: true,
					handler: async () => ({
						kind: "html",
						body: MANIFEST,
						headers: { "Content-Type": "application/manifest+json" },
					}),
				},
				[`GET ${CLOCK_PATH}icon.png`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "image/png",
						inline: true,
						size: ICON.length,
						read: async (offset, length) => ICON.subarray(offset, offset + length),
					}),
				},
			},
		});
	});
});
```

The page names the manifest in its head. It shows its own Install button once the browser offers one, and says what to do
where none comes:

```ts
// rc-clock/clock-page.ts
/** The page, its script allowed by the response's `nonce`. */
export function clockPage(nonce: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Clock</title>
<link rel="manifest" href="${CLOCK_PATH}manifest.webmanifest">
<link rel="apple-touch-icon" href="${CLOCK_PATH}icon.png">
<link rel="stylesheet" href="/tokens.css">
</head>
<body>
<h1 id="time"></h1>
<p id="how"></p>
<button id="install" hidden></button>
<script nonce="${nonce}">
const own = ${JSON.stringify(CLOCK_PATH)};
const isApp = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const texts = {
	en: { install: "Install", app: "To install the clock: ⋮ at the top, Open in Chrome browser.", ios: "To install the clock: Share, Add to Home Screen." },
	de: { install: "Installieren", app: "Uhr installieren: oben auf ⋮, In Chrome öffnen.", ios: "Uhr installieren: Teilen, Zum Home-Bildschirm." },
};
const t = texts[navigator.language.startsWith("de") ? "de" : "en"];
const by = (id) => document.getElementById(id);
const tick = () => { by("time").textContent = new Date().toLocaleTimeString(); };
tick();
setInterval(tick, 1000);
// Android: Chrome opened from Pi's app keeps the address that app's window had, under Pi's prefix: back to its own.
if (!isApp && location.pathname !== own) history.replaceState(null, "", own + location.search);
// Opened in a new window of Pi's app on Android (?install): no prompt comes there, Chrome's menu leads on.
if (isApp && location.search === "?install") by("how").textContent = t.app;
if (!isApp && /iPhone|iPad/.test(navigator.userAgent)) by("how").textContent = t.ios;
addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	by("install").textContent = t.install;
	by("install").hidden = false;
	by("install").onclick = () => event.prompt();
});
addEventListener("appinstalled", () => { by("install").hidden = true; });
</script>
</body>
</html>
`;
}
```

And a way there from Pi, in a new window:

```tsx
// rc-clock/web.tsx
import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { messages } from "./messages.ts";
import { CLOCK_PATH } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pageHold(self, ClockLink);
	self.contribute(Translations, messages.translations);
});

/** The link to the clock's page. */
export function ClockLink() {
	const { t } = useMessages(messages);
	return (
		<TitleBarItem>
			<ButtonLink
				hierarchy="tertiary"
				href={`${CLOCK_PATH}?install`}
				target="_blank"
				rel="noopener"
				data-clock-link=""
			>
				{t("clock")}
			</ButtonLink>
		</TitleBarItem>
	);
}
```

Everywhere:

- **`id`, `start_url` and `scope` are all under `/x/<plugin>/`,** the scope ending in a slash. Several apps of one plugin
  each get a path of their own, none inside another's. Never `/` or `/pwa/`: those are Pi's. The `id` is who the app is to
  the device: keep it for good; the rest may change.
- **The manifest, the icon and the page are `public`,** the page also `page: true`: browsers fetch the first two without the
  person's sign-in. Put nothing secret in them (Google's servers make Android's app from the manifest). What the page
  shows of this Pi it asks for with the person's sign-in, as Pi's page does. Android needs a PNG of at least 192 pixels.
- **Installing is done in the browser,** not in Pi's own app. On an Android phone: in a tab of Chrome, your button. On an
  iPhone: in Safari, Share, Add to Home Screen (the app has storage of its own, so the person signs in once more there).
  On a desktop: your button in a tab of Chrome or Edge, but while Pi's own app is installed there the browser offers
  nothing by itself, and a person installs your page from the browser's menu.

On Android there is more to know, since Pi's own app there lives under `/pwa/` to leave room for yours
([page.md](page.md) "Installable and offline"); everywhere else its scope is the whole Pi, and none of this applies:

- **Installing from Pi's app.** Its window never offers it by itself, and a link there stays in it. What works is a link
  with `target="_blank"`: your page opens outside Pi's scope, a bar at the top, and under its ⋮ are "Open in Chrome
  browser" (your button shows there) and "Add to Home screen". `intent:` and `googlechrome:` links stay in the window.
- **In Pi's app your page is at `/pwa/x/<plugin>/…`.** Your routes never see the prefix; your script does, in
  `location.pathname`. Write addresses out (`/x/<plugin>/…`) or relative, as you like: links, forms, `location` and your
  routes' redirects stay in Pi's window. A link to anything else of the server's (`/icons/…`, `/_pi-roam/…`) leaves it.
- **The bar shows** in a new window (`target="_blank"`, `window.open`), when a person comes Back to your page from another
  site, and once Android ended the app for a page that moved itself out with `history.pushState("/x/<plugin>/…")`: push
  relative addresses, which stay under the prefix.
- **In a tab under the prefix** (Chrome's "Open in Chrome browser" takes the address along) put your own address back
  with `history.replaceState`, as above: a load would stay under it.
- **A cookie a route sets** needs `Path=/`: without one a browser takes the page's path, prefix and all.
- **A route asked for by a page there** sees `Sec-Fetch-Dest: empty` and no `Sec-Fetch-User` for a top-level load: don't
  refuse those.
- **Notifications of a worker of your own** come from Pi's app, and a press opens it, only where the worker and the address
  are under the prefix: in Pi's app register `/pwa/x/<plugin>/worker.js` and open `/pwa/at/w/<id>`. Registered under
  `/x/<plugin>/` they are Chrome's, unseen where Android doesn't allow Chrome to notify, and a press opens a tab. Ask for
  the permission in Pi's app: in a tab beside the installed app it is denied unasked. `location.pathname` starting with
  `/pwa/` tells the app's window (the one reason to read it), the worker its `registration.scope`. Look the worker up
  under the prefix too (`getRegistration`), check the `scope` of what that answers (without yours it is Pi's own worker,
  also for a moment after `register`: keep what `register` answers), and end the subscription and the worker a phone
  still has under `/x/<plugin>/`, else each notification comes twice.
- Chrome 157 and newer may say "already installed" in its menu after Pi's app moved to `/pwa/`, until Pi's app was opened
  once more. The page's own button comes at once.

Test: `rc-clock/test/server.test.ts`.

See: [page.md](page.md) "Installable and offline".

### I want it right on a phone and a desktop

The form is the viewport's, `useNarrowViewport()` ([`page.md`](page.md)): the board above marks itself `phone` or
`desktop` by it. Where only the look should follow a pane's width (its columns), use a CSS container query: each pane's
body is the query container.

```css
/* rc-team/team-board.module.css */
/* The board's documents: one column, three where the pane is wide enough (the pane's body is the query container). */
.grid {
  display: grid;
  gap: var(--semantic-dimension-space-gap-small);
  grid-template-columns: 1fr;
}

@container (width >= 40rem) {
  .grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
```

- A narrow pane on a desktop keeps the desktop form; touch targets and tokens: [`page.md`](page.md).

See: target [§18](target-api.md#18-reusing-built-ins); [`testing.md`](testing.md) "UI tests" (`PHONE`,
`DESKTOP`).

### I want a control in the window's title bar

The window's top row is the chrome's title bar ([`page.md`](page.md) "Phone and desktop"): the chrome's statuses and
the account at its end, the same for every app; the chrome names nothing itself. A control that must stay in reach
while your main area changes goes in a `TitleBarItem` at its start; it shows while the screen declaring it is mounted.
Your screen names itself in its content, or in the bar with `TitleBarTitle` where nothing else on screen says where the
reader is (below). The hub app at the hub itself:

```tsx
// rc-team/hub-app.tsx
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";

	if (focus === null) {
		const name = path.at(-1)?.name ?? "";
		return (
			<>
				<Heading level={2}>{name}</Heading>
				<TitleBarItem>
					<Button hierarchy="tertiary" data-team-gear onClick={() => route.go("settings")}>
						{t("settings")}
					</Button>
				</TitleBarItem>
				<Text>{t("pickOne", name)}</Text>
			</>
		);
	}
```

- One control per item: the item is what the bar folds. The bar shows the items in tree order, so your frame's come
  before your screen's, wherever they mounted; when they don't fit, it folds them into ⋯ (a popover, a sheet on a
  phone) from the end: the deepest and last declared first. Put a screen's most needed control first. Give the same
  items at both widths: the fold is the bar's. Controls that must stay together (a segmented control) share one item
  and fold as one.
- A folded item's own content shows in ⋯ as it shows in the bar; a press of a button or link there closes ⋯ first, but
  for one opening a popup of its own (`aria-haspopup`).
- In a hosted view (a pane's view) an item renders nothing: only the page's top view fills the bar.
- `TitleBarTitle { title, subtitle?, icon? }` names the screen in the bar after the items: a heading, the icon before
  it, the title centred on the bar. Give any content. The title takes only the room the items leave, never making one
  fold. Only a standalone phone shows the subtitle, in the secondary colour: `subtitle / title` on one line. The
  subtitle and slash disappear at 11rem or less of room, the heading below 4rem. Other bars show no subtitle; a
  separate one drops the icon below 8rem and hides the whole title below 4rem. These widths are the title's own, not
  the viewport's. A shared desktop row takes the content's width up to eight large control heights (20rem) and
  truncates without either width cutoff.
  The latest mounted title shows; with none the bar has no title. Give one only where nothing else on screen names
  what shows: the coding app's rail selects the session or the focus, so it gives a title only while the rail is out
  of view (a phone, a collapsed sidebar: `plugins/coding/screen-title.tsx`).
- The built-in apps put in the bar only what must stay in reach (the coding app's ☰ on a phone) and, while their rail
  is out of view, the screen's title.
- A control on every page, not one screen's, is a `TitleBarItem` your page hold renders ([`page.md`](page.md) "Phone
  and desktop"): it shows after the app's and the screen's items and folds first.
- To draw in the window's top row, set `extendIntoTitleBar: true` in `appView` instead of `chrome: "app"`
  ([`apps.md`](apps.md) "The chrome around an app"). Use `<PaneLayout extendIntoTitleBar />` for the grid at the
  top of the app. A control of the app's shell can also go in the row itself, not as an item: use the free space, which
  `useTitleRow()` gives (`free()`, the spans left by the host's controls and the chrome's slots; `watch(changed)`; `null`
  under a separate bar, including on phones and in the macOS and Windows apps). Make the control a region while it
  is mounted, `useTitleRowRegion(element)`, so what else is drawn in the row
  (a session's tabs) keeps out of it. Mark it `--app-region: no-drag` where it isn't a button or link itself: the row
  around it drags the window.

  See [the row an app shares](page.md#phone-and-desktop) for a `RowControls` example.

Test your items where they show: `[data-title-bar] <your hook>` (folded ones are under `[data-title-bar-panel]` while
⋯ is open; a title under `[data-title-bar-title]`). Where the bar sits in an app's window is the chrome's to test (`plugins/chrome/test/frame.test.ts`).

See: target [§18](target-api.md#18-reusing-built-ins), [§21 "The chrome"](target-api.md#the-chrome).

### I want a sheet that Back closes

`useSheet()` owns one history entry for the stack of sheets, and `SheetFrame` draws a sheet as a modal from 48rem and
a drawer below; the rules are [`page.md`](page.md)'s. `NewDocument` ([make a thing from the
page](#i-want-to-make-a-thing-from-the-page)) opens its sheet with `sheet.open("new-document")`, draws it while
`sheet.isOpen("new-document")`, and navigates to the new document before `sheet.close()`. The control that opens the
first sheet is a button: inside a pane a press on it is then that open alone.

See: target [§21 "Back, reload, links"](target-api.md#back-reload-links).

### I want my pane's scroll position kept on Back

Nothing to write: the chrome keeps every scroller inside the main area per history entry, as a browser keeps a
document's ([`page.md`](page.md) "Phone and desktop", "Back keeps your own scrollers too"). A list scrolled in its own
pane, the reader opening a row (a step) and coming Back, finds the list where it was, from the first frame, though your
view mounted again:

```tsx
// Kept as it is: an ordinary scroller, its class from your CSS module.
<div className={styles.list}>{rows.map((row) => <Row key={row.id} row={row} />)}</div>
```

- The chrome knows the element by its place: from the main area down, each element's tag, `class` and index among
  like siblings. Draw the same tree at the same entry; put state on a wrapper in a data attribute, not a class.
- A scroller drawn late (its data loading) is waited for until the person acts; rows that come after it are waited for
  until 500 ms pass with no growth, as for the main area.
- Rows whose heights may come out otherwise when drawn again (a virtual list's, estimated until drawn) carry
  `data-scroll-anchor={row.key}`: Back then puts the row the reader saw at the top back at its offset, however the rows
  above it measure, not the pixel position.
- A scroller that places itself as it mounts (follows its end, jumps to the chosen row) checks
  `element.dataset.restoring` first: while it is set, the chrome is putting it back, and a scroll then is the reader's
  place (`"end"`: to its end) (`plugins/transcript/list/plain-list.tsx`, `puttingBack`).
- A list that loads its rows in pages answers `data-scroll-wanted="<key>"` on its scroller: it loads until that row is
  in, then sets `data-scroll-wanted-at` to the row's top in its content, and the chrome places it
  (`plain-list.tsx`, `seek`; [`page.md`](page.md) "A list keeps its reader's row").

Test it in the browser: scroll, step away (`navigate` or a link), `browser.back()`, then read the scroller's
`scrollTop` at every frame (`plugins/chrome/test/entry-scrollers.test.ts`).

See: target [§21 "The chrome"](target-api.md#the-chrome) ("Scrolling").

### I want the built-in Settings and Share

The things layer's components render as written, through their tokens: `<Settings target={...} />`, `<Share workspace
thing? />` (its rows), `<Invite workspace thing? onClose />`, `<ManageDialog workspace thing? onClose />` (Share in a
sheet), `<ThingPart workspace thing part />`, `<HereRows workspace rows />`, `<PersonDetails person />`. Each opens its
sheets through `useSheet` and works at both widths (one list of rows; a row's sheet a bottom sheet on a phone, a
small modal on a desktop). The overview
([the workspaces below](#i-want-the-workspaces-below-or-the-readers-topmost-ones)) places `<Share workspace />`
under its list; the board opens the place's Settings face with `useLinks().open`.

- A plugin replaces one everywhere by declaring it, wherever its name sorts:
  `self.contribute(Components, [componentOf(Settings, MySettings, { replaces: true })])`. A second declared
  replacement of the same token is reported, the first in plugin order kept.
- `ThingPart` finds the thing's kind where it sits, never from the caller; nothing for a bare row. With `readOnly`
  its Settings part shows the values and offers no write.

See: target [§18](target-api.md#18-reusing-built-ins).

### I want texts in the reader's language

Every text people read is a message of the plugin's catalog (`tallyPlugin.messages`), its keys names; the page renders
with `useMessages(messages).t`. Ticks' labels and refusals are messages too ([a caller's
ticks](#i-want-to-check-a-callers-ticks-from-server-code) shows a refusal); agent-facing text is plain English. Another
plugin may add a language for the namespace by contributing its own catalog. A text with values is a function (`goalOf:
(goal: number) => ...` in `rc-tally/messages.ts`). The built-in plugins' other languages live in one plugin,
`pi.translations` (`plugins/translations/`: a folder of catalogs and a glossary per language, the English it
translates listed in its `sources.ts`); a built-in's new or changed text gets its translations in the same change
([plugins.md](plugins.md) §5).

```ts
// rc-gauge/messages.ts
// The gauge plugin's texts people read.
import { gaugePlugin } from "./plugin.ts";

export const messages = gaugePlugin.messages({
  en: {
    tickRead: "Read",
    tickSet: "Set",
    meter: "Meter",
    manual: "Manual meter",
    mayNotRead: "You may not read that meter.",
  },
});
```

```tsx
// rc-gauge/web.tsx
import { Translations } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

  self.contribute(Translations, messages.translations);
```

```ts
// rc-gauge/test/messages.test.ts
// The gauge plugin's texts: every key has a text, and a second catalog renders in its place.
import { it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

it("has every text", () => checkCatalog(messages));
```

A part of the page inside a sentence (a picker, a chip, a name in bold) is one of the message's values, never a
sentence split into messages around it: the page passes `slot(index)` as the value, and `Sentence` puts the part where
the language put its slot (a German or Japanese sentence orders its words around it as it must).

```ts
// rc-gauge/messages.ts (en)
    setBy: (person: string) => `Set by ${person}`,
```
```tsx
// rc-gauge/meter-view.tsx
import { Sentence, slot, useMessages } from "@earendil-works/pi-roam/v1/web";

  const { t } = useMessages(messages);
  return (
    <p>
      <Sentence slots={[<b key="person">{name}</b>]} text={t("setBy", slot(0))} />
    </p>
  );
```

A slot's value is a mark, not the part's words: a catalog never looks at it (the Chinese catalogs' spacing helpers
leave it alone; the page sets the part apart). Drawing the words yourself (styled, or punctuation kept on the part's
line): `sentenceParts(text)` cuts the text into `{ kind: "text", text }` and `{ kind: "slot", index }`, as the coding
app's start screen does (`apps/roam/plugins/coding/start-where.tsx`).

See: target [§2, §5](target-api.md#5-a-things-page-side-thingpage); [`plugins.md`](plugins.md).

### I want a card for my tool

A tool call shows in the transcript as a card; without one of its own it gets the generic card (the tool's name and its
first short string argument; its arguments and output when opened). A plugin gives its tools cards from its page facet
with `toolCard`, one per tool name; the card's words come from `describe` (and `running` while the call runs), the
run's line takes the same words for the call's step (its `kind` picks the icon) and `summary` for the run's summary.

```tsx
// rc-tally/web.tsx
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ADD_TOOL } from "./contract.ts"; // the add tool's installed name, as nested script calls carry it
import { messages } from "./messages.ts";

  // Its object names no tally: the arguments hold only its id, which no reader should read ("Counted 01K…"). Its
  // summary says what happened; a result is for something made for the reader (a file, an artifact): none here.
  toolCard(self, ADD_TOOL, {
    describe: () => ({ kind: "edit", verb: messages.message("cardCounted") }),
    // "Counted 3 times" first in the run's summary, "counted 3 times" after another tool's part
    summary: (count, place) => ({ message: messages.message("cardCountedTimes", count, place), count }),
  });
```

A card whose words name what the call acts on gives it as the verb message's parameter and as `object`: each
language places it in its message, and the transcript styles it where it stands (the code typeface for a `command` or
`search`, else plain words). One message per shape of the line, so a call without an object has words of its own:

```ts
// rc-tally/messages.ts (en): each language puts `name` where its sentence wants it (ja: `${name} を集計`)
cardCountedIn: (name: string) => `Counted ${name}`,
cardCounted: "Counted",
cardCountedTimes: (count: number, place: "first" | "later") =>
  `${place === "first" ? "Counted" : "counted"} ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
```
```tsx
  describe: (call) => {
    const name = call.args.kind === "object" ? call.args.value.label : undefined; // the model's: a trust boundary
    return typeof name === "string"
      ? { kind: "edit", verb: messages.message("cardCountedIn", name), object: name }
      : { kind: "edit", verb: messages.message("cardCounted") };
  },
```

A verb not given its object as a parameter is drawn as before, the object after it ("Counted" then the name), so a
language can only put it last. `running` follows `describe`'s shape with its own messages ("Counting …"). The run's
summary joins its tools' parts with the transcript's `joined` message and never changes their case: a part's message
takes `place` (`first`, `later`) where its language writes it differently there (English capitalizes the first).

- `call.status` is the call's state, live from its slot, then from its result. Going on: `pending` (not started, or
  still being written), `running`, `parked` (it sleeps or waits, for an approval say, and goes on after). Over: `done`
  (without an error), `error` (it failed: its `output`, else its `diagnostics`, say why), `interrupted` (a restart cut
  it: count it as failed) and `cancelled` (stopped, no failure). `call.session` is the session, for `useThing` in a card.
- The first card in plugin order wins a tool name; a second is reported.
- `hasResult` and `result` draw something made for the reader after the turn (a file, a forward with its link), never
  the tool's text answer, which the model reads. The transcript draws `result` and `detail` only when the call's
  activity row is open; keep them cheap.
- An object names what the reader knows: never an id from the arguments.
- A call people should see without opening anything: `standalone: true`. Its calls are then rows of their own, all
  one look: the call's line as the steps view shows it (its words, how it failed, › to its step), and below it the
  card's `item`, an item card (Elanor's `FileCard`): what the call made or acted on (the thing shown, the terminal, the
  forward, the plugin, the server) and its Open. A script's call is that row right after the script's; a top-level call
  outside the activity. Its output stays its step's. A thing's item is the transcript's `ThingItem { session, thing,
  said, unseen }` (`/v1/web/transcript`): its kind's icon, its name as the reader sees it, `said` ("Made") and Open, or
  `unseen` ("Made something") and "Not available" for a reader not let in on it; a script's call finds the thing in its
  `subject` (the tool's `subject(args, outcome)`: a make's from its answer), as the board tools' `make` does
  (`apps/roam/plugins/canvas/tool-cards.tsx`).
- To react when a call ends while someone watches (not on a reload): `arrived(call, { side })`, once per call
  that ends without error, in each transcript of the call's conversation that watched it; no built-in card uses it now.
  (What must reach every page
  viewing the session, whichever conversation it shows, is an event of the session's instead: the agents' `open` emits
  on `Shows`, `apps/roam/plugins/harness/shown-things.ts`.)

Test: `apps/roam/plugins/transcript/test/transcript-view.test.ts`, "tool cards", with the probe's card
(`apps/roam/test/plugins/transcript-probe/web.tsx`). See: target [§18](target-api.md#tool-cards).

### I want to draw my entry kind in the transcript

A plugin that writes entries of its own kind (a message another person sent, a note) declares the kind through its maker
(`tallyPlugin.entry<D>(name)`, Durable's `defineEntry` on its name) in its contract and draws it with `entryRenderer`:
the entry's data is typed by the kind and never checked at run time, so a changed shape is a new entry kind.

```ts
// rc-tally/contract.ts
import { tallyPlugin } from "./plugin.ts";

/** A note about a tally in a transcript: who wrote it and its text (a changed shape is a new entry kind). */
export const TallyNote = tallyPlugin.entry<{ from: string; text: string }>("note");
```
```tsx
// rc-tally/web.tsx
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { TallyNote } from "./contract.ts";

  entryRenderer(self, TallyNote, ({ entry }) => <p>{`${entry.data.from}: ${entry.data.text}`}</p>);
```

- One renderer per entry kind: the first in plugin order wins, a second is reported. A kind with none renders its model
  message as a person's message if it carries one, else nothing.
- The renderer gets `entry` (its kind and data), `committed` (the entry as Durable placed it: its id, time and model
  message; `undefined` while a drawn input is still queued) and `session` and `conversation`: it renders inside that
  conversation's transcript.
- To name a thing or a file in it, draw the chip a message draws: `<MessageMention type={thingMentionType(TallyKind).name}
  subject={{ workspace: session, thing }} label={name} />` (`/v1/web/transcript`; `thingMentionType` from
  `/v1/mentions`), never a link of your own.

Test: `apps/roam/plugins/transcript/test/transcript-view.test.ts`, "draws another plugin's entry kind". See: target
[§18](target-api.md#18-reusing-built-ins).

### I want to show who is speaking, or something else, above each run of the agent

A name, a picture or a model above what the agent does and says goes in `RunHead` (`/v1/web/transcript`): a row of its
own before the first thing the agent does or says after a message to it, while it works and after a reload alike. Without a
plugin there is no such row. Contribute your component from your web facet:

```tsx
// rc-runs/web.tsx
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { RunHead } from "@earendil-works/pi-roam/v1/web/transcript";
import { Speaker } from "./run-head.tsx";

  self.contribute(Components, [componentOf(RunHead, Speaker, { replaces: true })]);
```
```tsx
// rc-runs/run-head.tsx
import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePaneConversations } from "@earendil-works/pi-roam/v1/web/sessions";
import type { RunHeadProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/**
 * The name of the agent whose conversation this is; nothing (and no gap) while it loads. "Agent" for one whose name the
 * reader can't have (an archived subagent, a refused or failed hold): the same failure above every run would say less.
 */
export function Speaker({ session, conversation }: RunHeadProps) {
  const { t } = useMessages(messages);
  const listed = usePaneConversations(session); // one hold of the session's agents, shared by every run's head
  if (listed.kind === "loading") return null;
  const speaker =
    listed.kind === "ready" ? listed.conversations.find((each) => each.conversation === conversation) : undefined;
  const name = speaker === undefined ? t("other") : speaker.kind === "main" ? t("main") : speaker.name;
  return <Text data-runs-speaker="">{name}</Text>;
}
```

- A head stands above what the agent does or says first after a message to it (also one it takes while it works, though
  its run goes on), after a finished answer it goes on from without a message, after a reset ("New context") or a handoff
  ("Context handed off"), and at the conversation's start. `after` is that message's, answer's or marker's committed
  entry, `undefined` at the start. A message people send each other in chat mode begins none, nor does a compaction or a
  stopped or failed answer.
  In a fork, a run after an entry older than the fork is its origin's.
- A run whose start isn't loaded has no head until the reader scrolls up to it: never count runs by their heads.
- Answer `null` for a run you have nothing to say about: it leaves no gap. What you draw has the rows' own room
  around it, so it needs no margins.
- Every run on screen draws one: hold one object for the conversation or the session (as `usePaneConversations` does),
  never one per run. For a hold refused or failed, draw words that are true without it, as here: `NotAvailable` or an
  `ErrorLine` ([page.md](page.md) "Holds: read, data, can") would say the same failure once per run.
- One plugin fills the place: a second one's component is reported and not drawn.

Test: `docs/recipes/rc-runs/test/runs.test.tsx`; the place itself,
`apps/roam/plugins/transcript/test/plugin-parts.test.tsx`. See: [ui-extension-points.md](ui-extension-points.md)
"Sessions, the transcript and the composer".

### I want something under a message: a link to it, what it cost

What a plugin says about a message goes in `MessageFoot` (`/v1/web/transcript`), below the bubble of every stored
message, whoever sent it: a person's to the agent or, in chat mode, to the people, another agent's, a plugin's. Without a
plugin nothing is there. Under an answer of the agent stands `AnswerFoot` instead.

```tsx
// rc-runs/web.tsx
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { MessageFoot } from "@earendil-works/pi-roam/v1/web/transcript";
import { MessageLink } from "./message-link.tsx";

  self.contribute(Components, [componentOf(MessageFoot, MessageLink, { replaces: true })]);
```
```tsx
// rc-runs/message-link.tsx
import { ButtonLink } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MessageFootProps, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/**
 * The link to message `entry` where a person wrote it, by the app that draws sessions; nothing under an agent's or a
 * plugin's message, or where no app gives links to messages.
 */
export function MessageLink({ session, conversation, entry, author }: MessageFootProps) {
  const { t } = useMessages(messages);
  if (author?.kind !== "person") return null;
  return (
    <TranscriptEntryLink session={session} conversation={conversation} entry={entry}>
      {(href) => (
        <ButtonLink data-runs-link={entry} density="compact" hierarchy="tertiary" href={href}>
          {t("link")}
        </ButtonLink>
      )}
    </TranscriptEntryLink>
  );
}
```

- `author` is who sent the message (`InputAuthor`, `/v1/harness`), by its `kind`: a `person` (`person`, their id, and
  `name`, their name then), another session's `agent`, a `subagent`'s report, an agent of this session (`conversation`) or a
  `plugin`'s code. A chat mode message's is the person who wrote it. It is `undefined` for Durable's own message (a hook
  that has the agent go on) and for a message of another plugin's entry kind, which the chat shows as "Someone"'s. The
  reader's own is a `person` whose id is `useMe()`'s. It is the same object at every render: a `memo` may take it.
- You don't get the message's words. What your plugin keeps about messages (what one cost) it keeps in one object per
  conversation and looks up by `entry`. Every foot calls the same `useHeld`, and the page holds one reference for all of
  them, because the params are the same; an `entry` among them would make an object on the server for every message drawn:

  ```tsx
  // MessageCosts: an object of your plugin's own, its state `costs`, a list of { entry, dollars }
  const hold = useHeld(MessageCosts, { session, conversation, entry }, ["dollars"]); // wrong: one per message
  const hold = useHeld(MessageCosts, { session, conversation }, ["costs"]); // right: one for all of them
  const cost = hold.kind === "ready" ? hold.held.data.costs.find((each) => each.entry === entry) : undefined;
  return cost === undefined ? null : <small>{formatNumber(cost.dollars)}</small>; // also while it loads, or refused
  ```
- It stands on the bubble's side (the reader's own at the end), as wide as it is; `align-self: stretch` gives it the
  row's whole width. The space above it is yours to set. Answer `null` for a message you have nothing to say about.
- A message queued or on its way has none: it has no entry yet.
- One plugin fills the place: a second one's component is reported and not drawn.

Test: `docs/recipes/rc-runs/test/runs.test.tsx`; the place itself,
`apps/roam/plugins/transcript/test/plugin-parts.test.tsx`. See: [ui-extension-points.md](ui-extension-points.md)
"Sessions, the transcript and the composer".

### I want the agent's steps shown in the chat, not only one line

The agent's work between two texts, its tool calls and thinking, is one line in the chat ("Ran 2 commands · 4 steps"),
its steps in the Steps view. To draw it another way (its steps unfolded, live counts, a running command's output) replace
`RunLine` (`/v1/web/transcript`). You get the run to follow, live and once it is over, and the built-in line as
`children`:

```tsx
// rc-runs/web.tsx
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { RunLine } from "@earendil-works/pi-roam/v1/web/transcript";
import { RunSteps } from "./run-steps.tsx";

  self.contribute(Components, [componentOf(RunLine, RunSteps, { replaces: true })]);
```
```tsx
// rc-runs/run-steps.tsx
import { Button } from "@earendil-works/elanor-react";
import type { MessageData, TableItem } from "@earendil-works/pi-roam/v1";
import { useMessages, useMessageText, usePageSlot, useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
  type RunLineProps,
  type RunStep,
  type ToolCardEntry,
  ToolCards,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";
import styles from "./run-steps.module.css";
import { runsWeb } from "./web-plugin.ts";

/** Whether a run's steps show, by run. A page slot: the chat lets go of rows far away, and their state with them. */
const StepsShown = runsWeb.pageSlot<boolean>("steps-shown", { initial: true });

/** The run's line, which still opens the Steps view, over its steps. */
export function RunSteps({ session, conversation, run, root, children }: RunLineProps) {
  const { steps } = useSyncExternalStore(run.subscribe, run.get);
  const first = steps[0]; // it names the run, the same once the run is over; none before the first step
  return (
    <section ref={root}>
      {children}
      {first === undefined ? null : <Steps run={`${session}/${conversation}/${first.step}`} steps={steps} />}
    </section>
  );
}

/** The steps of `run` and the button that hides them. */
function Steps({ run, steps }: { readonly run: string; readonly steps: readonly RunStep[] }) {
  const { t } = useMessages(messages);
  const [shown, setShown] = usePageSlot(StepsShown, run);
  return (
    <>
      <Button aria-expanded={shown} density="compact" hierarchy="tertiary" onClick={() => setShown(!shown)}>
        {shown ? t("hideSteps") : t("showSteps")}
      </Button>
      {shown ? (
        <ol className={styles.steps}>
          {steps.map((step) => (
            <Step key={step.step} step={step} />
          ))}
        </ol>
      ) : null}
    </>
  );
}

/** One step. A memo: a step's object stays while nothing of it changes, so a streamed word draws one step again. */
const Step = memo(function Step({ step }: { readonly step: RunStep }) {
  const cards = useRegistry(ToolCards);
  const text = useMessageText();
  return <li data-runs-step={step.kind}>{wordsOf(step, cards, text)}</li>;
});

/** A thought's or a note's own words; a call in its tool's card's words, the present ones until it is over. */
function wordsOf(
  step: RunStep,
  cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
  text: (message: MessageData) => string,
): string {
  if (step.kind !== "call") return step.text;
  const { call } = step;
  const card = cards?.get(call.name)?.value.card;
  const goesOn = call.status === "pending" || call.status === "running" || call.status === "parked";
  const label = (goesOn ? card?.running?.(call) : undefined) ?? card?.describe?.(call);
  if (label === undefined) return call.name;
  const verb = text(label.verb);
  // A verb given the object says it where the reader's language wants it; any other is followed by it.
  return label.object === undefined || label.verb.params.includes(label.object) ? verb : `${verb} ${label.object}`;
}
```

- `useSyncExternalStore(run.subscribe, run.get)` follows the run: `working` (the agent works on it now), `steps` so far
  in order, `startedAt` and `endedAt` (while it works, its newest step's time so far). It changes at most once a frame. A
  step's object stays while nothing of it changes, so a `memo` per step draws only the step that did.
- A step is one of two shapes (`RunStep`):

  ```ts
  type RunStep =
    | { kind: "call"; step: string; call: ToolCall; streaming: boolean }
    | { kind: "thought" | "note"; step: string; text: string; streaming: boolean };
  ```

  `step` names it, the same while it is written and once it is stored. `streaming`: the model is still writing it, a
  call its arguments (no tool runs yet). A `note` is a text of the agent's that calls follow, only at the reader's detail
  level "Answers only"; at any other it is an answer in the chat between two runs.
- `call` is the `ToolCall` a tool's card gets: `name` is the installed name (`pi__markdown_documents__document__edit`,
  `ADD_TOOL`), the key of its card in `ToolCards`; `status` one of seven ([a card for my tool](#i-want-a-card-for-my-tool)
  lists them); `output` what it printed so far, then its result's.
- A script's calls of other tools are no steps: the script is one step (`codemode`), they are its `call.calls`, each with its
  own `name`, `status` and `args`.
- To open the Steps view at a step: `useSessionSide()?.open(StepsPane, { conversation, run: steps[0]!.step, step:
  step.step })` (`/v1/web/transcript`); a run is named by its first step.
- State of a run (hidden, unfolded) goes in a page slot, never `useState`: the chat draws the rows near the reader and
  unmounts the rest. Its key is the run's first step, with the session and the conversation: a thought's `step` is only
  unique in its conversation. The first step keeps its `step` as the live run is stored. Another step becomes the first when
  the loaded entries began in the middle of the run and the page with its beginning arrives, or when the reader picks
  another detail level: the run then starts over at the slot's `initial`.
- **Put `root` on the outermost element you draw.** By it the transcript marks an answer of only thinking as read and
  fades the waiting line into the answer that takes its place: without it a session can stay unread.
- `children` rolls through the steps and opens the Steps view at a press. Drop it for a look of your own, or keep it, and
  then always at the same place in what you draw: moved, it is mounted anew and rolls no more.
- `children` also tells screen readers, politely, what the agent begins with ("Working") and the run's summary as it ends.
  Without it nothing says that: call Elanor's `announce(words, element)` in an effect when `working` changes while your
  line shows, and as it mounts working; never for a run that was over when it mounted, nor by making the steps a live
  region (every step would be read).
- `steps` is empty before the first step ("Working…"): draw something for it, or `children`.
- The reader's detail level (their settings) decides what is a run's: at "With thinking" stored thoughts are rows of their
  own, at "Every step" stored calls are too. One still being written is a step of the run at every level and leaves it as
  it is stored, so `steps` can get shorter. A call whose result shows in the chat ends one line and the next call starts
  another.

Test: `docs/recipes/rc-runs/test/runs.test.tsx`; the run,
`apps/roam/plugins/transcript/test/run-source.test.ts`. See: [ui-extension-points.md](ui-extension-points.md)
"Sessions, the transcript and the composer".

### I want to put an input in front of a session's agent from server code

A webhook (CI finished), a reminder, a widget's send: server code places an input in the session's main conversation
through the sessions plugin's `SessionControl`, as the server. It starts a run like a person's message (or waits behind
the running one: `whenBusy`), and the model reads the author's sender block before the text. Give it your own entry
kind and the transcript draws it as the author's message with your renderer's body:

```ts
// acme-ci/server.ts
import { type Ctx, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import { type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { CiRun } from "./contract.ts"; // ciPlugin.entry<{ status: string; url: string }>("run")
import { ciPlugin } from "./plugin.ts";

/** Tells session `session`'s agent that a CI run ended. */
export async function told(
  runtime: { readonly value: ServerRuntime },
  session: SessionId,
  run: { readonly status: string; readonly url: string; readonly deliveryId: string },
  ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
  await runtime.value.host.root(async (root) =>
    (await root.get(SessionControl, { session })).send({
      text: `CI ${run.status}: ${run.url}`,
      author: { kind: "plugin", plugin: ciPlugin.name, name: "CI" },  // a person only from their own signed-in call
      entry: { kind: CiRun.kind, data: { status: run.status, url: run.url } },
      requestId: run.deliveryId,                                    // a retried webhook is placed once
      whenBusy: "steer",
    }, root), ctx);
}
```
```tsx
// acme-ci/web.tsx: the body under the sender line ("CI")
entryRenderer(self, CiRun, ({ entry }) => <a href={entry.data.url}>{`Run ${entry.data.status}`}</a>);
```

- Only the server is admitted (`runtime` is `self.registry(ServerRuntime)` in the facet's object): who sent it is your
  code's decision, so take a person only from their own signed-in call (`ctx.principal`), never from a request's body.
- `entry` takes no mentions and none of the kinds the transcript draws itself; without it the input is the harness's
  own `pi.harness.input`, drawn as a message.

Test: `apps/roam/plugins/sessions/test/session-control.test.ts`; the drawn message,
`apps/roam/plugins/transcript/test/transcript-view.component.test.tsx`, "draws a drawn input as its author's message". See: target
[§6](target-api.md#who-sent-an-input), "Inputs from server code".

### I want my kind to be mentionable

A person types `@` in a composer and picks one of your things; the agents read what you say it holds, as the agents.
Opt in on both hosts with `thingMention`: on the page with the kind's title and icon (its things join "Things here",
filtered from the things list the page holds already), on the worker with what a mention expands to (without one, the
model gets the thing's id and kind only).

```tsx
// rc-tally/web.tsx
import { BuildIcon } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

  // Its things in the composer's "Things here", with the kind's title and icon (the generic source and chip).
  thingMention(self, TallyKind, { title: messages.message("kindTitle"), icon: BuildIcon });
```
```ts
// rc-tally/worker.ts
import { withTicks } from "@earendil-works/pi-roam/v1";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { TallyKind } from "./contract.ts";

  // A tally mentioned in an input: what the model reads of it, within the mention's budget (a line here).
  thingMention(self, TallyKind, {
    expand: async (tally) => {
      // Read, as it is now: without it the agents may not read the tally (its id, no content).
      const read = withTicks(tally, "read");
      if (read === undefined) return { kind: "unavailable" };
      return { kind: "expanded", content: [{ type: "text", text: `count ${read.count.value}, goal ${read.goal.value}` }] };
    },
  });
```

- The plugin wraps what you give in a `<mention n type kind thing label>` block after the said text, at send time: the
  model reads a snapshot and the id to read it again with your tools; the plugin writes `kind` and `thing`, also on a
  block the agents can't read. `kind` is in agent form (`acme__tally__tally`,
  `agentKind(TallyKind.name)`), as every listing the agents read names it.
- `expand` gets the tally opened for this call as the agents (`getThing`, as your tools open it; released when the call
  settles), the budget, and the call scope `ctx` for what you read with it. Answer `{ kind: "unavailable" }` when the
  tick you read with is not on it: the model gets the label, `available="false"` and a `reason` (yours, `{ kind:
  "unavailable", reason }`: why, and what would let the agents read it, naming nothing they may not know; else the
  plugin's own), the tally's kind and id, no content. Don't throw for it: a thrown error is reported as a bug and the model reads
  "it could not be read".
- Stay within `budget` (`expand`'s second argument: at most 50 KB, less when the input mentions several things, 2,000
  lines, one image) and say what you left out in `cut` ("312 more items; checklist__read gives them"); past it the
  plugin cuts and says so. Images you give are fitted to the model by the harness.
- Nothing is held for a mentionable kind: the check and the expansion open the thing for their call, so a kind may be
  mentionable and nothing else. A thing the agents can't open with a tick is never expanded. Don't check the sender:
  the agents read as themselves.
- A mention type that is no thing (a file, a person, a session) is `defineMentionType` in your contract with
  `mentionType` on the page and `mentionExpander` on the worker (its `ids(subject)`: the ids your tools take, on every
  block, read or not) (target §6, "Mentions"; §18, "Mentions on the page"; the sessions plugin's
  `session-mention-web.ts` and `session-expansion.ts` are a small whole one). The list renders its source once per
  place the composer looks in (`SourceProps.scope`: the composer's own, `base`, then each a chip adds), so key items by
  what they name; a type naming a place gives `scope`, so a chip of it widens where the others look (§18, "Scopes:
  where a source looks").

To let a person drag one of your things into a conversation (a row of your list onto its view: its composer takes it
as the thing's chip), put its mention on the drag as the row's drag starts, with its address as the text other
targets take (target §18, "Mentions on a drag"): at the Pi's public base once the page knows it (`usePublicHref`,
read once in the list and handed to its rows), the page's own address meanwhile, so the drag is never held back:

```tsx
// rc-tally/tally-row.tsx (a row of your list)
import { mentionPart, thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { useLinks, usePublicHref } from "@earendil-works/pi-roam/v1/web";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { TallyKind } from "./contract.ts";

  const links = useLinks();
  const publicHref = usePublicHref(); // the list's, handed to its rows: undefined until the Pi's origin is known
  // …
  <li
    draggable
    onDragStart={(event) => {
      const target = { kind: "thing", workspace, thing: row.thing } as const;
      const mention = mentionPart(thingMentionType(TallyKind), { workspace, thing: row.thing }, row.name);
      const href = links.href(target);
      const address = publicHref?.(href) ?? new URL(href, location.href).href;
      // `from`: the workspace the drag starts in (where a mention's bytes are read, `DraggedMentions`).
      dragMentions(event.dataTransfer, { from: workspace, mentions: [mention] }, address);
      event.dataTransfer.setData("text/uri-list", address);
    }}
  >
```

The coding rail's rows drag the same way (`coding/rail-row-view.tsx`): a mentionable kind's thing needs nothing more
than its `thingMention`.

A drop target of your own takes mentions with `carriesMentions(data, [type.name])` while they are over it and
`droppedMentions(data)` at the drop.

Test: `apps/roam/plugins/mentions/test/things-type.test.ts` (a kind mentionable alone, never held, its agents taken out,
its ids kept), `apps/roam/plugins/mentions/test/worker.test.ts` (budgets, failures) and `rc-tally/test/worker.test.ts`
("a mentioned tally"). See: target
[§6](target-api.md#mentions).

### I want a composer button

A button beside Send (`slot: "controls"`: voice), in the row below the field (`slot: "footer"`: attach) or a chip in
the row under the composer's frame (`slot: "below"`: a new session's Show me around and its ideas, centred and wrapping)
in every composer that takes the slot, in plugin order; it gets where the composer writes and can insert at the caret.

```tsx
// rc-tally/web.tsx
import { IconButton } from "@earendil-works/elanor-react";
import { HowToVoteIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";

  // A button in the row below the field: it writes a request into the message, where the caret is.
  composerPart(self, { slot: "footer", part: tallyPlugin.id("count-it"), component: CountIt });

/** The composer button: inserts "Count it" and gives the focus back to the text. */
function CountIt({ insert, focus }: ComposerButtonProps) {
  const { t } = useMessages(messages);
  // The composer keeps its focus (and a phone's keyboard) while one of its buttons is pressed.
  return (
    <IconButton
      aria-label={t("countIt")}
      hierarchy="tertiary"
      onClick={() => {
        insert(`${t("countIt")} `);
        focus();
      }}
    >
      <HowToVoteIcon />
    </IconButton>
  );
}
```

- On a phone a row shows two buttons and puts the rest in More: keep a button one icon or a short word.
- A new-session screen's composer takes every slot too, before any session exists (`where` has no `session`): a
  button that needs one draws nothing there (`where.session === undefined ? null : …`). Files attached there are held
  until the first send, handed over with it to the session it made (`HandOver`), and uploaded there, through the
  `attach` parts the page renders at that session.
- `insert` takes text or words and mention chips (`ComposerSegment`); a completion at a typed character is the
  `suggestions` slot (`{ kind: "text", title, source }` inserts text, `{ kind: "mentions", types }` mention chips).

Test: `apps/roam/plugins/mentions/test/web.test.ts`, "the composer's parts". See: target
[§18](target-api.md#18-reusing-built-ins).

---

## Tests

### I want to test my kind's server side

`kindServer` (`/v1/testing`) starts the kind's server facet beside the
things layer's core facet on a counted host: make people and things, give roles
(`k.role(where, thing, party, role)`), hold the thing as anyone.

```ts
// rc-tally/test/server.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TallyKind } from "../contract.ts";
import { tallyPlugin } from "../plugin.ts";
import tallyServer from "../server.ts";
import { TallyStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TallyKind>;
beforeEach(async () => {
  k = await kindServer({ name: tallyPlugin.name, root: ROOT, server: tallyServer }, TallyKind, context);
});
afterEach(() => k.close());
```
```ts
// rc-tally/test/server.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";

describe("counting", () => {
  it("counts up for Count and shows the count to Read", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      assert.equal(await ref.add!({ by: 2 }, ctx), 2);
      await until(ref.count!, (count) => count === 2, within("the count", ctx));
    });
  });
```

- One `describe` per mechanism, the `it` names the rule; shared setup in `beforeEach`.
- Test who gets what (a row per rung), a role changed while held, refusals (`refused(promise, code, key)`),
  `deleted` twice, reload while held, GC of holds and counted work ([`testing.md`](testing.md) "The rules").
- `kindServer`, `refused` and `within` are `/v1/testing`'s, as are `testPlugin`, `testServer` and `testHarness`; a
  workspace kind or several plugins beside the kind's: `kindServer`'s `beside` (another plugin as it ships:
  `pluginFacet`).
- The recipe plugins have no plan test and no browser test: copy HTML widgets' plans
  (`plugins/html-widgets/test/plans.test.ts`) and Markdown documents' view's browser test
  (`plugins/markdown-documents/test/document-view.test.ts`).

See: [`testing.md`](testing.md).

### I want to test my page components

A component test runs your page code in a page of a real browser on a real Pi with your plugin loaded: about 0.3 s a case,
once the page and the Pi are up. Test files are `*.test.tsx`, run with the register loaded first:
`node --conditions=source --import @earendil-works/pi-roam/v1/testing/register --test ./test/counter-view.test.tsx` (a
plugin outside Pi Roam leaves `--conditions=source` out and installs `@testing-library/dom`, Pi Roam's optional peer). It
needs Chrome or Chromium; `CHROMIUM_BIN` names one it doesn't find by itself.

```tsx
// rc-counter/test/counter-view.test.tsx
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { CounterKind, CounterView } from "../contract.ts";

it("counts with Write, shows the count with Read alone, and is gone without a role", async () => {
  const page = await componentPage({ as: "participant" });
  const counter = await page.make(CounterKind, { name: "Visits" });
  page.show(counter, CounterView);
  await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
  await page.screen.findByText("1");
  // What the person may do changes live: a Viewer sees the count, no +1.
  await page.setRole("viewer");
  await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "+1" }) === null));
  await page.screen.findByText("1");
  await page.setRole("none");
  await waitFor(() => assert.ok(page.screen.queryByText("1") === null));
});

it("says why +1 was refused, on the kit's error line", async () => {
  const page = await componentPage({ as: "participant" });
  page.show(await page.make(CounterKind), CounterView);
  const button = await page.screen.findByRole("button", { name: "+1" });
  page.calls.refuse(CounterKind, "increment", new Error("The counter is full."));
  await page.user.click(button);
  await waitFor(() =>
    assert.match(
      document.querySelector("[data-error-line]")?.textContent ?? "",
      /The counter is full\./,
      "its words",
    ),
  );
  assert.equal(document.querySelector("[data-counter-count]")?.textContent, "0", "nothing counted");
});
```

- Each case opens one page of its own: `componentPage` makes a person with a role (`as`, an Editor unless said) in a place
  named Team, signed in; `page.setRole` changes the role live, as an Admin would.
- Your kind's server is the real one: `page.make(Kind, { name, input })` makes a thing in Team, `page.things` writes and
  reads any other row as server code, `page.host.get(...)` calls an object as the page's person.
- `page.show(thing, view)` opens a thing's address and draws it as the page's frame does; `page.render(<Part />)` draws a
  part alone. It renders under React's StrictMode, always: every component renders twice and every mount is replayed, so
  a write during render or an effect that doesn't clean up fails the case; fix the component, never the test.
- `page.user` is a person's mouse and keyboard; it waits until what it presses is there, enabled and still.
- Wait for the state itself (`page.screen.findByText`, `waitFor`), never for a time. Before saying that something isn't
  shown, `await page.loaded()`: the page then has all it asked for, and has drawn it.
- `page.calls.hold(Kind, "increment")` holds a call back so the case sees the page while it is out; `refuse` fails it.
- Assert `page.moves` (each history step with its address), `page.calls.log` and `page.rendered("MyRow")` (renders by key).
  What the page reports, an error or a warning, fails the case by itself.
- Assert on text or `null`, never with an element as an operand of `assert.equal`, `deepEqual` and their kin:
  `assert.ok(page.screen.queryByText("1") === null, "gone")` (testing.md "Footguns").
- Keep a page test (`openPage`) for the whole page: its look at both widths, light and dark, a reload, two people at once.

See: [`testing.md`](testing.md) "Component tests in a browser".

### I want to test an agent tool

A kind's tools act as the session's agents through a real worker: test them with `testHarness` (below), a script per
case. A gate is read from the worker facet's `KindTools` contribution
(`kindServer(...).worker(session).contributions(KindTools)`), and its hook is called directly. A shaping part is built
with `kindServer.giving` (real references held as the session's agent; `runTool` runs a tool, `toolNames` lists
them).

- A tick taken back between two calls refuses the second: give the agents a lower role on the server between two
  scripts (`plugins/markdown-documents/test/worker.test.ts`, "refuse a write where the agents may only read, with the
  fix").
- The type check catches a tool that drops `structuredOutput` on a success or answers a value of another shape, with
  `defineTool` from `/v1/worker/harness` (`/v1/worker`'s is Durable's, which types no value); only a script through
  code mode catches what the types let through (harness.md, "Values for scripts").

With an agent on a faux model, from any plugin's tests (`/v1/testing` only): `testHarness(t, { plugins }, ctx)` runs
the session's worker in the test's process, linked to a `testServer` that loads your plugin and `TEST_MODEL_PROVIDER`.
The agent works in `h.workspace`, a real session made for it; the sets of tools in effect there and a shaping kind's
things are held (`h.held` waits for one: do so before a script calls a set's tools), what the tools act on never is (a
tally or a document made there is used at once). `h.respond` sets the
model's next answers (a `codemode` call runs a script), `h.ask` sends an input and waits for the run, `h.results` and
`h.sections` read what the model received.

```ts
// rc-tally/test/harness.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
  TEST_MODEL_PROVIDER,
  type TestHarness,
  type TestServer,
  testHarness,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TallyToolsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
  // The test model provider gives the agent its faux model; the harness's worker loads the tally's worker facet.
  t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
  h = await testHarness(t, { plugins: [ROOT] }, context);
  // The agents' tools come from the tally tools seeded in Pi, which the session's worker holds a moment later.
  const { thing } = await t.host.get(OneThing, { kind: TallyToolsKind.name }, context);
  const tools = await until(thing, (id) => id !== "", within("the tally tools", context));
  await h.held(tools, (held) => held.granted.has("use"), within("the tally tools held", context));
});
afterEach(async () => {
  // The server closes also when the harness's close throws (that failure still fails the case).
  try {
    await h?.close(context);
  } finally {
    await t?.close(context);
  }
});

it("makes, counts and reads a tally from a script, and refuses a count once Count is taken back", async () => {
  h.respond([
    fauxAssistantMessage(
      [
        fauxToolCall("codemode", {
          code:
            'const { tally } = await tools.acme__tally__tally__make({ name: "Laps" }); ' +
            "await tools.acme__tally__tally__add({ tally, by: 2 }); " +
            "return { tally, ...(await tools.acme__tally__tally__read({ tally })) };",
        }),
      ],
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage([fauxText("Counted.")]),
  ]);
  assert.equal((await h.ask("Count two laps.", context)).status, "done");
  const made = JSON.parse(h.results()[0]!.text.slice(h.results()[0]!.text.indexOf("{")));
  assert.deepEqual([made.count, made.goal], [2, 0]);
  // … the agents made Viewers of it: a count is refused with what they may do and the fix
});
```

- For a shaping kind, wait with `h.held(thing, until, ctx)` before `ask`: a make (or a grant changed) reaches the
  worker's holding a moment later; `until` reads the held entry (`granted`).
- `h.results()` and `h.sections()` are the main conversation's latest request as the model received it, after your
  `beforeRequest` hooks. `ask` waits on the current worker: for work under way across `h.restart`, submit with
  `(await h.harness(ctx)).submit(...)` and wait in the next worker by the submission's id.
- Close the harness, then the server in a `finally`: a failing close still closes the server.
- `h.workspace` is a real session made for the agent below Pi (its workspace, agent thing and own agents' row, from
  the session kind's make); the server starts no worker of its own for it. A grant changed there reruns a part.
- A script's call rejects when a tool with a schema answers without `structuredOutput`; a direct tool (`direct: true`)
  is the model's own tool call (`fauxToolCall(name, args)`).
- `h.restart(ctx)` stops the worker and starts the next on its store (the conversation resumes; a restart asked while
  one runs joins it); after an edit of your worker facet, `t.apply(ctx)` then `h.reload(ctx)`; `h.close(ctx)` is for
  good ([`testing.md`](testing.md) "The part with an agent").

See: [`testing.md`](testing.md) "The rules"; target
[§6](target-api.md#6-a-kind-and-the-agent-thingtools-acting-and-thingharness-shaping-behind-code-mode).

### I want to test against a real server, with a model

`testServer({ plugins })` (`/v1/testing`) starts Pi Roam's real server in the test's process on a fresh data directory,
the built-in plugins and yours loaded, session workers forked as real processes. `host.root(fn)` runs code as the
server; `client(principal)` is a link signed in as a person, as their page is. `person` makes a person (put into the
workspaces `in` names) and `owner` names the machine's owner: the principals to sign in as. `testModelProvider` makes a
model provider in a workspace whose models (`faux-1`, `faux-thinking`) answer with a script, no sign-in.

```ts
// rc-ops/test/ops.test.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath } from "@earendil-works/pi-roam/v1";
import { callerKey, Things } from "@earendil-works/pi-roam/v1/server";
import {
  ids,
  owner as machineOwner,
  type PagePerson,
  person,
  TEST_MODEL_PROVIDER,
  type TestServer,
  testModelProvider,
  testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { setUpHome, startSession } from "../setup.ts";

let t: TestServer;
/** The folder the projects work in (the sessions start there). */
let folder: FolderPath;
let owner: PagePerson;
let ann: PagePerson;
let home: WorkspaceId;
let document: DocumentId;
let session: SessionId;
/** The caller key of `session`'s agents (their worker's principal). */
let agents: CallerKey;

// Every case gets its own server, and its own place on it.
beforeEach(async () => {
  folder = ids.folder(await mkdtemp(join(tmpdir(), "pi-roam-recipe-ops-")));
  t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
  // People come from sign-ins; a test makes them with `person` and names the machine's owner with `owner`.
  owner = await machineOwner(t, context);
  ann = await person(t, { name: "Ann" }, context);
  ({ home, document } = await asServer(async (ctx) =>
    setUpHome(await ctx.get(Things, {}), { owner: owner.person, folder }, ctx),
  ));
  const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["Hello, Ann."] }, context);
  const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
  session = await asServer(async (ctx) =>
    startSession(await ctx.get(Things, {}), { workspace: home, name: "Errands", owner: owner.person, model }, ctx),
  );
  agents = callerKey({ kind: "worker", session });
});

afterEach(async () => {
  await t?.close(context);
  await rm(folder, { recursive: true, force: true });
});
```

- Load `TEST_MODEL_PROVIDER` among `plugins` for `testModelProvider`; each request takes the script's next answer (the
  last repeats): a text (also one starting `call `), or a tool call made by `callAnswer(tool, args)` (`callAnswer(
  "codemode", { code })`: a script), or a round of calls made by `callsAnswer([{ tool, args }, ...])`.
- A server per case, in `beforeEach` ([`testing.md`](testing.md) "The rules").
- `person(t, { name, in: [workspace], role? }, context)` gives the person `role` (Editor by default) in each workspace
  of `in`, as the owner would by hand; without `in` they have no role anywhere until someone gives them one
  (`Workspace.setRole`, Share). Both helpers answer a `PagePerson`, what `client`, `token`, `openPage`'s `as` and
  `testModelProvider`'s `by` take; `openPage({ as: owner, … })` signs a page in as the owner.
- A plugin's facet alone, with stubs, is `testPlugin(dir, { kind: "server", stubs })`.

See: [`testing.md`](testing.md).

