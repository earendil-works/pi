# Recipes: doing things with p4's things layer

Task first: each recipe is something you want to do, a few sentences on how, the code, the rules that bite, a test,
and where to read more. The reference is [`target-api.md`](target-api.md); the story is the [tutorial](tutorial/README.md);
this book is the shortcut between them. The code is three small plugins, type-checked and their tests run against main:
`tally` (a kind: a number people and agents count up), `team` (workspace kinds, an app and the page) and `gauge` (an
interface). Copy a recipe's files into `apps/p4/plugins/<name>/`, rename, and go.

**Contents**

- Kinds: [a kind with a state and a method](#i-want-a-kind-with-a-state-and-a-method) ·
  [who may do what](#i-want-to-say-who-may-do-what-ticks-and-default-ticks) ·
  [who may make one, and its make input](#i-want-to-say-who-may-make-one-and-what-a-make-hands-over) ·
  [a setting on a thing](#i-want-a-setting-on-a-thing) · [the plugin's one thing](#i-want-one-thing-of-my-kind-in-pi) ·
  [events](#i-want-to-tell-holders-something-happened-events) ·
  [a kind's next version](#i-want-to-change-a-kind-after-it-shipped) ·
  [an interface](#i-want-many-kinds-behind-one-contract-an-interface)
- Workspaces: [a workspace kind](#i-want-a-workspace-kind) · [an app](#i-want-an-app) ·
  [an app's sidebar that stays loaded](#i-want-my-apps-sidebar-to-stay-loaded) ·
  [another transcript or a header item in the coding
  app](#i-want-another-transcript-or-a-header-item-in-the-coding-app) ·
  [a settings screen per level in my app](#i-want-a-settings-screen-per-level-in-my-app) ·
  [moving one](#i-want-people-to-move-a-workspace) · [a line in the Move
  dialog](#i-want-a-line-of-my-own-in-the-move-dialog)
- Making things: [from server code](#i-want-to-make-a-thing-from-server-code) ·
  [from the page](#i-want-to-make-a-thing-from-the-page)
- People and Who may: [invite](#i-want-an-invite-button) · [a Who may form](#i-want-a-who-may-form-of-my-own) ·
  [an object only owners hold](#i-want-an-object-only-owners-hold) ·
  [a caller's ticks from server code](#i-want-to-check-a-callers-ticks-from-server-code)
- Lists: [things in a view](#i-want-a-list-of-things-in-a-view) ·
  [workspaces below, and home's roots](#i-want-the-workspaces-below-or-the-readers-topmost-ones) ·
  [one thing by id](#i-want-one-thing-by-id) · [a mark that only rises](#i-want-a-mark-that-only-rises-a-read-at) ·
  [a list showing a mark it doesn't filter by](#i-want-a-list-that-shows-a-mark-it-doesnt-filter-by)
- The agent: [a tool for a kind](#i-want-an-agent-tool-for-my-kind) ·
  [a prompt section](#i-want-to-put-text-in-the-agents-prompt) ·
  [a hook while held](#i-want-a-hook-while-my-kind-is-held-a-gate)
- The page: [a thing's view and its piece of the address](#i-want-a-view-for-my-kind-and-its-piece-of-the-address) ·
  [a workspace view](#i-want-a-view-for-a-workspace) · [a global app (home)](#i-want-a-global-app-home) ·
  [phone and desktop](#i-want-it-right-on-a-phone-and-a-desktop) · [a sheet and Back](#i-want-a-sheet-that-back-closes) ·
  [the built-in components](#i-want-the-built-in-settings-who-is-here-and-what-is-here) ·
  [texts](#i-want-texts-in-the-readers-language) ·
  [a card for a tool](#i-want-a-card-for-my-tool) ·
  [an entry kind in the transcript](#i-want-to-draw-my-entry-kind-in-the-transcript)
- Tests: [a kind's server side](#i-want-to-test-my-kinds-server-side) · [an agent tool](#i-want-to-test-an-agent-tool)

**Coming with their items** (each recipe lands with its item's code):

- [ERNDL-1379 p4: the World: the things layer's in-memory world serving every list](https://linear.app/earendil/issue/ERNDL-1379):
  archive and restore; the picker (people or agents); a row's facts and summary; a sidebar list across a subtree
  (Selections); per-person marks; a view tested in a browser on real data.
- [ERNDL-1427 thingsSourceOf](https://linear.app/earendil/issue/ERNDL-1427): a caller's things from server code
  (`thingsSourceOf`).
- [ERNDL-1249 p4: fixed things, private creation and requires](https://linear.app/earendil/issue/ERNDL-1249): a private
  workspace; a fixed thing in a workspace; a make that needs another thing.
- [ERNDL-1250 p4: The agent thing and SessionAgent](https://linear.app/earendil/issue/ERNDL-1250): the session's agent
  thing as a fixed thing, owning a session's data in its kind's own store; a worker's fenced reports; the start pass;
  an interface-wide part held at the binding of its version.
- [ERNDL-1280 p4: Requests: thing_request and the inbox](https://linear.app/earendil/issue/ERNDL-1280): asking a person
  for a thing.
- [ERNDL-1283 p4: Preferences](https://linear.app/earendil/issue/ERNDL-1283): a preference.

---

## Kinds

### I want a kind with a state and a method

A kind is data in `contract.ts`: its state, its methods, and the ticks that hand them out. Its server facet serves it
with `thingServer` and keeps the data in the plugin's own store, keyed by the thing's id; the thing itself (its name,
where it is linked, who may) is the things layer's. The tally below is the whole kind; the next recipes take its ticks,
its input and its event one at a time.

```ts
// tally/contract.ts
// The tally kind (`tally.tally`): a number people and agents count up, with a goal. Anyone, people and agents, may make
// one, starting at an optional count. Read sees the count and the goal and hears each count; Count adds and includes
// Read; Edit (people) sets the goal and includes Read. A new link starts with Count for everyone and the agents; a
// share's guests read. Data only: every facet imports it.
import { defineThing, int, method, obj, opt } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** What the event `counted` carries: the count after the add. */
export const Counted = obj({ count: int() });

/** A tally: its count, its goal (0: none), a method per change, and an event per count. */
export const TallyKind = defineThing("tally.tally", {
  version: 1,
  makers: "anyone",
  views: ["tally.tally"],
  state: { count: int(), goal: int() },
  methods: {
    /** Adds `by` to the count; answers the new count. */
    add: method(obj({ by: int({ min: 1, max: 1_000 }) }), int()),
    /** Sets the goal (0: none). */
    setGoal: method(obj({ goal: int({ min: 0, max: 1_000_000 }) })),
  },
  events: { counted: Counted },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["count", "goal", "counted"] },
    write: { label: messages.message("tickWrite"), gives: ["read", "add"] },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setGoal"] },
  },
  defaultTicks: { everyone: ["write"], agents: ["write"], guests: ["read"] },
  input: obj({ start: opt(int({ min: 0, max: 1_000_000 })) }),
});
```

```ts
// tally/store.ts
// The tally store: one row per tally, keyed by the thing's id (its name and links are the things layer's). Server code
// of this plugin only: it checks no caller (the things layer admits them).
import {
  defineTable,
  eq,
  type FacetHost,
  int,
  local,
  method,
  obj,
  type P4Principal,
  queries,
  query,
  str,
} from "@earendil-works/p4/v1";

/** Every tally's count and goal, its named query and every write. */
export const TallyStore = local("tally.store", {
  version: 1,
  params: {},
  members: {
    /** Tally `tally`'s row; none while nothing was counted or set. */
    rows: queries(obj({ count: int(), goal: int() }), { of: obj({ tally: str() }) }),
    /** Adds `by` to the count; answers the new count. */
    add: method(obj({ tally: str(), by: int() }), int()),
    /** Sets the goal. */
    setGoal: method(obj({ tally: str(), goal: int() })),
    /** Removes a tally's row. Safe to repeat. */
    clear: method(obj({ tally: str() })),
  },
});

/** One row per tally. */
const Rows = defineTable("tally.rows", {
  version: 1,
  columns: { tally: str(), count: int(), goal: int() },
  key: ["tally"],
});

/** Serves `TallyStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
  host.serve(TallyStore, (_params, self) => {
    const rows = self.table(Rows);
    return {
      rows: self.queries(
        rows,
        { map: ({ count, goal }) => ({ count, goal }), reads: ["count", "goal"] },
        // The key.
        { of: ({ tally }: { tally: string }) => query(Rows).where((row) => eq(row.tally, tally)) },
      ),
      add: ({ tally, by }, ctx) =>
        self.tx(async (tx) => {
          const row = await tx.get(rows, { tally });
          const count = (row?.count ?? 0) + by;
          if (row === undefined) tx.put(rows, { tally, count, goal: 0 });
          else tx.update(rows, { tally }, { count });
          return count;
        }, ctx),
      setGoal: ({ tally, goal }, ctx) =>
        self.tx(async (tx) => {
          const row = await tx.get(rows, { tally });
          if (row === undefined) tx.put(rows, { tally, count: 0, goal });
          else tx.update(rows, { tally }, { goal });
          return null;
        }, ctx),
      clear: ({ tally }, ctx) =>
        self.tx(async (tx) => {
          tx.delete(rows, { tally });
          return null;
        }, ctx),
    };
  });
}
```

```ts
// tally/server.ts
// The tally kind on the server: its store, its shared counting, and what a tally is for one caller.
import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { TallyKind } from "./contract.ts";
import { serveCounting, TallyCounting } from "./counting.ts";
import { serveStore, TallyStore } from "./store.ts";

export default defineFacet((host) => {
  serveStore(host);
  serveCounting(host);
  thingServer(host, TallyKind, {
    implement: ({ thing, self }) => {
      const store = self.get(TallyStore, {});
      const counting = self.get(TallyCounting, { tally: thing });
      // Builders: each runs only for a caller granted the member (Read gives all three).
      const row = () => self.liveQuery(store.rows.of, { tally: thing }, { first: 1 });
      return {
        count: () => self.derive([row()], ([{ rows }]) => rows[0]?.count ?? 0),
        goal: () => self.derive([row()], ([{ rows }]) => rows[0]?.goal ?? 0),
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

- A name is one member or one tick, never both: a tick named `count` beside the member `count` is refused.
- A member a tick gives is a builder (`count: () => …`): it runs only for a caller granted it, so a caller without it
  opens no read.
- `self.get` only in `implement`'s factory; a method uses what the factory declared, or `ctx.get`.
- `deleted` must be safe to repeat; store writes need no "is it gone" check (the things layer removes a late write).
- A write that changes a few columns is `tx.update`; state holds data, never English (`""`, and a message in the view).

Test it: [a kind's server side](#i-want-to-test-my-kinds-server-side). See: target
[§3](target-api.md#3-things-definething), [§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store);
tutorial [ch01](tutorial/01-hello-thing.md).

### I want to say who may do what: ticks and default ticks

A tick is one thing a thing grants a party in a workspace; it gives members and other ticks. Make the editing tick
give the reading one: someone who may count may see the count. Count without Read (a drop box) is the exception; give
it a tick of its own (`drop: { label, gives: ["add"] }`) rather than withholding Read, because a withheld Read row
doesn't take away what Count gives. Default ticks say what a new link starts with.

```ts
// tally/contract.ts
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["count", "goal", "counted"] },
    write: { label: messages.message("tickWrite"), gives: ["read", "add"] },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setGoal"] },
  },
  defaultTicks: { everyone: ["write"], agents: ["write"], guests: ["read"] },
```

- `for`: `"people"`, `"agents"` or `"all"` (the default); a tick gives only ticks whose `for` covers its own.
- A member no tick gives goes to everyone let in. Decide what each tick gives in version 1: making a plain member given
  later starts a new history.
- ✕ on a tick withholds it on its own row only: with Count given, ✕ on Read leaves Read in effect ("given by Count").
- Manage people and Manage ticks never go to the Agents row; a kind's `defaultTicks.agents` naming them is refused.
- Guests (a share's) get `guests`, capped per tick by what Everyone here has. Decide it on purpose.

```ts
// tally/test/server.test.ts
describe("who gets what", () => {
  it("gives everyone here Count, which includes Read", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    assert.deepEqual(await k.granted(ann, k.pi, tally), ["add", "count", "counted", "goal", "read", "write"]);
  });

  it("keeps Read in effect while Count gives it, though Read is withheld on its own row", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.tick(k.pi, tally, { kind: "person", person: ann.id }, "read", false);
    await k.holding(ann, k.pi, tally, async (ref) => assert.notEqual(ref.count, undefined));
  });

  it("leaves a reader when Count is withheld", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.tick(k.pi, tally, { kind: "person", person: ann.id }, "write", false);
    await k.tick(k.pi, tally, { kind: "person", person: ann.id }, "read", true);
    await k.holding(ann, k.pi, tally, async (ref) => {
      assert.equal(ref.add, undefined);
      assert.notEqual(ref.count, undefined);
    });
  });
});
```

See: target [§3](target-api.md#3-things-definething), [§11](target-api.md#11-ticks-who-may); tutorial
[ch03](tutorial/03-read-and-write.md), [ch07](tutorial/07-who-may.md).

### I want to say who may make one, and what a make hands over

`makers` caps who may make things of the kind: `"anyone"` (people and agents), `"people"`, or `"plugin"` (server code
only). `input` is the schema of what a make hands over, checked on the server; `making` runs before the commit that
makes the thing and prepares its contents (a throw makes nothing), `deleted` after it goes.

```ts
// tally/contract.ts
  input: obj({ start: opt(int({ min: 0, max: 1_000_000 })) }),
});
```
```ts
// tally/server.ts
    /** A new tally's start, before the commit that makes it; a throw makes nothing. */
    making: async ({ thing, input }, ctx) => {
      if (input.start === undefined || input.start === 0) return;
      await (await ctx.get(TallyStore, {})).add({ tally: thing, by: input.start }, ctx);
    },
```

- Where a person may make one is the workspace's Make tick (`@make:tally.tally`, `@make:*`), capped by `makers`; an
  agent is offered only kinds that give agents a tick.
- `input` never holds a secret: a credential comes as a one-time attempt handle.
- A kind whose input needs a form gives `thingPage` a `Make` part; without one a required input can't be made on the
  page.
- `made` (after the commit; a workspace kind's too, with no input) is retried until it succeeds: whatever it writes
  must be idempotent.

```ts
// tally/test/server.test.ts
  it("starts at the make's start", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi, "Pushups", { start: 10 });
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      await until(ref.count!, (count) => count === 10, within("the start", ctx));
    });
  });
```

See: target [§3](target-api.md#3-things-definething), [§8 `makes` and `make`](target-api.md#makes-and-make); tutorial
[ch04](tutorial/04-making-things.md).

### I want a setting on a thing

There are no settings: a setting is state plus a method behind a tick. The tally's goal is `goal` and `setGoal`, given
by Edit (people only); the Settings part shows it and offers the field where Edit is granted.

```tsx
// tally/tally-settings.tsx
// The tally's Settings part: its goal, shown to a reader, set by a person with Edit.
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingSettingsProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The goal: a field for Edit (unless shown read-only), a line for a reader, nothing without Read. */
export function TallySettings({ ref, readOnly }: ThingSettingsProps<typeof TallyKind>) {
  const goal = useWatch(withTicks(ref, "read")?.goal);
  const edit = readOnly ? undefined : withTicks(ref, "edit");
  const action = useAction();
  const { t } = useMessages(messages);
  if (goal === undefined) return null;
  return (
    <Stack gap="xSmall">
      {edit === undefined ? (
        <Text>{goal === 0 ? t("noGoal") : t("goalOf", goal)}</Text>
      ) : (
        <Input
          data-tally-goal
          aria-label={t("goal")}
          defaultValue={String(goal)}
          inputMode="numeric"
          onBlur={(event) => {
            const next = Number(event.currentTarget.value);
            action.run((ctx) => edit.setGoal({ goal: next }, ctx));
          }}
        />
      )}
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  );
}
```

```tsx
// tally/web.tsx
    Settings: TallySettings,
```

- The generic Settings view embeds the kind's `Settings` part below the thing's name; it never sees the store.
- The part gets the person's reference: `withTicks(ref, "edit")` is `undefined` without Edit, so no field is drawn.
- `readOnly` is set where the screen showing the part writes elsewhere (an app's level screen showing a thing from
  above): show the value, offer no write. A form keeping unsaved edits drops them when it turns read-only (key it by
  the mode).
- An agent changes the setting with a tool calling the same method, under the same tick.

```ts
// tally/test/server.test.ts
describe("the goal, a setting", () => {
  it("is set by Edit and refused outside its schema", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.tick(k.pi, tally, { kind: "person", person: ann.id }, "edit", true);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      await ref.setGoal!({ goal: 50 }, ctx);
      await until(ref.goal!, (goal) => goal === 50, within("the goal", ctx));
      await refused(ref.setGoal!({ goal: -1 }, ctx), "invalid");
    });
  });

  it("is not settable with Count alone", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref) => assert.equal(ref.setGoal, undefined));
  });
});
```

See: target [§3, "No settings"](target-api.md#3-things-definething), [§5](target-api.md#5-a-things-page-side-thingpage);
tutorial [ch03](tutorial/03-read-and-write.md).

### I want one thing of my kind in Pi

`one: { name, input }` makes the plugin's single thing of the kind in Pi when the kind registers (also for a plugin
installed later), and again if it is deleted. Server code finds its id with `OneThing { kind }`: `""` until it is made.

```ts
// team/contract.ts
/** The message of the day: one in Pi, made when the kind registers, made again if deleted. */
export const MotdKind = defineThing("team.motd", {
  version: 1,
  makers: "plugin",
  state: { text: str() },
  methods: { setText: method(obj({ text: str({ max: 500 }) })) },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["text"] },
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setText"] },
  },
  defaultTicks: { everyone: ["read"], agents: ["read"], guests: ["read"] },
  one: { name: "Message of the day", input: {} },
});
```

- The name is data: people rename it; never compare it.
- A `one` thing is made again after a delete; a thing people may remove for good is no `one` thing.

```ts
// team/test/server.test.ts
describe("the message of the day", () => {
  it("is made in Pi when its kind registers", async () => {
    const one = await w.host.get(OneThing, { kind: MotdKind.name }, context);
    await until(one.thing, (thing) => thing !== "", within("the one thing", context));
  });
});
```

See: target [§3](target-api.md#3-things-definething), [§8](target-api.md#things-a-workspace-is-made-with) (its last
paragraph).

### I want to tell holders something happened: events

An event is a fire-and-forget member: nothing is stored, a holder not listening misses it. Every caller's object hands
out the same source, from one `local` object per thing, so admission still decides who hears it; the method that
changes state emits after its write committed.

```ts
// tally/counting.ts
// One tally's counting, shared by every caller's object: the add and the event it fires after the add committed.
import { event, type FacetHost, int, local, method, obj, type P4Principal, str } from "@earendil-works/p4/v1";
import { Counted } from "./contract.ts";
import { TallyStore } from "./store.ts";

/** Tally `tally`'s counting: `add` writes, then fires `counted` to every caller granted it. */
export const TallyCounting = local("tally.counting", {
  version: 1,
  params: { tally: str() },
  members: {
    counted: event(Counted),
    add: method(obj({ by: int() }), int()),
  },
});

/** Serves `TallyCounting` on `host`. */
export function serveCounting(host: FacetHost<P4Principal>): void {
  host.serve(TallyCounting, ({ tally }, self) => {
    const store = self.get(TallyStore, {});
    const counted = self.events<{ count: number }>();
    return {
      counted,
      add: async ({ by }, ctx) => {
        const count = await store.add({ tally, by }, ctx);
        counted.emit({ count });                     // after the write committed
        return count;
      },
    };
  });
}
```

```tsx
// tally/tally-view.tsx
  useEvents(read?.counted, ({ value }) => setFlash(value.count));   // someone counted: flash the number
```

- Emit after the commit, never before: a listener that reads state must find the write.
- A tick gives an event like any member (`gives: ["counted"]`); in `implement` it is a builder (`counted: () => …`).
- Events are no queue: for "what happened while I was away" keep state.
- On the page `useEvents(member, listener)` calls the latest listener while mounted; on a worker
  `await ref.counted.on(listener, ctx)` listens until `ctx` ends (the test below).

```ts
// tally/test/server.test.ts
  it("fires counted after the add, to a reader", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      const heard: number[] = [];
      await ref.counted!.on(({ value }) => heard.push(value.count), ctx);
      await ref.add!({ by: 3 }, ctx);
      await until(ref.count!, () => heard.length === 1, within("the event", ctx));
      assert.deepEqual(heard, [3]);
    });
  });
```

See: target [§3 "Events"](target-api.md#3-things-definething), [§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store);
tutorial [ch13b](tutorial/13b-polls.md).

### I want to change a kind after it shipped

A kind has one version, its Chord contract's (members and ticks together). The next version is `Kind.evolve(edits,
data?)`: Chord's member and tick edits, and the things layer's data that changes with it (`for` of a new tick, new
default ticks). Its plugin then serves the newest kind; older holders keep working through `accepts` where a member
they know changed.

```ts
// tally/contract-v2.ts
export const TallyKind = TallyKindV1.evolve(
  (e) => e.addMethod("reset", obj({}), obj({})).addTick("clear", { label: messages.message("tickClear"), gives: ["reset"] }),
  { for: { clear: "people" } },
);
```

- Until p4's first lasting deploy, p4's own kinds change in place at version 1 (things-decisions 144); a third party's
  kind evolves from its first release.
- Tick rows follow the history: a renamed tick reads under its new name, a removed one counts for nothing.
- Renaming a member or changing its type needs `accepts` for the older version in `thingServer`; adding one doesn't.
- A plain member becoming given (or the reverse) is a new history base, a new `defineThing`: decide ticks in version 1.

```ts
// tally/test/contract-v2.test.ts
it("adds the Reset tick, giving reset, in a second version", () => {
  assert.equal(TallyKind.info.versions.length, 2);
  assert.deepEqual(ticksOf(TallyKind.contract).find(({ name }) => name === "clear")?.gives, ["reset"]);
});
```

See: target [§4 "Older holders"](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§23](target-api.md#23-data); tutorial [ch15](tutorial/15-under-the-hood.md).

### I want many kinds behind one contract: an interface

An interface is a contract many kinds implement, each from its own plugin; a consumer holds a thing through it
without naming its kind. Its owner registers it (`thingInterface`); a kind implements it with `implements`, its
contract the interface's members merged with its own.

```ts
// gauge/contract.ts
/** A meter, whatever measures it: its level, read through Read. */
export const MeterV1 = defineInterface("gauge.meter", {
  version: 1,
  state: { level: int({ min: 0, max: 100 }) },
  ticks: { read: { label: messages.message("tickRead"), gives: ["level"] } },
  defaultTicks: { everyone: ["read"], agents: ["read"] },
});

/** A meter set by hand: the interface's level and Read, plus its own Set. */
export const ManualMeter = defineThing("gauge.manual", {
  implements: MeterV1,
  version: 1,
  makers: "people",
  methods: {
    setLevel: method(obj({ level: int({ min: 0, max: 100 }) })),
    /** Sets the level to another meter's in the same workspace: refused unless the caller may read that one. */
    copyFrom: method(obj({ meter: str() })),
  },
  ticks: { set: { label: messages.message("tickSet"), for: "people", gives: ["read", "setLevel", "copyFrom"] } },
});
```

```ts
// gauge/alarm.ts
export function serveAlarm(host: FacetHost<P4Principal>): void {
  host.serve(GaugeAlarm, (_params, self) => {
    const asMeter = thingAs(self, MeterV1);                   // in the factory: the registries are its dependencies
    return {
      high: async ({ workspace, meter }, ctx) => {
        const held = await asMeter({ workspace, thing: meter }, ctx);   // the real object, admitted by its kind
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
// gauge/server.ts
  thingInterface(host, MeterV1);                               // one owner per interface: its history
```
```tsx
// gauge/web.tsx
  interfaceHeading(self, MeterV1, { title: messages.message("meter"), Icon: BuildIcon });
  thingPage(self, ManualMeter, { title: messages.message("manual"), Icon: BuildIcon, views: [] });
```
```ts
// gauge/worker.ts
  thingHarness(self, ManualMeter);
```

- One owner per interface; a kind implementing it registers on every host (else `not_on_this_host` there).
- A plain interface member stays plain: no kind tick may name it. A kind adds no members to an interface tick; it
  declares its own tick (Set above), which may give the interface's (Read).
- The kind comes from an authority (the caller's answer, the held list, `useLocate`), never from a list row.
- On the page: `useThingAs(MeterV1, workspace, thing)`; on the worker: `thingHarness(self, MeterV1, part)` over every
  implementing kind; Make: `makeTick(MeterV1)`.

```ts
// gauge/test/server.test.ts
  it("is held through the interface by server code", async () => {
    const ann = await k.person("Ann");
    const meter = await k.thingIn(k.pi);
    await k.tick(k.pi, meter, { kind: "person", person: ann.id }, "set", true);
    await k.holding(ann, k.pi, meter, (ref, ctx) => ref.setLevel!({ level: 95 }, ctx));
    const alarm = await k.host.get(GaugeAlarm, {}, context);
    assert.equal(await alarm.high({ workspace: k.pi, meter }, context), true);
  });
```

See: target [§7](target-api.md#7-interfaces-one-contract-many-kinds); tutorial
[ch09](tutorial/09-interfaces-machines.md).

---

## Workspaces

### I want a workspace kind

A workspace kind is data (`defineWorkspace`), hooks on the server (`workspaceServer`) and a look on the page
(`workspacePage`); every workspace has the same contract, `Workspace`. Default ticks here are workspace ticks: Make
(`makeTick(Kind)`), `link`, `hide`, `rename`; everyone present is let in without any.

```ts
// team/contract.ts
/** A team: a workspace kind with a view of its own, `team.board`. */
export const Team = defineWorkspace("team.team", {
  leaf: false,
  makers: "people",
  input: obj({ quiet: opt(bool()) }),
  defaultTicks: {
    everyone: [makeTick(NotesKind), "link", "hide", "rename"],
    agents: [makeTick(NotesKind)],
  },
  showsPeople: true,
  showsThings: true,
  views: ["team.board"],
});
```
```ts
// team/server.ts
  workspaceServer(host, Team, {
    /** Before the team's commit: a quiet team starts with things from above hidden (written in the same commit). */
    making: async ({ input }) => (input.quiet === true ? { showsThings: false } : {}),
  });
```
```tsx
// team/web.tsx
  workspacePage(self, Team, {
    title: messages.message("team"),
    Icon: GroupIcon,
    views: [{ view: "team.board", title: messages.message("board"), View: TeamBoard }],
  });
```

- `making` answers what is written in the make's commit: `showsThings`, `showsPeople`, `view`, `without`, the things
  it is made with (`things`, each `fixed` or a starter thing) and `requires`, rechecked in the commit. It resolves its
  input inside itself and answers none; work after the commit is its `made`, retried until it succeeds.
- `leaf: true` holds no workspaces (a session); `madeIn` lists the parent workspace kinds by name.
- Its `views` ids are registered exactly by its `workspacePage`, in that order; the first is its own view.
- Manage people and Manage ticks are never in `defaultTicks.agents`; the maker gets every workspace tick that fits.
- Custom state goes into a fixed thing inside it (`making`'s `things` with `fixed: true`: made in the workspace's own
  commit, never removed, moved or linked elsewhere; target §8, "Things a workspace is made with"), not onto the
  workspace. The coding app's project does so with its make input: `things: [{ kind: SessionDefaultsKind, name:
  "Defaults", input: { defaults }, fixed: true }]`, its folder the start of every session made in it.

```ts
// team/test/server.test.ts
describe("the team workspace kind", () => {
  it("starts a quiet team without things from above, in its make's commit", async () => {
    const things = await w.host.get(Things, {}, context);
    const { workspace } = await makeWorkspace(things, Team, { workspace: pi, name: "Quiet", input: { quiet: true }, by: BY }, context);
    const team = await w.host.get(Workspace, { workspace }, context);
    assert.equal(team.info.value.showsThings, false);
    assert.equal(team.info.value.kind, Team.name);
  });
});
```

See: target [§8 "A workspace kind"](target-api.md#a-workspace-kind); tutorial [ch05](tutorial/05-workspaces.md).

### I want an app

An app draws the whole main area for a path and a focus, its own way. Anchor it to a workspace kind (`root`): it
draws wherever a workspace of that kind is on the address's path. It gets the path rows from Pi (inert ancestors
named), the focus, and its own piece after `-`, and decides what the focus shows.

```ts
// team/contract.ts
/** The hub: the team app's root kind. Its teams below draw in the team app. */
export const Hub = defineWorkspace("team.hub", {
  leaf: false,
  makers: "people",
  input: obj({}),
  defaultTicks: { everyone: [makeTick(Team)] },
});
```
```ts
// team/server.ts
  workspaceServer(host, Hub, {});                            // no hooks: registered, so it can be made
```
```tsx
// team/web.tsx
  workspacePage(self, Hub, { title: messages.message("hub"), Icon: GroupIcon });
  appView(self, { app: "team.hub", title: messages.message("hub"), Icon: GroupIcon, root: Hub, View: HubApp });
```
```tsx
// team/hub-app.tsx
export function HubApp({ root, focus, route }: AppProps) {
  const host = useViewHost();
  const { t } = useMessages(messages);
  const hub = useWorkspace(root ?? undefined, { follow: ["children"] });   // its root's level (none: Pi's, unused)
  const level = useWatch(hub.kind === "ready" ? hub.ref.children : undefined);   // whole, live
  const teams = (level?.rows ?? []).filter((row) => row.kind === Team.name).sort(compareNames);
  if (root === null) return <Text>{t("noHub")}</Text>;           // named where no hub is on the path
  return (
    <Stack direction="row" gap="medium">
      <Stack gap="xSmall">
        {teams.map((row) => (
          <Button key={row.id} hierarchy="tertiary"
            onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}>
            {row.name}
          </Button>
        ))}
      </Stack>
      {focus === null ? (
        <Stack gap="small">
          <Text>{t("pickOne")}</Text>
          <SettingsButton workspace={root} />
        </Stack>
      ) : (
        focus.kind === "workspace" && (
          <HostedView target={focus} view="team.board" piece={route.inner}
            onPiece={(piece, how) => (how === "push" ? route.go(undefined, piece) : route.replace(undefined, piece))} />
        )
      )}
    </Stack>
  );
}
```

- What draws: `?app=`, else `?view=` (no app), else the path's nearest anchored app, else the target's view by the
  order; what was picked is written into the address in place.
- Navigate inside the app with `useViewHost().openTarget(target)`: the full path, `?app=` kept, a history step. The
  View menu (`?view=`) and the app switcher are the ways out.
- The address names the full path from Pi; a guest of one team gets the app with the hub an inert path row, and the
  app shows them only what they are present in. Never build an address from an id alone: `openTarget` looks the path
  up.
- A global app (no `root`) draws anywhere `?app=` names it, and home draws the install's default or the first one.
- Every workspace kind is served with `workspaceServer`, hooks or not: one that isn't can't be made.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app), [§21 "Views and apps"](target-api.md#views-and-apps);
tutorial [ch12](tutorial/12-an-app.md).

### I want my app's sidebar to stay loaded

What an app shows on every screen (a sidebar, a phone's drawer) is held by the app's frame, at its root, for the app's
whole life; the sidebar only renders from it. Then a drawer closed and reopened, or a navigation inside the app, sends
nothing and shows its rows at once. Use the ordinary hooks in the frame and pass what they give by context.

```tsx
// coding/rail-tree.tsx, shortened: the frame holds each level the rail shows and the Active Selection
const LevelHolder = memo(function LevelHolder({ id, open, expanded, publish }: LevelHolderProps) {
  const hold = useWorkspace(id);
  const ref = hold.kind === "ready" ? hold.ref : undefined;
  const makes = useWatch(ref?.makes);
  const children = useWatch(open ? ref?.children : undefined)?.rows;   // followed while expanded
  useEffect(() => publish(id, { makes, children }), [id, makes, children, publish]);
  useEffect(() => () => publish(id, undefined), [id, publish]);
  return children?.filter((row) => row.kind !== SessionWorkspace.name).map((row) => (
    <LevelHolder key={row.id} id={row.id} expanded={expanded} publish={publish} open={expanded(row.id)} />
  ));
});
// a paged list on the app's own screen (`screen`), so one list serves every navigation inside the app
const active = useSelection(ActiveSessions, { under: root, screen: "coding.app" });
```
```tsx
// coding/coding-app.tsx: the frame around the sidebar and the main area
<RailTreeProvider focus={focus} path={path} rootPath={rootPath}>
  <AppFrame rail={<Rail />} start={focus === null}>{main}</AppFrame>
</RailTreeProvider>
```

- Expansion state lives in the frame too, so a reopened drawer shows the levels as the person left them.
- No cache of your own: the frame's holds are the page's (`useHeld`), shared with any other component asking the same.
- A paged list without `screen` belongs to the history entry and comes back with it: right for a view's own list,
  wrong for an app's chrome.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("An app holds what its persistent chrome shows").

### I want another transcript, or a header item, in the coding app

The coding app reads which transcript and composer a coding session uses, and the items its header adds, from its own
registry `CodingSessionParts` (`/v1/web`). Contribute an entry from your web facet.

```tsx
// branch/web.tsx: a chip in every coding session's header
import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts } from "@earendil-works/p4/v1/web";
import { BranchChip } from "./branch-chip.tsx";                     // ({ session }) => ...

export default defineFacet((_host, self) => {
  self.contribute(CodingSessionParts, [{ slot: "header", id: "branch.chip", Item: BranchChip }]);
});
```

- `transcript` and `composer` take the first entry by plugin name, else the transcript plugin's; `header` takes every
  entry in plugin order, after the gear.
- A transcript gets `TranscriptProps` with `onShown`: call it with the newest answer's time shown, and the frame marks
  the session read.
- With a preference of your own, contribute a watchable holding your entry only while it is on.
- What renders inside any transcript (a tool's card, an entry kind's renderer) is `toolCard` and `entryRenderer`.

See: target [§20](target-api.md#20-writing-an-app-the-coding-app) ("The session frame"); tutorial
[ch12](tutorial/12-an-app.md).

### I want a settings screen per level in my app

An app shows one settings screen per level (its root, a level below, a session) in its own piece of the address, so
Back returns and a link names it. The screen is generic: one whole `useThings(level)`, and for each kind that stacks
`nearest` the thing that applies (its last row not hidden there), with where it comes from and its kind's Settings
part, read-only when it comes from above. Writing goes to the level: "Override here" makes one there through the
kind's own make step, "Use inherited" unlinks the one there.

```ts
// team/hub-route.ts: the app's piece: none is its main area, `~settings` the focused level's screen
export const hubRoute: RouteShape<"main" | "settings"> = {
  parse: (segments) =>
    segments[0] !== "~settings" ? { value: "main", inner: segments }
      : segments.length === 1 ? { value: "settings", inner: [] } : undefined,
  format: (value) => (value === "settings" ? ["~settings"] : []),
};
// team/web.tsx: appView(self, { app: "team.hub", ..., route: hubRoute }); a gear is route.go("settings")
```
```tsx
// team/level-settings.tsx, shortened: what applies at `level`, kind by kind
const listed = useThings(level);                                    // whole, live, nearest last
const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);         // /v1: each kind's stacking
const held = useWorkspace(level);
const ws = held.kind === "ready" ? held.ref : undefined;
const makes = useWatch(ws?.makes);
const applies = new Map<string, ThingListRow | undefined>();
for (const row of listed.kind === "ready" ? listed.rows : [])
  if (!row.hidden && kinds?.[row.kind]?.stacking === "nearest") applies.set(row.kind, row);
for (const kind of makes ?? [])                                     // makeable with none applying: still listed
  if (kinds?.[kind]?.stacking === "nearest" && !applies.has(kind)) applies.set(kind, undefined);

// one kind's entry
const here = row !== undefined && row.from === null;
{row === undefined ? <Text>{t("noneApplies")}</Text> : <>
  <FromLabel from={row.from} />
  <ThingPart workspace={level} thing={row.id} part="Settings" readOnly={!here} />
</>}
{!here && mayMake(makes, { name: kind }) &&                        // Override here: the kind's own make step
  <AddThing workspace={level} of={{ of: "thing", name: kind }} onAdded={close} onClose={close} />}
{here && !row.fixed && ws && withTicks(ws, "link") &&               // Use inherited
  <Button onClick={() => action.run((ctx) => ws.unlinkThing({ thing: row.id }, ctx))}>{t("useInherited")}</Button>}

// From above: the management listing, bare rows too, a Hide switch each (disabled without Hide)
const above = useManagedThings(level, { from: "above" });
```

- Read the effective thing as `useThings`' last row **not hidden**: a Hide holder's list carries the rows hidden there.
- A thing from above is edited on its own level's screen; here its part gets `readOnly`.
- Keep Override here offered where nothing applies (none made yet, the one above hidden): no thing applying never
  means none may be made. The store keeps one per workspace for a `nearest` kind, so two pages racing make one.
- A fixed thing (a project's Defaults) offers no "Use inherited".
- The screen's title reads the level's `info` in a component of its own: `info` changes with every activity report,
  and the lists shouldn't re-render with it.
- A thing the app hosts has no level screen: its gear opens its own Settings face, `openTarget(target, { kind: "settings" })`.

See: target [§20 "Flat settings screens"](target-api.md#flat-settings-screens),
[§18](target-api.md#18-reusing-built-ins) (`ThingPart`'s `readOnly`); tutorial [ch12](tutorial/12-an-app.md).

### I want people to move a workspace

A workspace moves with everything below it in one commit: `moveWorkspace({ workspace, to })` on its parent's
`Workspace`, with Link there and at `to`. Ids, links, ticks and transcripts stay; what came down from the old place
stops and the new place's starts. On the page, don't call it bare: `MoveDialog` picks a destination and shows what
the move takes first (`moveReport`), and `useMoveDrop` is the one rule for a drop (moves at once with an Undo when
nothing is lost, else the dialog). `useWorkspaceDrag` gives the rows' drag props.

```tsx
// team/team-rows.tsx: a team's workspaces, each a drag source and a drop target (`path`: the ids from Pi to the team)
export function TeamRows({ team, path }: { readonly team: string; readonly path: readonly string[] }) {
  const held = useWorkspace(team);
  const level = useWatch(held.kind === "ready" ? held.ref.children : undefined);
  const moves = useMoveDrop();
  const drag = useWorkspaceDrag((item, target) => moves.drop({ ...item, to: target.workspace, toName: target.name }));
  // Move to's dialog is the list's, not the row's: the row leaves when the move commits, and a step after it that
  // fails must still show its refusal.
  const [moving, setMoving] = useState<ChildRow | undefined>(undefined);
  return (
    <Stack gap="xSmall">
      {moves.view /* the dialog, or the notice of a move made at once */}
      {moves.error === undefined ? null : <Text>{moves.error}</Text>}
      {moving === undefined ? null : (
        <MoveDialog kind={moving.kind} onClose={() => setMoving(undefined)} parent={team} workspace={moving.id} />
      )}
      {(level?.rows ?? []).map((row) => (
        <TeamRow drag={drag} key={row.id} onMove={setMoving} path={path} row={row} team={team} />
      ))}
    </Stack>
  );
}

/** One row: Link there (its own hold) decides whether a workspace may be dropped on it. */
function TeamRow(props: {
  readonly team: string;
  readonly path: readonly string[];
  readonly row: ChildRow;
  readonly drag: WorkspaceDrag;
  readonly onMove: (row: ChildRow) => void;
}) {
  const { team, path, row, drag, onMove } = props;
  const here = useWorkspace(row.id);
  const link = here.kind === "ready" && withTicks(here.ref, "link") !== undefined;
  return (
    <span
      {...drag.source({ parent: team, workspace: row.id, kind: row.kind, name: row.name })}
      {...drag.target({ workspace: row.id, kind: row.kind, name: row.name, path: [...path, row.id], link })}
    >
      {row.name}
      <Button onClick={() => onMove(row)}>Move to…</Button> {/* on the phone, and from a menu */}
    </span>
  );
}
```

- The report names only what the caller may see (lost things where they are let in on them, people where they see
  people), counts the rest, and counts each plugin's stored choices naming a lost thing (`ThingReferences`).
- Stored choices aren't rewritten: a session's location on a machine that no longer comes down reads as unavailable
  until re-picked. Uses of groups managed by a workspace the moved one leaves are removed in the same commit.
- An open page on something that moved follows its new path in place; a cold link to the old path is Not available.
- The drag uses pointer events (mouse and pen); on a phone, offer Move to (the dialog) instead.

```ts
// team/test/server.test.ts
it("moves a team with its notes, after a report that says what it takes", async () => {
  const hub = await w.host.get(Workspace, { workspace: hubId }, context);
  const linked = withTicks(hub, "link")!;
  const report = await linked.moveReport({ workspace: team, to: otherHub }, context);
  assert.deepEqual(report.things, []);
  await linked.moveWorkspace({ workspace: team, to: otherHub }, context);
  const moved = await w.host.get(Workspace, { workspace: team }, context);
  assert.equal(moved.info.value.parent, otherHub);
});
```

See: target [§8 "Moving a workspace"](target-api.md#moving-a-workspace); tutorial
[ch05](tutorial/05-workspaces.md#moving-a-workspace).

### I want a line of my own in the Move dialog

A workspace kind's plugin adds a step to moves of its workspaces with `moveOption`: asked before the move with where
it goes, its `offer` answers a line with a checkbox (on or off at first) and the step run after the move, or nothing.
It is data, not a component, so `useMoveDrop` can ask it before it decides to move at once. The sessions plugin's
offers a moved session its new place's folder.

```ts
// team/web.tsx
  moveOption(self, {
    kinds: [Team.name],
    /** A team moved into another hub takes that hub's board layout, if the hub has one and the team doesn't. */
    offer: async ({ workspace, to, host }, ctx) => {
      const layout = await hubLayout(host, to, ctx);             // a read through `host.get`, released after
      if (layout === undefined) return undefined;
      return {
        label: messages.message("takeLayout", layout.name),
        byDefault: true,
        run: (runCtx) => setTeamLayout(host, workspace, layout.id, runCtx),
      };
    },
  });
```

- Offer only what the mover may do: check their ticks in `offer` (`withTicks`), so the line never promises a step
  that will be refused. A step refused anyway shows its error in the dialog; the move stands.
- `run` runs after the move committed, in order with the other chosen steps; it is checked as any call.
- An offer that is on by default makes a drop open the dialog instead of moving at once.

```ts
// team/test/web.test.ts (browser, on the move probe): the line shows, on at first, and its step ran
await w.probe("dialog", { w: hub, ws: team, kind: Team.name, to: otherHub });
await w.shows(`[data-things-move-option="takeLayout"][data-checked]`);
await w.page.browser.click("[data-things-move-confirm]");
```

See: target [§8 "Moving a workspace"](target-api.md#moving-a-workspace),
[§19](target-api.md#19-registries-and-extension-points-per-host) (`MoveOptions`);
the sessions plugin's `follow-folder.ts`.

---

## Making things

### I want to make a thing from server code

Server code is trusted: `makeThing(things, Kind, { workspace, name, input, by }, ctx)` makes it in any workspace, and
`makeWorkspace` a workspace right below one. `by` says who it is for: the person it acts for, or the plugin (an
automated source, cleaned up with it).

```ts
// team/filing.ts
/** Who the plugin's own makes are by: the plugin (an automated source, cleaned up with it). */
const BY = { kind: "plugin", plugin: "@earendil-works/p4-team" } as const;

/** Files a notebook named `name` with first note `text` in `workspace`; answers its id. */
export async function fileNotebook(
  things: Reference<typeof Things>,
  { workspace, name, text }: { readonly workspace: string; readonly name: string; readonly text: string },
  ctx: Context,
): Promise<string> {
  const { thing } = await makeThing(things, NotesKind, { workspace, name, input: { text }, by: BY }, ctx);
  return thing;
}
```

- `by` is never taken from a `ctx` that passed through another plugin's store; hooks get theirs as an argument.
- The make runs the kind's `making` and checks the input against the kind's schema, as any make.
- Where the workspace id comes from is your plugin's business (a setting, a hook's argument): server code has no
  "current workspace".

```ts
// team/test/server.test.ts
describe("filing from server code", () => {
  it("makes a notebook as the plugin, with its first note", async () => {
    const things = await w.host.get(Things, {}, context);
    const thing = await fileNotebook(things, { workspace: pi, name: "Inbox", text: "hello" }, context);
    const store = await w.host.get(ThingsStore, {}, context);
    const { person, name } = await store.machineOwner({}, context);
    const first = await w.host.root(
      async (ctx) => {
        const read = withTicks(await ctx.get(NotesKind.contract, { workspace: pi, thing }), "read");
        return (await read!.page({}, ctx)).rows[0]?.text;
      },
      context,
      { principal: { kind: "person", id: person, name } },
    );
    assert.equal(first, "hello");
  });
});
```

See: target [§8 `makes` and `make`](target-api.md#makes-and-make).

### I want to make a thing from the page

On the page a person makes as themselves: `useMakeIn()` answers `makeIn(workspace, Kind, { name, input }, ctx)`, the
same checks as the add dialog. Offer it only while the workspace's `makes` offers the kind.

```tsx
// team/new-notebook.tsx
export function NewNotebook({ workspace }: { readonly workspace: string }) {
  const held = useWorkspace(workspace);
  const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
  const sheet = useSheet();
  const makeIn = useMakeIn();
  const host = useViewHost();
  const action = useAction();
  const [name, setName] = useState("");
  const { t } = useMessages(messages);
  if (makes === undefined || !mayMake(makes, NotesKind)) return null;
  const make = () =>
    action.run(async (ctx) => {
      const { thing } = await makeIn(workspace, NotesKind, { name, input: {} }, ctx);
      host.openTarget({ kind: "thing", workspace, thing });   // the page navigates; a host shows it its way
      sheet.close();                     // a navigation's page took the sheet's entry and closed it; else this does
    });
  return (
    <>
      <Button data-team-new onClick={() => sheet.open("new-notebook")}>{t("newNotebook")}</Button>
      {sheet.isOpen("new-notebook") && (
        <SheetFrame title={t("newNotebook")} onClose={() => sheet.close()}>
          <Stack gap="small">
            <Input aria-label={t("name")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
            <Button hierarchy="primary" pending={action.pending} disabled={name.trim() === ""} onClick={make}>
              {t("make")}
            </Button>
            {action.error && <Text role="alert">{action.error}</Text>}
          </Stack>
        </SheetFrame>
      )}
    </>
  );
}
```

- `mayMake(makes, Kind)` decides whether to draw the button; the server checks again at the commit.
- A workspace kind is made with the parent's `Workspace.makeWorkspace({ kind, name, input })`.
- `AddThing { workspace, of?, onAdded, onClose }` is the built-in dialog: make what `makes` offers, link what may be
  linked.

See: target [§8](target-api.md#makes-and-make), [§18](target-api.md#18-reusing-built-ins); tutorial
[ch04](tutorial/04-making-things.md).

---

## People and Who may

### I want an invite button

`Workspace.invite({ name, role, uses?, expires?, group? })` answers the link's path (its secret after `#`); the page
adds its origin. It is given by Manage people, so `withTicks(ws, "managePeople")` decides whether to draw anything.

```tsx
// team/invite-button.tsx
export function InviteButton({ workspace }: { readonly workspace: string }) {
  const held = useWorkspace(workspace);
  const manage = held.kind === "ready" ? withTicks(held.ref, "managePeople") : undefined;
  const [url, setUrl] = useState<string>();
  const action = useAction();
  const { t } = useMessages(messages);
  if (manage === undefined) return null;
  return (
    <Stack direction="row" gap="xSmall">
      <Button data-team-invite onClick={() => action.run(async (ctx) => {
        const { url: path } = await manage.invite({ name: "", role: "member" }, ctx);
        setUrl(`${location.origin}${path}`);
      })}>
        {t("invite")}
      </Button>
      {url !== undefined && <CopyButton value={url} />}
    </Stack>
  );
}
```

- `role`: `"member"` or `"guest"`; a guest joins the workspace's Guests group, never Everyone here.
- Links expire (7 days by default, at most 90); a one-use link is spent by its redemption.
- `Invite { workspace, onClose }` is the built-in dialog (role, uses, expiry, group).

See: target [§10](target-api.md#10-people-persons-groups-invites); tutorial [ch06](tutorial/06-people.md).

### I want a view of a person or a group

The things plugin's `things.person` and `things.group` are the default pages of persons and groups (Who is here's
names and Super Admin's tabs open them). A plugin adds another view of them with `personView` or `groupView`; the
View menu then lists both, and a plugin before the things plugin by name comes first.

```tsx
// team/web.tsx: a badge view of persons, beside the built-in page
personView(self, { view: "team.badge", title: messages.message("badge"), View: Badge });

function Badge({ workspace, person }: PersonViewProps) {
  const located = useLocate({ workspace, person });          // their row as Who is here shows it (the page host's hold)
  if (located.kind !== "ready" || located.placement !== "people") return null;
  return (
    <Stack gap="small">
      <Heading level={1} size={3}>{located.row.name}</Heading>
      <PersonDetails person={person} />                        {/* their own details: themself and the owners only */}
    </Stack>
  );
}
```

- A person present only through a group is located through it (`located.through`, the group's id) for whoever may
  see that group's members.
- `usePerson(person)` is the person's own object (`info`, `groups`, `renamePerson`) for themself and the owners; hold
  it only for them (`useMe()`), as `PersonDetails` does.
- A person or group has no Settings face.

See: target [§10](target-api.md#10-people-persons-groups-invites); tutorial [ch06](tutorial/06-people.md).

### I want a Who may form of my own

`useWhoMay(workspace, thing, { ticks, parties })` is the Who may table without its look: lines (one per party) with a
cell per tick, each saying its effect and what a switch may do. `toggle(party, tick, on)` writes the one cell so the
effect becomes `on`.

```tsx
// team/write-switches.tsx
export function WriteSwitches({ workspace, notebook }: { readonly workspace: string; readonly notebook: string }) {
  const form = useWhoMay(workspace, notebook, { ticks: ["write"], parties: ["person"] });
  const action = useAction();
  const text = useMessageText();
  if (form.kind !== "ready") return null;
  return form.lines.map((line) => {
    const cell = line.cells.write;
    if (cell === undefined) return null;
    return (
      <SelectionControlAndLabel
        key={partyKey(line.party)}
        control={
          <Switch.Root
            data-team-may-write={line.key}
            checked={cell.effective}
            disabled={cell.effective ? !cell.canTurn.off : !cell.canTurn.on}
            title={cell.reason === undefined ? undefined : text(cell.reason)}
            onCheckedChange={(on) => action.run((ctx) => form.toggle(line.party, "write", on, ctx))}
          >
            <Switch.Thumb />
          </Switch.Root>
        }
      >
        {line.label}
      </SelectionControlAndLabel>
    );
  });
}
```

- Draw what the cell says (`effective`, `canTurn`, `reason`); the server computes it, the page never adds up routes.
- Off withholds when another route gives the tick, else clears; on gives, or clears a ✕.
- `<ShareAndTicks workspace thing />` is the full table (cards on a phone).

See: target [§11 "The forms, three layers"](target-api.md#the-forms-three-layers); tutorial
[ch07](tutorial/07-who-may.md).

### I want an object only owners hold

An object outside the things layer that only owners may hold declares `admission: obj({})` and is served with
`{ admit: admitOwner }`: admitted while the caller has the owner flag, live; every other person, guest, agent and the
server are denied.

```ts
// team/team-settings.ts
export const TeamSettings = remote("team.settings", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: { quietByDefault: bool() },
  methods: { setQuietByDefault: method(obj({ quiet: bool() })) },
});

/** Serves `TeamSettings` on `host`, owners only. */
export function serveTeamSettings(host: FacetHost<P4Principal>): void {
  host.serve(
    TeamSettings,
    (_params, _principal, _admitted, self) => {
      const store = self.get(TeamStore, {});
      const row = self.liveQuery(store.settings.all, {}, { first: 1 });
      return {
        quietByDefault: self.derive([row], ([{ rows }]) => rows[0]?.quietByDefault ?? false),
        setQuietByDefault: ({ quiet }, ctx) => store.setQuietByDefault({ quiet }, ctx),
      };
    },
    { admit: admitOwner },
  );
}
```

- No check of who calls inside the factory: admission already decided.
- An install-wide setting everyone reads but owners write is a tick instead (`DefaultApp`'s `set`).

```ts
// team/test/server.test.ts
describe("the owners' team settings", () => {
  const holds = (principal: P4Principal) =>
    w.host.root(
      async (ctx) => {
        try {
          return (await ctx.get(TeamSettings, {}, { readyTimeout: 500 })).quietByDefault.value === false;
        } catch (error) {
          if (isChordError(error) && error.code === "forbidden") return false;
          throw error;
        }
      },
      context,
      { principal },
    );

  it("admits the owner and refuses anyone else", async () => {
    const store = await w.host.get(ThingsStore, {}, context);
    const owner = await store.machineOwner({}, context);
    const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
    assert.equal(await holds({ kind: "person", id: owner.person, name: owner.name }), true);
    assert.equal(await holds({ kind: "person", id: leo, name: "Leo" }), false);
  });
});
```

See: target [§10 "Owner-only objects"](target-api.md#10-people-persons-groups-invites).

### I want to check a caller's ticks from server code

A kind's method never checks access to its own thing again: what isn't granted isn't on the object. A method that
names another thing (Files names a machine; here, a meter copying another's level) checks the caller's answer there:
`givesTo(self, workspace, caller)` live, declared in the factory, or `things.answerOf(...)` once.

```ts
// gauge/server.ts
    implement: ({ thing, workspace, caller, self }) => {
      const store = self.get(GaugeStore, {});
      const gives = givesTo(self, workspace, caller);           // the caller's answers here, live
      return {
        level: () =>
          self.derive([self.liveQuery(store.levels.of, { meter: thing }, { first: 1 })], ([{ rows }]) => rows[0]?.level ?? 0),
        setLevel: ({ level }, ctx) => store.setLevel({ meter: thing, level }, ctx),
        // A method naming another thing checks the caller's answer there; its own thing needs no check.
        copyFrom: async ({ meter }, ctx) => {
          if (!(gives.value[meter]?.ticks.includes("read") ?? false)) {
            throw forbidden(`gauge: you may not read ${meter}`, { message: messages.message("mayNotRead") });
          }
          const [row] = (await store.levels.of.page({ meter }, 1, ctx)).items;
          return store.setLevel({ meter: thing, level: row?.level ?? 0 }, ctx);
        },
      };
    },
```

- A stream that must end when the caller loses a tick holds `abortWhenLost(ref, member, controller, ctx)`.
- Server code of other plugins reads ticks, never writes them: `Workspace.setTick` is the one write.
- The refusal says it for both: English for logs and agents, a message for people.

```ts
// gauge/test/server.test.ts
describe("a method naming another thing", () => {
  it("copies another meter's level only when the caller may read that meter", async () => {
    const ann = await k.person("Ann");
    const [mine, other] = [await k.thingIn(k.pi), await k.thingIn(k.pi)];
    const annParty = { kind: "person", person: ann.id } as const;
    await k.tick(k.pi, mine, annParty, "set", true);
    await k.tick(k.pi, other, annParty, "set", true);
    await k.holding(ann, k.pi, other, (ref, ctx) => ref.setLevel!({ level: 40 }, ctx));
    await k.tick(k.pi, other, annParty, "set", false);
    await k.tick(k.pi, other, annParty, "read", false);
    await k.holding(ann, k.pi, mine, async (ref, ctx) => {
      await refused(ref.copyFrom!({ meter: other }, ctx), "forbidden", "mayNotRead");
    });
    await k.tick(k.pi, other, annParty, "read", true);
    await k.holding(ann, k.pi, mine, async (ref, ctx) => {
      await ref.copyFrom!({ meter: other }, ctx);
      await until(ref.level!, (level) => level === 40, within("the copied level", ctx));
    });
  });
});
```

See: target [§4](target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§11](target-api.md#11-ticks-who-may).

---

## Lists and rows

### I want a list of things in a view

`useThings(workspace, { of?, from? })` lists the things linked in a workspace or coming down to it that the reader is
let in on, whole and live, nearest last; the page sorts them by name to show them (`compareNames`). Every screen
asking the same list shares one.

```tsx
// team/team-board.tsx
export function TeamBoard({ workspace }: WorkspaceViewProps<undefined>) {
  const notebooks = useThings(workspace, { of: NotesKind });
  const narrow = useNarrowViewport();
  const host = useViewHost();
  const { t } = useMessages(messages);
  return (
    <Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
      <Stack direction="row" gap="small">
        <NewNotebook workspace={workspace} />
        <InviteButton workspace={workspace} />
        {narrow && <SettingsButton workspace={workspace} />}
      </Stack>
      {notebooks.kind === "denied" || notebooks.kind === "failed" ? (
        <Text>{t("denied")}</Text>
      ) : notebooks.kind === "loading" ? (
        <Text>{t("loading")}</Text>
      ) : (
        <div className={styles.grid}>
          {[...notebooks.rows].sort(compareNames).map((row) => (
            <Button key={row.id} data-team-notebook={row.id}
              onClick={() => host.openTarget({ kind: "thing", workspace, thing: row.id })}>
              {row.name}
            </Button>
          ))}
        </div>
      )}
      {!narrow && <WhatIsHere workspace={workspace} />}
    </Stack>
  );
}
```

- No counts and no "first 100": a workspace's things come whole (tens at most); draw `rows`.
- `useManagedThings` adds bare rows (things the reader manages but isn't let in on) for Hide, Link and Manage ticks
  holders; `useLinkable` what may be linked here. `useThings` never carries bare rows.
- A row's `fixed`, `available` and `from` say what to offer: no Remove on a fixed thing, where it comes from with
  `<FromLabel from={row.from} />` (`null`: set here).
- `of` takes a kind or an interface token; the hook sends its name.

See: target [§14](target-api.md#14-lists-finding-things); tutorial [ch05](tutorial/05-workspaces.md).

### I want the workspaces below, or the reader's topmost ones

A workspace's hold has its level: `useWorkspace(workspace)`'s `children`, the workspaces right below that the reader is
present in or on their way through (inert: a level that opens nothing), whole and live, followed only while followed:
the hold names it (`{ follow: ["children"] }`), so the level comes with the workspace's first answer.
`useWorkspace()` holds Pi, whose children are the reader's topmost places. Archived ones are their own list, the fold:
`useArchived(workspace)`.

```tsx
// team/overview.tsx
export function Overview({ workspace }: WorkspaceViewProps<undefined>) {
  return (
    <Stack gap="medium">
      <Workspaces workspace={workspace} />
      <WhoIsHere workspace={workspace} />
    </Stack>
  );
}

/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
  return <Workspaces workspace={path.at(-1)?.id} />;
}

/** The workspaces right below `workspace` (Pi when left out), by name; a click opens one in its own view. */
function Workspaces({ workspace }: { readonly workspace?: string }) {
  const held = useWorkspace(workspace, { follow: ["children"] });                  // the level comes with the hold
  const level = useWatch(held.kind === "ready" ? held.ref.children : undefined);   // whole, live
  const host = useViewHost();
  const { t } = useMessages(messages);
  if (held.kind === "denied") return <Text>{t("denied")}</Text>;
  if (level === undefined) return <Text>{t("loading")}</Text>;
  return (
    <Stack gap="xSmall">
      {[...level.rows].sort(compareNames).map((row) =>
        row.presence.kind === "present" ? (
          <Button key={row.id} hierarchy="tertiary" data-team-workspace={row.id}
            onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}>
            {row.name}
          </Button>
        ) : (
          <Workspaces key={row.id} workspace={row.id} />            // inert: the places below it in its stead
        ),
      )}
    </Stack>
  );
}
```

- Children and things are separate questions: a workspace is no thing.
- Big trees expand on demand: each open node watches its own `children`; a closed one and a closed fold hold none.
- Open a row with `useViewHost().openTarget(...)`: the page navigates, a host (Super Admin's tab, an app) shows it
  its way.

See: target [§14](target-api.md#14-lists-finding-things), [§21](target-api.md#21-views-routes-and-super-admin).

### I want one thing by id

`useThing(Kind, workspace, thing)` and `useWorkspace(workspace)` answer `loading`, `denied` or `ready` with the
person's reference; `useLocate({ workspace, thing? })` answers where a target sits (its path and row) for a deep link,
one identical `denied` for everything no list would show.

```tsx
// team/new-notebook.tsx
  const held = useWorkspace(workspace);
  const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
```

- Never page through lists to find one id: `useLocate` is a keyed read.
- `denied` names nothing: a page shows it the same for gone, hidden and never let in.

See: target [§5](target-api.md#5-a-things-page-side-thingpage), [§14 "Locating a target by id"](target-api.md#14-lists-finding-things).

---

### I want a mark that only rises (a read-at)

A person's "read up to" on a row is a number mark declared rising: a set below the stored value is refused at the
write's turn, so a stale tab or device can't move it back, and setting the stored value again writes nothing. The
sessions plugin's `ReadAt` is one; a plugin of yours declares its own the same way.

```ts
// tally/contract.ts: the last count a person has seen on a tally, per person and tally
export const SeenAt = defineMark("tally.seen-at", int({ min: 0 }), 0, { rises: true });
// tally/server.ts
serveMarks(host, [SeenAt]);
// the page, whatever shows the tally: the newest value shown. A lower one is refused as invalid with the message key
// "markBelow" (`messageOf` from /v1/web; no text to match): another tab saw further, so it is done, not an error
const marks = useHeld(MyMarks, {});
action.run((ctx) =>
  marks!.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx).catch((error: unknown) => {
    if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
  }),
);
```

- `rises` is for number schemas only (`int()`, `num()`); on any other the declaration throws.
- A row with no mark stored is at the fallback; a rising mark can't be set back to it (that is below too).
- Only what shows the row sets the mark, with the value it showed (the server's, never the page's clock).

See: target [§14 "Row facts, summaries and marks"](target-api.md#row-facts-summaries-and-marks), §20 "Sessions in
lists" (`ReadAt`).

### I want a list that shows a mark it doesn't filter by

Every row of a Selection, and every present child of a level, carries every mark its viewer has stored on it
(`row.marks`, by name). So a list that draws unread dots needs no filter on the read mark: it reads the mark from the
row. `markOf` and `SessionMark` from `/v1/web` do it for sessions.

```tsx
// a sidebar: the sessions right in a project, each with its status mark (unread among them), newest first
export const ProjectSessions = defineSelection("acme.project-sessions", {
  kinds: [SessionWorkspace], depth: "here", sort: [{ by: "touchedAt", dir: "desc" }],
});
const Mark = useComponent(SessionMark);         // once for the list, before any early return: one registry read
const rows = useSelection(ProjectSessions, { under: project });
rows.kind === "ready" && rows.rows.map((row) => (
  <button key={row.id} className={markOf(row) === "unread" ? styles.bold : undefined}>
    {Mark && <Mark row={row} />} {row.name}
  </button>
));
// a level's children: the same, from each present child's presence
children?.rows.map(
  (child) => child.presence.kind === "present" && Mark && <Mark key={child.id} row={child.presence} />,
);
```

- Take the component once per list (`useComponent(SessionMark)`): the token `<SessionMark row />` reads the components'
  registry where it mounts, once per row.
- A row never marked is never unread: no mark is written when a session is made.
- To list only the unread ones, filter on the server: `where: unread(ReadAt, SessionSummary.field("answeredAt"))`.

See: target §14 "Selections", §20 "Sessions in lists".

---

## The agent

### I want an agent tool for my kind

`thingHarness(self, Kind, (things, session) => part)` gives the session's agent tools for the things of the kind it
holds, called again whenever that list or a grant changes, also with none. Tools are behind code mode: each declares
`structuredOutputSchema` and returns `structuredOutput`; the model finds them with `searchTools` and calls them from
scripts.

```ts
// tally/worker.ts
export default defineFacet((_host, self) => {
  thingHarness(self, TallyKind, (things) => {
    if (things.length === 0) return {};                    // called with none too: the part checks
    const writable = things.filter((tally) => tally.granted.has("write"));
    return {
      namespace: { name: "tally", description: "Tallies: numbers people count up, with goals." },
      tools: [tallyList(things), ...(writable.length > 0 ? [tallyAdd(writable)] : [])],
      hooks: BIG_COUNTS,                                   // made once: the same objects install nothing
      prompt: {
        key: "tallies",
        render: () => things.map(({ ref }) => `${ref.name.value}: ${ref.count?.value ?? "?"}`).join("\n"),
      },
    };
  });
});
```
```ts
// tally/worker.ts
/** tally_add: counts a tally up. */
function tallyAdd(things: readonly Tally[]) {
  return defineTool({
    name: "tally_add",
    description: "Adds `by` (1 to 1000) to a tally you may count (`tally` from tally_list). Answers `{ count }`.",
    parameters: obj({ tally: str(), by: int({ min: 1, max: 1_000 }) }),
    structuredOutputSchema: obj({ count: int() }),
    execute: async ({ tally, by }, _api, context) => {
      const held = things.find(({ thing }) => thing === tally);
      if (held === undefined) throw invalid("args", `tally: you have no tally ${JSON.stringify(tally)} you may count (see tally_list)`);
      const write = withTicks(held.ref, "write");          // Count as it is now, not as offered
      if (write === undefined) throw forbidden(`tally: you may not count ${tally}`);
      const result = { count: await write.add({ by }, context) };
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}

/** A person's answer to a big count: whatever shows the question signals the parked call's task with it. */
export const BigCount = defineSignal({ name: "tally.big-count", version: 1, schema: obj({ allow: bool() }) });

/** The gate, made once: a `tally_add` of more than 100 waits for a yes, asked again on every wake. */
const BIG_COUNTS = [
  hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== "tally_add" || Number(call.arguments.by) <= 100) return undefined;
      const key = `${call.arguments.tally}:${call.arguments.by}`;  // other arguments, another question
      const answer = await api.readSignal(BigCount, key, context);
      if (answer === undefined) return { sleep: { signals: [BigCount.key(key)] } };   // parked
      if (answer.kind === "value" && answer.value.allow) return undefined;
      return { block: "tally: the count was not approved" };
    },
  }),
];
```

- Check for nothing held first: `if (things.length === 0) return {};`.
- Offer by `granted` as published; check again at the call (`withTicks(held.ref, "write")`): a tick taken back after
  the offer refuses the call.
- Names `<plugin>_<verb>`; ids come from `_list`, so descriptions stay fixed text; `replay: "safe"` on reads only.
- Refuse with `invalid("args", …)` (a wrong id, naming the list tool) or `forbidden(…)`; English, never a message.

Test it: [an agent tool](#i-want-to-test-an-agent-tool). See: target
[§6](target-api.md#6-a-things-harness-part-thingharness-behind-code-mode); tutorial [ch02](tutorial/02-agents-use-it.md).

### I want to put text in the agent's prompt

A part's `prompt` is one or more sections (`{ key, render }`), rendered before each request with live state. A
contribution tick (instructions' Use) is an ordinary tick whose holders' text the part renders.

```ts
// tally/worker.ts
      prompt: {
        key: "tallies",
        render: () => things.map(({ ref }) => `${ref.name.value}: ${ref.count?.value ?? "?"}`).join("\n"),
      },
```

- `render` reads state at use (`ref.count?.value`); the part isn't rebuilt for a new value.
- A part following live state that is no grant (a folder's files) gives `again: againWhen(watchables, decides)`.
- Prompts are plain English, never messages.

See: target [§6](target-api.md#6-a-things-harness-part-thingharness-behind-code-mode); tutorial
[ch08](tutorial/08-contributions.md).

### I want a hook while my kind is held (a gate)

A part's `hooks` are Durable hooks, in the kind's extension while a thing of the kind is held: a part called with none
installs none. A `beforeTool` hook passes a call (`undefined`), blocks it (`{ block }`) or parks it
(`{ sleep: { signals } }`) until an answer comes; every wake runs it again from the top.

```ts
// tally/worker.ts
      tools: [tallyList(things), ...(writable.length > 0 ? [tallyAdd(writable)] : [])],
      hooks: BIG_COUNTS,                                   // made once: the same objects install nothing
```
```ts
// tally/worker.ts
/** A person's answer to a big count: whatever shows the question signals the parked call's task with it. */
export const BigCount = defineSignal({ name: "tally.big-count", version: 1, schema: obj({ allow: bool() }) });

/** The gate, made once: a `tally_add` of more than 100 waits for a yes, asked again on every wake. */
const BIG_COUNTS = [
  hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== "tally_add" || Number(call.arguments.by) <= 100) return undefined;
      const key = `${call.arguments.tally}:${call.arguments.by}`;  // other arguments, another question
      const answer = await api.readSignal(BigCount, key, context);
      if (answer === undefined) return { sleep: { signals: [BigCount.key(key)] } };   // parked
      if (answer.kind === "value" && answer.value.allow) return undefined;
      return { block: "tally: the count was not approved" };
    },
  }),
];
```

- Make the hooks once (in the module, or per session): the same objects given again install nothing.
- Key the question by the arguments, so a yes never applies to another call; whatever shows the question hands the
  answer to the parked call with Durable's `harness.signal()` and the slot's task id. Who may answer is your plugin's.
- Hooks run in install order: the always-installed ones present at open, then every extension added later in the
  order added (kinds, a late always-installed one); image fitting runs last, so an image your `afterTool` returns is
  fitted. A gate can't rely on its place: a hook that rewrites the arguments may run after it.
- Let go, the gate is gone: a call it parked wakes and is checked again without it. Here `tally_add` goes with the last
  tally, so the call ends `tool_unavailable`; a tool that stays runs if the other gates pass.
- A throwing `beforeTool` blocks the call with its text, reported nowhere; any other throwing hook is reported naming
  your kind.

Test it: a hook is a function; call its `beforeTool` with the answer it reads.

```ts
// tally/test/worker.test.ts
  it("gives the big-count gate while a tally is held: it parks a big count until a person answers", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      const { beforeTool } = part.hooks![0]!.handlers as Pick<ToolHooks, "beforeTool">;
      const call = (by: number): ToolHookCall => ({
        type: "toolCall",
        id: "c1",
        name: "tally_add",
        arguments: { tally, by },
      });
      // The hook reads only the answer under its key.
      const answered = (state: SignalState<{ allow: boolean }> | undefined) =>
        ({ readSignal: async () => state }) as unknown as HookApi;
      assert.equal(await beforeTool(call(2), answered(undefined), context), undefined);
      assert.deepEqual(await beforeTool(call(500), answered(undefined), context), {
        sleep: { signals: [BigCount.key(`${tally}:500`)] },
      });
      const yes = { kind: "value", value: { allow: true } } as SignalState<{ allow: boolean }>;
      const no = { kind: "value", value: { allow: false } } as SignalState<{ allow: boolean }>;
      assert.equal(await beforeTool(call(500), answered(yes), context), undefined);
      assert.deepEqual(await beforeTool(call(500), answered(no), context), {
        block: "tally: the count was not approved",
      });
    });
  });
```

See: target [§12](target-api.md#12-approvals-and-policies-a-plugins-hooks); tutorial
[ch14](tutorial/14-approvals-and-more.md).

---

## The page

### I want a view for my kind, and its piece of the address

`thingPage` registers the kind's title, icon, views and Settings part; each view gets the person's reference and its
piece of the address (`route`). A view declares its piece's shape (`RouteShape`) and changes it with `route.go`
(a history step) or `route.replace`; it never writes the address.

```tsx
// tally/web.tsx
export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: BuildIcon });
  thingPage(self, TallyKind, {
    title: messages.message("kindTitle"),
    Icon: BuildIcon,
    views: [{ view: "tally.tally", title: messages.message("view"), area: "main", View: TallyView, route: TallyRoute }],
    Settings: TallySettings,
  });
  self.contribute(Translations, messages.translations);
});
```
```ts
// tally/tally-route.ts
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
// tally/tally-view.tsx
export function TallyView({ ref, route }: ThingViewProps<typeof TallyKind, TallyMode>) {
  const read = withTicks(ref, "read");                       // every tick of the kind includes Read
  const write = withTicks(ref, "write");                     // undefined without Count
  const count = useWatch(read?.count);
  const goal = useWatch(read?.goal);
  const [flash, setFlash] = useState(0);
  useEvents(read?.counted, ({ value }) => setFlash(value.count));   // someone counted: flash the number
  const action = useAction();
  const { t } = useMessages(messages);
  return (
    <Stack gap="small" data-tally={route.value}>
      {count === undefined || goal === undefined ? (
        <Text>{t("loading")}</Text>
      ) : (
        <Text data-tally-count={count} data-tally-flash={flash}>
          {goal > 0 && count >= goal ? t("reached", count) : route.value === "goal" ? t("progress", count, goal) : count}
        </Text>
      )}
      {write === undefined ? (
        <Text>{t("readOnly")}</Text>
      ) : (
        <Button data-tally-add pending={action.pending} onClick={() => action.run((ctx) => write.add({ by: 1 }, ctx))}>
          {t("add")}
        </Button>
      )}
      <Button hierarchy="tertiary" data-tally-mode onClick={() => route.go(route.value === "goal" ? "count" : "goal")}>
        {t("goal")}
      </Button>
      {action.error && <Text role="alert">{action.error}</Text>}
    </Stack>
  );
}
```

- The kind's `views` ids are registered exactly, in order; the first is its default.
- `thingPage` draws loading and denied itself: a view always has a reference.
- Narrow by tick (`withTicks`), watch state (`useWatch`), call through `useAction` from handlers, never in render.
- A malformed piece (parse answers `undefined`) falls back to the view's start with a replace.
- `data-<plugin>…` attributes on what a test finds.

```ts
// tally/test/tally-route.test.ts
it("parses and formats its two modes, and refuses any other piece", () => {
  assert.deepEqual(TallyRoute.parse([]), { value: "count", inner: [] });
  assert.deepEqual(TallyRoute.parse(["goal"]), { value: "goal", inner: [] });
  assert.equal(TallyRoute.parse(["goal", "x"]), undefined);
  assert.deepEqual(TallyRoute.format("goal"), ["goal"]);
  assert.deepEqual(TallyRoute.format("count"), []);
});
```

See: target [§5](target-api.md#5-a-things-page-side-thingpage),
[§21](target-api.md#the-address-the-base-owns-the-front-each-view-and-app-its-piece); tutorial
[ch12](tutorial/12-an-app.md).

### I want a view for a workspace

A workspace kind's own views come with its `workspacePage` ([a workspace kind](#i-want-a-workspace-kind)); a view on
every workspace of every kind is `workspaceView`, and with `kinds` a view on other plugins' workspace kinds only. Each
gets `{ workspace, route }`.

```tsx
// team/web.tsx
  workspaceView(self, { view: "team.overview", title: messages.message("overview"), View: Overview });
  workspaceView(self, { view: "team.sessions", title: messages.message("sessions"), View: Sessions, kinds: [SessionWorkspace] });
```

- Which view opens when no app draws: the address's `?view=`, the person's remembered choice (with preferences,
  [ERNDL-1283 p4: Preferences](https://linear.app/earendil/issue/ERNDL-1283)), Opens with, the workspace kind's own
  views, the views offered on its kind (`kinds`), those on every kind, Settings.
- `nests: false` keeps a view out of hosts; `area: "page"` takes the whole page.
- View ids: the plugin's short name first, `^[a-z0-9][a-z0-9._-]{0,63}$`.

See: target [§21 "Views and apps", "Which app or view draws"](target-api.md#views-and-apps).

### I want a global app (home)

Home is drawn by an app with no path and no focus: `?app=`, the install's default (an owner's "Use as home for
everyone" in the app switcher), the first global app by plugin name. A Pi's default is the home plugin's launcher
(`home.app`, set at its first start), so a new global app shows there as a tile and in the switcher's Apps, and draws
home only by `?app=` or when an owner makes it everyone's home. A global app is an `appView` without `root`; it also
draws anywhere `?app=` names it.

```tsx
// team/web.tsx
  appView(self, { app: "team.home", title: messages.message("home"), Icon: GroupIcon, View: TeamsHome });
```
```tsx
// team/overview.tsx
/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
  return <Workspaces workspace={path.at(-1)?.id} />;
}
```

- At home it gets `{ root: null, path: [], focus: null }`.
- Link to it with `homePath(piece, app)`: the chrome's Plugins chip links Super Admin's Plugins tab so,
  `homePath(["plugins"], "admin.app")`, the app's id as data.
- The example to read is Super Admin, `plugins/admin` (a plugin of its own on `/v1` and `/v1/web` alone): the tree
  from Pi over `useWorkspace(x).children`, `useThings`/`useManagedThings` and `usePeople`, tabs in `PaneLayout`, its
  piece a tab key with its face (`admin-route.ts`).

See: target [§21 "Home"](target-api.md#home).

### I want it right on a phone and a desktop

The form is the viewport's: `useNarrowViewport()` (below 48rem) is known before the first render, so nothing is
measured and nothing flashes. The board shows What is here beside its notebooks on a desktop and only a Settings
button on a phone. Where only the look should follow a pane's width (its columns), use a CSS container query: each
pane's body is the query container.

```tsx
// team/team-board.tsx
  const narrow = useNarrowViewport();
```
```tsx
// team/team-board.tsx
        {narrow && <SettingsButton workspace={workspace} />}
```
```tsx
// team/team-board.tsx
      {!narrow && <WhatIsHere workspace={workspace} />}
```
```css
/* team/team-board.module.css */
/* The board's notebooks: one column, three where the pane is wide enough (the pane's body is the query container). */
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

- A narrow pane on a desktop shows the desktop form (things-decisions 188); reflow it by container queries, never by
  measuring.
- Sheets are drawers on a phone, modals on a desktop (`SheetFrame` does it).
- Touch targets 44px or more; Elanor's tokens, never fixed colours.

See: target [§18](target-api.md#18-reusing-built-ins); [`testing.md`](testing.md) "UI tests" (`PHONE`, `DESKTOP`).

### I want a sheet that Back closes

`useSheet()` owns the history entry of the open sheets, one for the whole stack: the first `open(id)` pushes it, a
sheet opened above pushes nothing, `close()` closes this hook's topmost sheet (the last one leaves the entry), Back
closes them all, and a navigation from inside takes their entry. Draw the sheet in `SheetFrame`, which is a modal from
48rem and a drawer below.

```tsx
// team/new-notebook.tsx
      <Button data-team-new onClick={() => sheet.open("new-notebook")}>{t("newNotebook")}</Button>
      {sheet.isOpen("new-notebook") && (
        <SheetFrame title={t("newNotebook")} onClose={() => sheet.close()}>
          <Stack gap="small">
            <Input aria-label={t("name")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
            <Button hierarchy="primary" pending={action.pending} disabled={name.trim() === ""} onClick={make}>
              {t("make")}
            </Button>
            {action.error && <Text role="alert">{action.error}</Text>}
          </Stack>
        </SheetFrame>
      )}
```

- Never push history yourself, and never cancel or intercept a navigation: only the history owner touches navigation
  (target §21). A menu takes `usePopup()` on its root, so it closes when the page goes Back.
- A navigation from a sheet is a plain `navigate` or `route.go`, made while the sheet is open (not from `ended`): its
  page takes the sheets' entry, so Back lands where the person was.

See: target [§21 "Back, reload, links"](target-api.md#back-reload-links), [§18](target-api.md#18-reusing-built-ins).

### I want the built-in Settings, Who is here and What is here

The things layer's components render as written, through their tokens: `<Settings target={...} />`, `<WhatIsHere
workspace />`, `<WhoIsHere workspace />`, `<ShareAndTicks workspace thing />`, `<ThingPart workspace thing part />`,
`<SettingsButton workspace />`, `<PersonDetails person />`. Each opens its sheets through `useSheet` and works at both
widths.

```tsx
// team/overview.tsx
export function Overview({ workspace }: WorkspaceViewProps<undefined>) {
  return (
    <Stack gap="medium">
      <Workspaces workspace={workspace} />
      <WhoIsHere workspace={workspace} />
    </Stack>
  );
}
```

- An app may replace one by contributing to `Components` before the things plugin (the first by plugin name wins).
- `ThingPart` finds the thing's kind where it sits, never from the caller; nothing for a bare row. With `readOnly`
  its Settings part shows the values and offers no write.

See: target [§18](target-api.md#18-reusing-built-ins).

### I want texts in the reader's language

Every text people read is a message of the plugin's catalog (`defineMessages`), its keys names; the page renders
with `useMessages(messages).t`. Ticks' labels and refusals are messages too ([a caller's ticks](#i-want-to-check-a-callers-ticks-from-server-code)
shows a refusal); agent-facing text is plain English. Another plugin may add a language for the namespace by
contributing its own catalog.

```ts
// tally/messages.ts
// The tally plugin's texts people read: its ticks' labels, its titles, its view's texts, its refusals.
import { defineMessages } from "@earendil-works/p4/v1";

export const messages = defineMessages("tally", {
  en: {
    plugin: "Tallies",
    kindTitle: "Tally",
    view: "Count",
    tickRead: "Read",
    tickWrite: "Count",
    tickEdit: "Edit",
    tickClear: "Reset",
    add: "+1",
    goal: "Goal",
    goalOf: (goal: number) => `Goal: ${goal}`,
    progress: (count: number, goal: number) => `${count} of ${goal}`,
    noGoal: "No goal",
    reached: (count: number) => `${count} · goal reached`,
    loading: "Loading…",
    readOnly: "You may see this tally, not count.",
  },
});
```

```tsx
// tally/web.tsx
  self.contribute(Translations, messages.translations);
```

```ts
// tally/test/messages.test.ts
it("has every text", () => checkCatalog(messages));
```

See: target [§2, §5](target-api.md#5-a-things-page-side-thingpage); [`kind-pattern.md`](kind-pattern.md) §10.

---

### I want a card for my tool

A tool call shows in the transcript as a card; without one of its own it gets the generic card (the tool's name and its
first short string argument; its arguments and output when opened). A plugin gives its tools cards from its page facet
with `toolCard`, one per tool name; the card's words come from `describe`, the activity row's from `summary`.

```tsx
// tally/web.tsx
toolCard(self, "tally_count", {
  describe: (call) => ({
    label: { kind: "edit", verb: messages.message("cardCounted"),
      object: call.args.kind === "object" ? String(call.args.value.tally) : undefined },
  }),
  // "Counted 3 times": a message without parameters is given the count.
  summary: (count) => ({ message: messages.message("cardCountedTimes"), count }),
  hasResult: (call) => (call.status === "done" ? "after" : false),
  Result: ({ call }) => <p>{call.output}</p>,
});
```

- `call.status` is the call's state, live from its slot, then from its result: `parked` while its slot sleeps,
  `interrupted` (a restart cut it) counts as an error. `call.session` is the session, for `useThing` in a card.
- The first card by plugin name wins a tool name; a second is reported.
- The transcript draws `Result` and `Detail` only when the call's activity row is open; keep them cheap.

Test: `apps/p4/plugins/transcript/test/transcript-view.test.ts`, "tool cards", with the probe's card
(`apps/p4/test/plugins/transcript-probe/web.tsx`). See: target [§18](target-api.md#tool-cards).

### I want to draw my entry kind in the transcript

A plugin that writes entries of its own kind (a message another person sent, a note) declares the kind with Durable's
`defineEntry<D>` in its contract (`/v1`) and draws it with `entryRenderer`: the entry's data is typed by the kind and
never checked at run time, so a changed shape is a new entry kind.

```tsx
// tally/contract.ts
export const TallyNote = defineEntry<{ from: string; text: string }>("tally.note");

// tally/web.tsx
entryRenderer(self, TallyNote, ({ entry }) => <p>{`${entry.data.from}: ${entry.data.text}`}</p>);
```

- One renderer per entry kind: the first by plugin name wins, a second is reported. A kind with none renders its model
  message as a person's message if it carries one, else nothing.
- The renderer gets `session` and `conversation` beside the entry: it renders inside that conversation's transcript.

Test: `apps/p4/plugins/transcript/test/transcript-view.test.ts`, "draws another plugin's entry kind". See: target
[§18](target-api.md#18-reusing-built-ins).

## Tests

### I want to test my kind's server side

`kindServer` (the things plugin's test helper) starts the kind's server facet beside the things plugin's on a counted
host: make people and things, give and withhold ticks, hold the thing as anyone. Wait for effects with `until`, never
sleep.

```ts
// tally/test/server.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { TallyKind } from "../contract.ts";
import tallyServer from "../server.ts";
import { TallyStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TallyKind>;
beforeEach(async () => {
  k = await kindServer({ name: "@earendil-works/p4-tally", root: ROOT, server: tallyServer }, TallyKind, context);
});
afterEach(() => k.close());
```
```ts
// tally/test/server.test.ts
describe("counting", () => {
  it("counts up for Count and shows the count to Read", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      assert.equal(await ref.add!({ by: 2 }, ctx), 2);
      await until(ref.count!, (count) => count === 2, within("the count", ctx));
    });
  });

  it("fires counted after the add, to a reader", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi);
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      const heard: number[] = [];
      await ref.counted!.on(({ value }) => heard.push(value.count), ctx);
      await ref.add!({ by: 3 }, ctx);
      await until(ref.count!, () => heard.length === 1, within("the event", ctx));
      assert.deepEqual(heard, [3]);
    });
  });

  it("starts at the make's start", async () => {
    const ann = await k.person("Ann");
    const tally = await k.thingIn(k.pi, "Pushups", { start: 10 });
    await k.holding(ann, k.pi, tally, async (ref, ctx) => {
      await until(ref.count!, (count) => count === 10, within("the start", ctx));
    });
  });
});
```

- One `describe` per mechanism, the `it` names the rule; shared setup in `beforeEach`.
- Test who gets what, a grant changed while held, refusals (`refused(promise, code, key)`), `deleted` twice, reload
  while held, GC of holds and counted work ([`testing.md`](testing.md), "A kind's tests").
- A workspace kind or several plugins: `world(context, [facets])` (`plugins/things/test/world.ts`).
- These helpers are the built-in plugins' (`apps/p4/plugins/things/test/`); a plugin of another root tests through
  `/v1/testing` (`testPlugin`, `testServer`).

See: [`testing.md`](testing.md).

### I want to test an agent tool

`kindServer.giving` builds the kind's harness part from its worker facet with real references held as the session's
agent; `runTool` runs a tool as the agent would, `toolNames` lists them.

```ts
// tally/test/worker.test.ts
describe("the tally part", () => {
  it("offers nothing with nothing held", async () => {
    await k.giving({ session: "s1", workspace: s1 }, [], async (part) => assert.deepEqual(toolNames(part), []));
  });

  it("lists and counts with Count", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      assert.deepEqual(toolNames(part), ["tally_add", "tally_list"]);
      assert.deepEqual(JSON.parse(await runTool(part, "tally_add", { tally, by: 2 }, context)), { count: 2 });
    });
  });

  it("refuses tally_add once Count is taken back after the offer", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      await k.tick(s1, tally, AGENT, "write", false);
      await refused(runTool(part, "tally_add", { tally, by: 1 }, context));
    });
  });

  it("gives the big-count gate while a tally is held: it parks a big count until a person answers", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      const { beforeTool } = part.hooks![0]!.handlers as Pick<ToolHooks, "beforeTool">;
      const call = (by: number): ToolHookCall => ({
        type: "toolCall",
        id: "c1",
        name: "tally_add",
        arguments: { tally, by },
      });
      // The hook reads only the answer under its key.
      const answered = (state: SignalState<{ allow: boolean }> | undefined) =>
        ({ readSignal: async () => state }) as unknown as HookApi;
      assert.equal(await beforeTool(call(2), answered(undefined), context), undefined);
      assert.deepEqual(await beforeTool(call(500), answered(undefined), context), {
        sleep: { signals: [BigCount.key(`${tally}:500`)] },
      });
      const yes = { kind: "value", value: { allow: true } } as SignalState<{ allow: boolean }>;
      const no = { kind: "value", value: { allow: false } } as SignalState<{ allow: boolean }>;
      assert.equal(await beforeTool(call(500), answered(yes), context), undefined);
      assert.deepEqual(await beforeTool(call(500), answered(no), context), {
        block: "tally: the count was not approved",
      });
    });
  });
});
```

- Never a stand-in object imitating a held reference: a withheld tick must remove the member.
- A part needing the real harness (a model's answer, a restart) uses the harness's test world (`harnessWorld`) until
  [ERNDL-1331 p4: testHarness in /v1/testing for third-party plugins' harness parts](https://linear.app/earendil/issue/ERNDL-1331)
  brings `testHarness` to `/v1/testing`.

See: [`testing.md`](testing.md), "A kind's tests"; target [§6](target-api.md#6-a-things-harness-part-thingharness-behind-code-mode).
