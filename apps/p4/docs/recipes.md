# Recipes: doing things with p4

Each recipe is a task: how, the code, the rules that bite, a test, and where to read more. Read them by heading;
[`plugins.md`](plugins.md), [`things.md`](things.md) and the other area docs explain the parts,
[`reference/target-api.md`](reference/target-api.md) is the design. Every code block is cut from four small plugins,
type-checked and their tests run against main: `tally` (a kind: a number people and agents count up), `team` (workspace
kinds, apps and the page), `gauge` (an interface) and `ops` (server code and people driving a real server). Copy a
recipe's files into `apps/p4/plugins/<name>/`, rename, and go.

**Contents**

- Kinds: [a kind with a state and a method](#i-want-a-kind-with-a-state-and-a-method) ·
  [who may do what](#i-want-to-say-who-may-do-what-ticks-and-default-ticks) ·
  [who may make one, and its make input](#i-want-to-say-who-may-make-one-and-what-a-make-hands-over) ·
  [a setting on a thing](#i-want-a-setting-on-a-thing) · [the plugin's one thing](#i-want-one-thing-of-my-kind-in-pi) ·
  [events](#i-want-to-tell-holders-something-happened-events) ·
  [a kind's next version](#i-want-to-change-a-kind-after-it-shipped) ·
  [an interface](#i-want-many-kinds-behind-one-contract-an-interface)
- Workspaces and apps: [a workspace kind](#i-want-a-workspace-kind) · [an app](#i-want-an-app) ·
  [an app's sidebar that stays loaded](#i-want-my-apps-sidebar-to-stay-loaded) ·
  [a header item in the coding app](#i-want-another-transcript-or-a-header-item-in-the-coding-app) ·
  [a settings screen per level](#i-want-a-settings-screen-per-level-in-my-app)
- Making things: [a workspace and things from server
  code](#i-want-to-make-a-workspace-and-things-in-it-from-server-code) · [from the
  page](#i-want-to-make-a-thing-from-the-page)
- People and Who may: [put in, invite, take out](#i-want-to-put-a-person-in-invite-and-take-out) ·
  [an invite button](#i-want-an-invite-button) · [give or withhold a tick](#i-want-to-give-or-withhold-a-tick) ·
  [a person's view](#i-want-a-view-of-a-person-or-a-group) · [a Who may form](#i-want-a-who-may-form-of-my-own) ·
  [an object only owners hold](#i-want-an-object-only-owners-hold) ·
  [a caller's ticks from server code](#i-want-to-check-a-callers-ticks-from-server-code)
- Linking and archiving: [link, unlink, move](#i-want-to-link-unlink-or-move-a-thing) ·
  [archive and restore](#i-want-to-archive-a-workspace-and-restore-it)
- Lists: [things in a view](#i-want-a-list-of-things-in-a-view) ·
  [workspaces below, and home's roots](#i-want-the-workspaces-below-or-the-readers-topmost-ones) ·
  [one thing by id](#i-want-one-thing-by-id) · [a mark that only rises](#i-want-a-mark-that-only-rises-a-read-at) ·
  [a list showing a mark it doesn't filter by](#i-want-a-list-that-shows-a-mark-it-doesnt-filter-by)
- Sessions: [make one and send it an input](#i-want-to-make-a-session-and-send-it-an-input) ·
  [read its transcript](#i-want-to-read-a-sessions-transcript)
- Secrets and the backup: [a secret](#i-want-to-keep-a-secret-for-a-thing) ·
  [a backup target](#i-want-to-give-the-backup-a-target)
- The agent: [a tool for a kind](#i-want-an-agent-tool-for-my-kind) ·
  [a prompt section](#i-want-to-put-text-in-the-agents-prompt) ·
  [a hook while held](#i-want-a-hook-while-my-kind-is-held-a-gate)
- The page: [a thing's view and its piece of the address](#i-want-a-view-for-my-kind-and-its-piece-of-the-address) · [a
  workspace view](#i-want-a-view-for-a-workspace) · [a global app (home)](#i-want-a-global-app-home) · [phone and
  desktop](#i-want-it-right-on-a-phone-and-a-desktop) · [a sheet and Back](#i-want-a-sheet-that-back-closes) · [the
  built-in components](#i-want-the-built-in-settings-who-is-here-and-what-is-here) ·
  [texts](#i-want-texts-in-the-readers-language) · [a card for a tool](#i-want-a-card-for-my-tool) · [an entry kind in
  the transcript](#i-want-to-draw-my-entry-kind-in-the-transcript)
- Tests: [a kind's server side](#i-want-to-test-my-kinds-server-side) · [an agent tool](#i-want-to-test-an-agent-tool) ·
  [against a real server, with a model](#i-want-to-test-against-a-real-server-with-a-model)

---

## Kinds

### I want a kind with a state and a method

A kind is data in `contract.ts`: its state, its methods, and the ticks that hand them out. Its server facet serves it
with `thingServer` and keeps the data in the plugin's own store (`TallyStore`, a `local` object), keyed by the thing's
id; the thing itself (its name, where it is linked, who may) is the things layer's. The tally below is the whole kind;
the next recipes take its ticks, its input and its event one at a time.

```ts
// tally/contract.ts
import { defineEntry, defineMark, defineThing, int, method, obj, opt } from "@earendil-works/p4/v1";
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
```

```ts
// tally/server.ts
// The tally kind on the server: its store, its shared counting, its mark, and what a tally is for one caller.
import { defineFacet } from "@earendil-works/p4/v1";
import { serveMarks, thingServer } from "@earendil-works/p4/v1/server";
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
[§3](reference/target-api.md#3-things-definething),
[§4](reference/target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store).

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

See: target [§3](reference/target-api.md#3-things-definething), [§11](reference/target-api.md#11-ticks-who-may).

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

See: target [§3](reference/target-api.md#3-things-definething), [§8 `makes` and
`make`](reference/target-api.md#makes-and-make).

### I want a setting on a thing

There are no settings: a setting is state plus a method behind a tick. The tally's goal is `goal` and `setGoal`, given
by Edit (people only); the Settings part shows it and offers the field where Edit is granted.

```tsx
// tally/tally-settings.tsx
/** The goal: a field for Edit, a line for a reader, nothing without Read. */
export function TallySettings({ ref }: ThingViewProps<typeof TallyKind>) {
  const goal = useWatch(withTicks(ref, "read")?.goal);
  const edit = withTicks(ref, "edit");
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

See: target [§3, "No settings"](reference/target-api.md#3-things-definething),
[§5](reference/target-api.md#5-a-things-page-side-thingpage).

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

See: target [§3](reference/target-api.md#3-things-definething),
[§8](reference/target-api.md#things-a-workspace-is-made-with) (its last paragraph).

### I want to tell holders something happened: events

An event is a fire-and-forget member: nothing is stored, a holder not listening misses it. Every caller's object hands
out the same source, from one `local` object per thing, so admission still decides who hears it; the method that
changes state emits after its write committed.

```ts
// tally/counting.ts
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

See: target [§3 "Events"](reference/target-api.md#3-things-definething),
[§4](reference/target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store).

### I want to change a kind after it shipped

A kind has one version, its Chord contract's (members and ticks together). The next version is `Kind.evolve(edits,
data?)`: Chord's member and tick edits, and the things layer's data that changes with it (`for` of a new tick, new
default ticks). Its plugin then serves the newest kind; older holders keep working through `accepts` where a member
they know changed.

```ts
// tally/contract-v2.ts
export const TallyKind = TallyKindV1.evolve(
  (e) =>
    e.addMethod("reset", obj({}), obj({})).addTick("clear", { label: messages.message("tickClear"), gives: ["reset"] }),
  { for: { clear: "people" } },
);
```

- p4's own kinds change in place at version 1 until its first lasting deploy; a third party's evolves from its first
  release.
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

See: target [§4 "Older holders"](reference/target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§23](reference/target-api.md#23-data).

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

See: target [§7](reference/target-api.md#7-interfaces-one-contract-many-kinds).

---

## Workspaces and apps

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
    const args = { workspace: pi, name: "Quiet", input: { quiet: true }, by: BY };
    const { workspace } = await makeWorkspace(things, Team, args, context);
    const info = (await w.host.get(Workspace, { workspace }, context)).info.value;
    assert.ok(info.present);
    assert.equal(info.showsThings, false);
    assert.equal(info.kind, Team.name);
  });
});
```

See: target [§8 "A workspace kind"](reference/target-api.md#a-workspace-kind).

### I want an app

An app draws the whole main area for a path and a focus, its own way. Anchor it to a workspace kind (`root`): it
draws wherever a workspace of that kind is on the address's path. It gets the path rows from Pi (inert ancestors
named), the focus, and its own piece after `-`, and decides what the focus shows. The hub app's piece is `~settings`
or nothing ([a settings screen per level](#i-want-a-settings-screen-per-level-in-my-app)).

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
  appView(self, { app: "team.hub", title: messages.message("hub"), Icon: GroupIcon, root: Hub, View: HubApp,
    route: hubRoute });
```
```tsx
// team/hub-app.tsx
export function HubApp({ root, focus, route }: AppProps<HubMode>) {
  const host = useViewHost();
  const { t } = useMessages(messages);
  const hub = useWorkspace(root ?? undefined, { follow: ["children"] });   // its root's level (none: Pi's, unused)
  const level = useWatch(hub.kind === "ready" ? hub.ref.children : undefined);   // whole, live
  const teams = (level?.rows ?? []).filter((row) => row.kind === Team.name).sort(compareNames);
  if (root === null) return <Text>{t("noHub")}</Text>;           // named where no hub is on the path
  const at = focus?.kind === "workspace" ? focus.workspace : root;
  return (
    <Stack direction="row" gap="medium">
      <Stack gap="xSmall">
        {teams.map((row) => (
          <Button key={row.id} hierarchy="tertiary"
            onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}>
            {row.name}
          </Button>
        ))}
        <Button hierarchy="tertiary" data-team-gear onClick={() => route.go("settings")}>{t("settings")}</Button>
      </Stack>
      {route.value === "settings" ? (
        <Settings target={{ kind: "workspace", workspace: at }} />   // the level's screen: the coding app's is flat
      ) : focus === null ? (
        <Stack gap="small">
          <Text>{t("pickOne")}</Text>
          <SettingsButton workspace={root} />
        </Stack>
      ) : (
        focus.kind === "workspace" && (
          <HostedView target={focus} view="team.board" piece={route.inner}
            onPiece={(piece, how) => (how === "push" ? route.go("main", piece) : route.replace("main", piece))} />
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

See: target [§20](reference/target-api.md#20-writing-an-app-the-coding-app), [§21 "Views and
apps"](reference/target-api.md#views-and-apps).

### I want my app's sidebar to stay loaded

What an app shows on every screen (a sidebar, a phone's drawer) is held by the app's frame, at its root, for the app's
whole life; the sidebar only renders from it. Then a drawer closed and reopened, or a navigation inside the app, sends
nothing and shows its rows at once. Use the ordinary hooks in the frame and pass what they give by context. The hub
app above holds its teams at its root; the coding app's rail is the full example: `plugins/coding/rail-tree.tsx:47-135`
(each level held by a `LevelHolder` in the frame, a folded level following nothing, the Active Selection on the app's
own `screen`) and `plugins/coding/coding-app.tsx:36-80` (one `RailTreeProvider` per root around the frame).

- Expansion state lives in the frame too, so a reopened drawer shows the levels as the person left them.
- No cache of your own: the frame's holds are the page's (`useHeld`), shared with any other component asking the same.
- A paged list without `screen` belongs to the history entry and comes back with it: right for a view's own list,
  wrong for an app's chrome.

See: target [§20](reference/target-api.md#20-writing-an-app-the-coding-app) ("An app holds what its persistent chrome
shows").

### I want another transcript, or a header item, in the coding app

The coding app reads which transcript and composer a coding session uses, and the items its header adds, from its own
registry `CodingSessionParts` (`/v1/web`). Contribute an entry from your web facet.

```tsx
// team/web.tsx
  self.contribute(CodingSessionParts, [{ slot: "header", id: "team.chip", Item: SessionChip }]);
```
```tsx
// team/session-chip.tsx
export function SessionChip({ session }: { readonly session: string }) {
  const { t } = useMessages(messages);
  return <Text data-team-chip={session}>{t("chip")}</Text>;
}
```

- `transcript` and `composer` take the first entry by plugin name, else the transcript plugin's; `header` takes every
  entry in plugin order, after the gear.
- A transcript gets `TranscriptProps` with `onShown`: call it with the newest answer's time shown, and the frame marks
  the session read.
- With a preference of your own, contribute a watchable holding your entry only while it is on.
- What renders inside any transcript is `toolCard` and `entryRenderer` ([a card for a
  tool](#i-want-a-card-for-my-tool)).

See: target [§20](reference/target-api.md#20-writing-an-app-the-coding-app) ("The session frame").

### I want a settings screen per level in my app

An app shows one settings screen per level (its root, a level below, a session) in its own piece of the address, so
Back returns and a link names it. The screen is generic: one whole `useThings(level)`, and for each kind that stacks
`nearest` the thing that applies (its last row not hidden there), with where it comes from and its kind's Settings
part, read-only when it comes from above. Writing goes to the level: "Override here" makes one there through the
kind's own make step, "Use inherited" unlinks the one there. The hub app gives the focused level the built-in
`Settings` under `~settings` (its `HubApp` above); the flat screen to copy is the coding app's:
`plugins/coding/settings-screen.tsx:50-131` (one `useThings` list feeding every section, the title in a component of
its own) and `plugins/coding/applies-here.tsx` (each kind's entry, Override here, Use inherited).

```ts
// team/hub-route.ts
/** The app's piece: none is its main area, `~settings` the focused level's screen. */
export const hubRoute: RouteShape<HubMode> = {
  parse: (segments) =>
    segments[0] !== "~settings" ? { value: "main", inner: segments }
      : segments.length === 1 ? { value: "settings", inner: [] } : undefined,
  format: (value) => (value === "settings" ? ["~settings"] : []),
};
```

- Read the effective thing as `useThings`' last row **not hidden**: a Hide holder's list carries the rows hidden there.
- A thing from above is edited on its own level's screen; here its part gets `readOnly`.
- Keep Override here offered where nothing applies (none made yet, the one above hidden): no thing applying never
  means none may be made. The store keeps one per workspace for a `nearest` kind, so two pages racing make one.
- A fixed thing (a project's Defaults) offers no "Use inherited".
- The screen's title reads the level's `info` in a component of its own: `info` changes with every activity report,
  and the lists shouldn't re-render with it.
- A thing the app hosts has no level screen: its gear opens its own Settings face, `openTarget(target, { kind:
  "settings" })`.

See: target [§20 "Flat settings screens"](reference/target-api.md#flat-settings-screens),
[§18](reference/target-api.md#18-reusing-built-ins) (`ThingPart`'s `readOnly`).

---

## Making things

### I want to make a workspace and things in it from server code

Server code is trusted: `makeWorkspace(things, Kind, { workspace, name, input, by }, ctx)` makes a workspace right
below one, `makeThing(things, Kind, ...)` a thing in any workspace, both typed by the kind's input; `things.pi()` is
Pi's id. `by` says who it is for: a person (put in, with every workspace tick that fits them) or the plugin (an
automated source, cleaned up with it). `without` leaves default ticks out of the new link.

```ts
// ops/setup.ts
/** Makes "Home" below Pi for person `owner`, with the notebook "Groceries" the agents may only read; their ids. */
export async function setUpHome(
  things: Reference<typeof Things>,
  owner: string,
  ctx: Context,
): Promise<{ readonly home: string; readonly notebook: string }> {
  const pi = await things.pi({}, ctx);
  const by = { kind: "person", person: owner } as const; // made for them: put in, with every workspace tick
  const { workspace: home } = await makeWorkspace(things, Plain, { workspace: pi, name: "Home", input: {}, by }, ctx);
  // The agents read it until someone gives them Write: their default Write left out of this link.
  const without = { agents: ["write"] };
  const { thing: notebook } = await makeThing(
    things,
    NotesKind,
    { workspace: home, name: "Groceries", input: {}, by, without },
    ctx,
  );
  return { home, notebook };
}
```

- The make runs the kind's `making` and checks the input against the kind's schema, as any make; `Plain` is the
  workspace kind with no look of its own.
- `by` is never taken from a `ctx` that passed through another plugin's store; hooks get theirs as an argument.
- Where the parent's id comes from is your plugin's business (a setting, a hook's argument): server code has no
  "current workspace".
- Server code is no party: it makes and reads (`answerOf`, `archivedOf`). People put in, give ticks, link and
  archive through their own `Workspace` reference over their link, as the recipes below drive them.

```ts
// ops/test/ops.test.ts
/** Runs `fn` as trusted server code. */
function asServer<T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
  return t.host.root(fn, context);
}
```
```ts
// ops/test/ops.test.ts
/** Runs `fn` as `person`, over a link signed in as them: what their page or a script of theirs does. */
async function as<T>(person: Person, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
  return (await t.client(person, context)).root(fn, context);
}
```
```ts
// ops/test/ops.test.ts
/** The ticks `caller` (a principal's `callerKey`) has on `thing` in `workspace` now; none: not let in. */
function ticksOf(workspace: string, thing: string, caller: string): Promise<readonly string[] | undefined> {
  return asServer(
    async (ctx) => (await (await ctx.get(Things, {})).answerOf({ workspace, thing, caller }, ctx))?.ticks,
  );
}
```
```ts
// ops/test/ops.test.ts
describe("a place from server code", () => {
  it("makes Home for the owner with a notebook the agents only read", async () => {
    assert.deepEqual(await ticksOf(home, notebook, callerKey(owner)), ["read", "write"]);
    assert.deepEqual(await ticksOf(session, notebook, agents), ["read"]); // it comes down into the session
  });
});
```

See: target [§8 `makes` and `make`](reference/target-api.md#makes-and-make); the test's setup in
[against a real server](#i-want-to-test-against-a-real-server-with-a-model).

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

See: target [§8](reference/target-api.md#makes-and-make), [§18](reference/target-api.md#18-reusing-built-ins).

---

## People and Who may

### I want to put a person in, invite, and take out

Manage people on a workspace gives `putIn`, `takeOut` and `invite` on its `Workspace`: a person, a group or one
session's agent (`Party`) put in or taken out, and an invite link (`role` `"member"` or `"guest"`) whose secret is
only in its fragment. Hold the workspace as the person doing it and narrow by the tick.

```ts
// ops/test/ops.test.ts
describe("people", () => {
  it("puts Ann in, and takes her out", async () => {
    const ANN = { kind: "person", person: ann.id } as const;
    await as(owner, async (ctx) => {
      const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
      await manage.putIn({ party: ANN }, ctx);
    });
    assert.deepEqual(await ticksOf(home, notebook, callerKey(ann)), ["read", "write"]);
    await as(owner, async (ctx) => {
      const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
      await manage.takeOut({ party: ANN }, ctx);
    });
    assert.equal(await ticksOf(home, notebook, callerKey(ann)), undefined);
  });

  it("invites by a link whose secret is only in its fragment", async () => {
    const { url } = await as(owner, async (ctx) => {
      const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
      return manage.invite({ name: "For Bo", role: "member", uses: "one" }, ctx);
    });
    assert.match(url, /^\/_p4\/sign-in\/invite\/#.+/);
  });
});
```

- `putIn` takes a party the picker offers the caller (`usePicker` on the page); one no longer offered is refused.
- Taking someone out removes this workspace's row; one present from above stays present (hide them with
  `hideParty`).
- Links expire (7 days by default, at most 90); a one-use link is spent by its redemption. The page adds its origin.

See: target [§10](reference/target-api.md#10-people-persons-groups-invites).

### I want an invite button

On the page, `Workspace.invite({ name, role, uses?, expires?, group? })` answers the link's path (its secret after
`#`) and the page adds its origin. It is given by Manage people, so `withTicks(ws, "managePeople")` decides whether to
draw anything.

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

- A guest joins the workspace's Guests group, never Everyone here.
- `Invite { workspace, onClose }` is the built-in dialog (role, uses, expiry, group).

See: target [§10](reference/target-api.md#10-people-persons-groups-invites).

### I want to give or withhold a tick

Manage ticks gives `Workspace.setTick({ thing, party, tick, value })`: one cell of Who may, the party's manual row on
`thing` (or the workspace itself) here given, withheld or cleared (`"none"`); every other source's rows stay. Here the
owner gives the Agents row Write on the notebook `setUpHome` made without it, then clears it again.

```ts
// ops/test/ops.test.ts
describe("ticks", () => {
  it("gives the agents Write on the notebook, and takes it back", async () => {
    const setWrite = (value: "given" | "none") =>
      as(owner, async (ctx) => {
        const ticks = withTicks(await ctx.get(Workspace, { workspace: home }), "manageTicks")!;
        await ticks.setTick({ thing: notebook, party: { kind: "agents" }, tick: "write", value }, ctx);
      });
    await setWrite("given");
    assert.deepEqual(await ticksOf(session, notebook, agents), ["read", "write"]);
    await setWrite("none");
    assert.deepEqual(await ticksOf(session, notebook, agents), ["read"]);
  });
});
```

- `party`: `{ kind: "everyone" }`, `{ kind: "agents" }` (every session's agents), a person, a group, or one session's
  agent (`{ kind: "agent", session }`).
- `"withheld"` (✕) withholds only that row's tick; another tick giving it keeps it in effect.
- Never a management tick to the Agents row, never an owner's Manage ticks withheld: both refused.
- A session's agents' caller key is their worker's (`callerKey({ kind: "worker", session })`): what `answerOf` takes.

See: target [§11](reference/target-api.md#11-ticks-who-may).

### I want a view of a person or a group

The things plugin's `things.person` and `things.group` are the default pages of persons and groups (Who is here's
names and Super Admin's tabs open them). A plugin adds another view of them with `personView` or `groupView`; the
View menu then lists both, and a plugin before the things plugin by name comes first.

```tsx
// team/web.tsx
  personView(self, { view: "team.badge", title: messages.message("badge"), View: Badge });
```
```tsx
// team/badge.tsx
export function Badge({ workspace, person }: PersonViewProps) {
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

See: target [§10](reference/target-api.md#10-people-persons-groups-invites).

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

See: target [§11 "The forms, three layers"](reference/target-api.md#the-forms-three-layers).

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

See: target [§10 "Owner-only objects"](reference/target-api.md#10-people-persons-groups-invites).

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
          self.derive(
            [self.liveQuery(store.levels.of, { meter: thing }, { first: 1 })],
            ([{ rows }]) => rows[0]?.level ?? 0,
          ),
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


See: target [§4](reference/target-api.md#4-a-things-server-side-thingserver-and-the-plugins-store),
[§11](reference/target-api.md#11-ticks-who-may).

---

## Linking and archiving

### I want to link, unlink or move a thing

Link on a workspace gives `linkThing` (a thing linked above, linked here too), `unlinkThing` (this link goes; the last
link deletes the thing) and `moveThing` (from another workspace where it is linked, in one commit).

```ts
// ops/test/ops.test.ts
  it("links a thing from above here too, then unlinks that link", async () => {
    const unlinked = await as(owner, async (ctx) => {
      const link = withTicks(await ctx.get(Workspace, { workspace: work }), "link")!;
      await link.linkThing({ thing: notebook }, ctx); // linked in Home, above: now here too
      return link.unlinkThing({ thing: notebook }, ctx); // Home's link stays: only this one goes
    });
    assert.deepEqual(unlinked, { kind: "removed" });
    assert.deepEqual(await ticksOf(home, notebook, callerKey(owner)), ["read", "write"]);
  });
```
```ts
// ops/test/ops.test.ts
  it("moves a thing below in one commit, and deletes it with its last link", async () => {
    const { thing: list } = await as(owner, async (ctx) => {
      const make = withTicks(await ctx.get(Workspace, { workspace: home }), "make")!;
      return make.makeThing({ kind: NotesKind.name, name: "To do", input: {} }, ctx);
    });
    const unlinked = await as(owner, async (ctx) => {
      const link = withTicks(await ctx.get(Workspace, { workspace: work }), "link")!;
      await link.moveThing({ thing: list, from: home }, ctx); // gone from Home, linked in Work
      return link.unlinkThing({ thing: list }, ctx); // its last link: the thing is deleted
    });
    assert.deepEqual(unlinked, { kind: "deleted" });
  });
```

- `unlinkThing` answers `removed` or `deleted`. A page that confirmed "Delete" passes `expect: "delete"`; one that
  confirmed "Remove" passes `"remove"`, refused (`last_link`) when it has become the last link.
- A move needs Link here and at `from`; a fixed thing (a session's agent thing, a kind's `one` thing) is never
  unlinked, moved or linked elsewhere (`fixedStays`, `fixedHereOnly`).
- A workspace is no thing: it stays below its parent (moving one is planned: target
  [§8 "Moving a workspace"](reference/target-api.md#moving-a-workspace)).

See: target [§8](reference/target-api.md#8-workspaces-and-their-workspace-kinds).

### I want to archive a workspace and restore it

`archiveWorkspace({ workspace, archived })` on the parent's `Workspace`, given by Link there, archives a workspace right
below with everything in it, in one commit; `archived: false` restores exactly what that archive took. Server code
asks `Things.archivedOf({ workspaces })`.

```ts
// ops/test/ops.test.ts
  it("archives Work with everything in it, and restores it", async () => {
    const archive = (archived: boolean) =>
      as(owner, async (ctx) => {
        const link = withTicks(await ctx.get(Workspace, { workspace: home }), "link")!; // Link on the parent
        return link.archiveWorkspace({ workspace: work, archived }, ctx);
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
  that doesn't exist, and only the parent's Archived fold lists it (`useArchived(parent)` on the page).
- No confirm: Restore undoes it. `removeWorkspace({ workspace })` removes it for good, and that is the one to confirm.
- An archive is refused while a make in the subtree hasn't run its `made` ("still being set up").

See: target [§8 "Archived workspaces"](reference/target-api.md#archived-workspaces).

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

See: target [§14](reference/target-api.md#14-lists-finding-things).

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

See: target [§14](reference/target-api.md#14-lists-finding-things),
[§21](reference/target-api.md#21-views-apps-routes-and-super-admin).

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

See: target [§5](reference/target-api.md#5-a-things-page-side-thingpage), [§14 "Locating a target by
id"](reference/target-api.md#14-lists-finding-things).

### I want a mark that only rises (a read-at)

A person's "read up to" on a row is a number mark declared rising: a set below the stored value is refused at the
write's turn, so a stale tab or device can't move it back, and setting the stored value again writes nothing. The
sessions plugin's `ReadAt` is one; the tally's `SeenAt` (the last count a person saw) is declared the same way, served
with `serveMarks`, and set through the person's own `MyMarks` by whatever shows the tally.

```ts
// tally/contract.ts
/** The last count a person has seen on a tally, per person and tally: it only rises. */
export const SeenAt = defineMark("tally.seen-at", int({ min: 0 }), 0, { rises: true });
```
```ts
// tally/server.ts
  serveMarks(host, [SeenAt]);
```
```ts
// tally/seen.ts
export function useMarkSeen(workspace: string, tally: string): (shown: number) => void {
  const marks = useHeld(MyMarks, {});
  const action = useAction();
  // A lower value is refused as invalid with the message key "markBelow" (no text to match): another tab saw further,
  // so it is done, not an error.
  return (shown) =>
    action.run((ctx) =>
      marks!.set({ workspace, row: tally, mark: SeenAt.name, value: shown }, ctx).catch((error: unknown) => {
        if (!(isChordError(error, "invalid") && messageOf(error)?.key === "markBelow")) throw error;
      }),
    );
}
```

- `rises` is for number schemas only (`int()`, `num()`); on any other the declaration throws.
- A row with no mark stored is at the fallback; a rising mark can't be set back to it (that is below too).
- Only what shows the row sets the mark, with the value it showed (the server's, never the page's clock).
- A lower value is refused as `invalid` with the message key `markBelow` (`messageOf`, no text to match): another tab
  saw further, so it is done, not an error.

See: target [§14 "Row facts, summaries and marks"](reference/target-api.md#row-facts-summaries-and-marks).

### I want a list that shows a mark it doesn't filter by

Every row of a Selection, and every present child of a level, carries every mark its viewer has stored on it
(`row.marks`, by name). So a list that draws unread dots needs no filter on the read mark: it reads the mark from the
row. `markOf` and `SessionMark` from `/v1/web` do it for sessions: here a view listing the sessions right in a
workspace, newest first (a Selection the team plugin registers with `serveSelections`).

```ts
// team/contract.ts
/** The sessions right in a workspace, each row with its marks (unread among them), newest first. */
export const TeamSessions = defineSelection("team.sessions", {
  kinds: [SessionWorkspace],
  depth: "here",
  sort: [{ by: "touchedAt", dir: "desc" }],
});
```
```tsx
// team/sessions.tsx
export function Sessions({ workspace }: WorkspaceViewProps<undefined>) {
  const Mark = useComponent(SessionMark);         // once for the list, before any early return: one registry read
  const rows = useSelection(TeamSessions, { under: workspace });
  const host = useViewHost();
  if (rows.kind !== "ready") return null;
  return (
    <Stack gap="xSmall">
      {rows.rows.map((row) => (
        <Button key={row.id} hierarchy="tertiary" className={markOf(row) === "unread" ? styles.unread : undefined}
          onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}>
          {Mark && <Mark row={row} />} {row.name}
        </Button>
      ))}
    </Stack>
  );
}
```

- Take the component once per list (`useComponent(SessionMark)`): the token `<SessionMark row />` reads the components'
  registry where it mounts, once per row.
- A level's children carry them too: `<Mark row={child.presence} />` for each present child.
- A row never marked is never unread: no mark is written when a session is made.
- To list only the unread ones, filter on the server: `where: unread(ReadAt, SessionSummary.field("answeredAt"))`.

See: target [§14](reference/target-api.md#14-lists-finding-things) ("Selections"),
[§20](reference/target-api.md#20-writing-an-app-the-coding-app) ("Sessions in lists").

---

## Sessions

### I want to make a session and send it an input

A session is a workspace of kind `SessionWorkspace` (`sessions.session`, a leaf); server code makes one like any
workspace, its input naming what the session defaults don't (`model`, `location`, `shared`, `opensWith`). Its agents
live in its fixed agent thing; a person with Send there writes to them through `TranscriptFeed` (`/v1`), one
conversation of the session on its worker: `submit({ text, requestId })` (Send), `abort()` (Stop). The first hold
starts the worker.

```ts
// ops/setup.ts
/** Makes session `name` in `workspace` for person `owner`, its agents on `model`; its id. */
export async function startSession(
  things: Reference<typeof Things>,
  { workspace, name, owner, model }: { workspace: string; name: string; owner: string; model: ModelChoice },
  ctx: Context,
): Promise<string> {
  const by = { kind: "person", person: owner } as const;
  const { workspace: session } = await makeWorkspace(
    things,
    SessionWorkspace,
    { workspace, name, input: { model }, by },
    ctx,
  );
  return session;
}
```
```ts
// ops/test/ops.test.ts
describe("a session", () => {
  it("takes Ann's input and answers; she reads the answer in its transcript", async () => {
    await as(owner, async (ctx) => {
      const manage = withTicks(await ctx.get(Workspace, { workspace: home }), "managePeople")!;
      await manage.putIn({ party: { kind: "person", person: ann.id } }, ctx); // Ann gets Send there by default
    });
    const answer = await as(ann, async (ctx) => {
      const feed = await ctx.get(TranscriptFeed, { session, conversation: MAIN_CONVERSATION });
      await withTicks(feed, "send")!.submit({ text: "Hi!", requestId: "ann-1" }, ctx); // a retry with this id: once
      const read = withTicks(feed, "read")!;
      await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx));
      const { items } = await read.entries({ limit: 20, order: "descending" }, ctx);
      return textOf((items as EntryRecord[]).find((entry) => entry.kind === "pi.assistant"));
    });
    assert.equal(answer, "Hello, Ann.");
  });
});
```

- Everyone present gets Read and Send on the agent thing by default, the agents Configure; an unshared session
  (`shared: false`) leaves Everyone's Read and Send out.
- Pick a random `requestId`: a submit repeating one (a retry) is taken once, whoever sends it.
- The model must be one a new session's agents are offered there (a model provider linked there or above, with Use
  for the agents), checked just before the make's commit; later choices are `setModel` on the agent thing.
- Server code reaches no worker object: a person sends, from their page (`SessionComposer`) or over their link.

See: target [§9](reference/target-api.md#9-sessions-and-the-agent-thing); [`sessions.md`](sessions.md).

### I want to read a session's transcript

Read on the agent thing gives `TranscriptFeed`'s `view` (Durable's conversation view: a window over the newest entries,
live, and the conversation's documents) and `entries({ minEntryId?, maxEntryId?, order?, limit })`, pages of at most
100 entries before what a view holds. Entries are Durable's `EntryRecord`s: `kind` (`pi.user`, `pi.assistant`, a
plugin's own), `model` (the messages they add to the model's context) and `data`; images come as references
(`image(ref)` gives the bytes).

```ts
// ops/test/ops.test.ts
/** Whether a conversation's window holds an answer. */
function answered(view: ConversationView | null): boolean {
  return view?.entries.some((entry) => entry.kind === "pi.assistant") ?? false;
}
```
```ts
// ops/test/ops.test.ts
/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord | undefined): string | undefined {
  const message = entry?.model?.[0];
  if (message?.role !== "assistant") return undefined;
  return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
```

- Wait on `view` (`until`), never poll `entries`: the view follows each commit.
- `MAIN_CONVERSATION` (`"1"`) is the session's main conversation; subagents' keys come from the agent thing's
  `conversations`.
- On the page, `<Transcript>` and `SessionComposer` (`/v1/web`) draw and write it; don't build a transcript of your own.

See: target [§9 "Reaching the worker"](reference/target-api.md#reaching-the-worker),
[§18](reference/target-api.md#18-reusing-built-ins).

---

## Secrets and the backup

### I want to keep a secret for a thing

`Secrets` (`/v1/server`, server code only) keeps bytes for an ordinary thing in Pi's file vault: `put` answers an opaque
`token` (and a revision) that your plugin keeps in its store; `withSecret` hands the value to a callback and zeroes it
after; `replace` (with the revision read) and `remove` change it. The secret goes with its thing.

```ts
// ops/test/ops.test.ts
describe("a secret", () => {
  it("keeps a value for a thing: read in a callback, gone once removed", async () => {
    await asServer(async (ctx) => {
      const secrets = await ctx.get(Secrets, {});
      const { token } = await secrets.put({ thing: notebook, value: new TextEncoder().encode("sk-123") }, ctx);
      // Keep `token` in your plugin's store, never the value; read it back only for as long as the callback runs.
      const value = await withSecret(
        secrets,
        { thing: notebook, token },
        (bytes) => new TextDecoder().decode(bytes),
        ctx,
      );
      assert.equal(value, "sk-123");
      await secrets.remove({ thing: notebook, token }, ctx);
      await assert.rejects(secrets.get({ thing: notebook, token }, ctx));
    });
  });
});
```

- Never the value in state, a make input, a log or a store row: a credential comes into a make as a one-time sign-in
  attempt the kind's `making` adopts and puts into `Secrets` (the providers plugin's model provider kinds do).
- Workers and pages can't hold `Secrets`. A worker needing a credential asks its kind's server object, which reads it
  with `withSecret` and answers only what the call needs (a request's auth).
- A `get` with a token of another thing, or after `remove`, is refused.

See: target [§15](reference/target-api.md#15-secrets-the-vault).

### I want to give the backup a target

The backup is Pi's one `BackupKind` thing (`/v1`), found with `OneThing`; Manage on it (the owner's until given)
gives `setTarget({ type, settings })` and `setEnabled`. The `folder` target type takes a machine linked in Pi (This
device's one thing) and a full path on it.

```ts
// ops/test/ops.test.ts
describe("the backup", () => {
  it("is given a folder on this device as its target by the owner", async () => {
    const folder = await mkdtemp(join(tmpdir(), "p4-recipe-backup-"));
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
- `setEnabled(true)` backs up every session and the server's own store, whole or not at all; `counts` and `server`
  say how far it is.
- Other target types are the backup plugin's own for now (its `BackupTargets` registry is not in `/v1/server`).

See: `plugins/backup/contract.ts` (`BackupKind`), `plugins/backup/folder.ts`.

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
      if (held === undefined) {
        throw invalid("args", `tally: you have no tally ${JSON.stringify(tally)} you may count (see tally_list)`);
      }
      const write = withTicks(held.ref, "write");          // Count as it is now, not as offered
      if (write === undefined) throw forbidden(`tally: you may not count ${tally}`);
      const result = { count: await write.add({ by }, context) };
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}
```

- Check for nothing held first: `if (things.length === 0) return {};`.
- Offer by `granted` as published; check again at the call (`withTicks(held.ref, "write")`): a tick taken back after
  the offer refuses the call.
- Names `<plugin>_<verb>`; ids come from `_list`, so descriptions stay fixed text; `replay: "safe"` on reads only.
- Refuse with `invalid("args", …)` (a wrong id, naming the list tool) or `forbidden(…)`; English, never a message.

Test it: [an agent tool](#i-want-to-test-an-agent-tool). See: target
[§6](reference/target-api.md#6-a-things-harness-part-thingharness-behind-code-mode).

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

See: target [§6](reference/target-api.md#6-a-things-harness-part-thingharness-behind-code-mode).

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

Test it: a hook is a function. Take it from the part `kindServer.giving` builds (`part.hooks[0].handlers`) and call
its `beforeTool` with each answer it may read (`tally/test/worker.test.ts`, "gives the big-count gate").

See: target [§12](reference/target-api.md#12-approvals-and-policies-a-plugins-hooks).

---

## The page

### I want a view for my kind, and its piece of the address

`thingPage` registers the kind's title, icon, views and Settings part; each view gets the person's reference and its
piece of the address (`route`). A view declares its piece's shape (`RouteShape`) and changes it with `route.go`
(a history step) or `route.replace`; it never writes the address.

```tsx
// tally/web.tsx
  pluginTitle(self, { title: messages.message("plugin"), Icon: BuildIcon });
  thingPage(self, TallyKind, {
    title: messages.message("kindTitle"),
    Icon: BuildIcon,
    views: [{ view: "tally.tally", title: messages.message("view"), area: "main", View: TallyView, route: TallyRoute }],
    Settings: TallySettings,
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
          {goal > 0 && count >= goal
            ? t("reached", count)
            : route.value === "goal" ? t("progress", count, goal) : count}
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

See: target [§5](reference/target-api.md#5-a-things-page-side-thingpage),
[§21](reference/target-api.md#the-address-the-base-owns-the-front-each-view-and-app-its-piece).

### I want a view for a workspace

A workspace kind's own views come with its `workspacePage` ([a workspace kind](#i-want-a-workspace-kind)); a view on
every workspace of every kind is `workspaceView`, and with `kinds` a view on other plugins' workspace kinds only. Each
gets `{ workspace, route }`.

```tsx
// team/web.tsx
  workspaceView(self, { view: "team.overview", title: messages.message("overview"), View: Overview });
  workspaceView(self, { view: "team.sessions", title: messages.message("sessions"), View: Sessions, kinds: [Plain] });
```

- Which view opens when no app draws: the address's `?view=`, Opens with, the workspace kind's own views, the views
  offered on its kind (`kinds`), those on every kind, Settings.
- `nests: false` keeps a view out of hosts; `area: "page"` takes the whole page.
- View ids: the plugin's short name first, `^[a-z0-9][a-z0-9._-]{0,63}$`.

See: target [§21 "Views and apps", "Which app or view draws"](reference/target-api.md#views-and-apps).

### I want a global app (home)

Home is drawn by an app with no path and no focus: `?app=`, the install's default (an owner's "Use as home for
everyone" in the app switcher), the first global app by plugin name. A global app is an `appView` without `root`; it
also draws anywhere `?app=` names it.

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
- The global app to read is Super Admin (`plugins/admin`, on `/v1` and `/v1/web` alone).

See: target [§21 "Home"](reference/target-api.md#home).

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

- A narrow pane on a desktop shows the desktop form ([things-decisions](reference/things-decisions.md) 188); reflow it
  by container queries, never by measuring.
- Sheets are drawers on a phone, modals on a desktop (`SheetFrame` does it).
- Touch targets 44px or more; Elanor's tokens, never fixed colours.

See: target [§18](reference/target-api.md#18-reusing-built-ins); [`testing.md`](testing.md) "UI tests" (`PHONE`,
`DESKTOP`).

### I want a sheet that Back closes

`useSheet()` owns the history entry of the open sheets, one for the whole stack: the first `open(id)` pushes it, a
sheet opened above pushes nothing, `close()` closes this hook's topmost sheet (the last one leaves the entry), Back
closes them all, and a navigation from inside takes their entry. Draw the sheet in `SheetFrame`, which is a modal from
48rem and a drawer below. `NewNotebook` ([make a thing from the page](#i-want-to-make-a-thing-from-the-page)) opens
its sheet with `sheet.open("new-notebook")`, draws it while `sheet.isOpen("new-notebook")`, and navigates to the new
notebook before `sheet.close()`.

- Never push history yourself, and never cancel or intercept a navigation: only the history owner touches navigation
  (target §21). A menu takes `usePopup()` on its root, so it closes when the page goes Back.
- A navigation from a sheet is a plain `navigate` or `route.go`, made while the sheet is open (not from `ended`): its
  page takes the sheets' entry, so Back lands where the person was.

See: target [§21 "Back, reload, links"](reference/target-api.md#back-reload-links),
[§18](reference/target-api.md#18-reusing-built-ins).

### I want the built-in Settings, Who is here and What is here

The things layer's components render as written, through their tokens: `<Settings target={...} />`, `<WhatIsHere
workspace />`, `<WhoIsHere workspace />`, `<ShareAndTicks workspace thing />`, `<ThingPart workspace thing part />`,
`<SettingsButton workspace />`, `<PersonDetails person />`. Each opens its sheets through `useSheet` and works at both
widths. The overview ([the workspaces below](#i-want-the-workspaces-below-or-the-readers-topmost-ones)) places
`<WhoIsHere workspace />` under its list; the board places `<WhatIsHere>` and `<SettingsButton>`.

- An app may replace one by contributing to `Components` before the things plugin (the first by plugin name wins).
- `ThingPart` finds the thing's kind where it sits, never from the caller; nothing for a bare row. With `readOnly`
  its Settings part shows the values and offers no write.

See: target [§18](reference/target-api.md#18-reusing-built-ins).

### I want texts in the reader's language

Every text people read is a message of the plugin's catalog (`defineMessages`), its keys names; the page renders with
`useMessages(messages).t`. Ticks' labels and refusals are messages too ([a caller's
ticks](#i-want-to-check-a-callers-ticks-from-server-code) shows a refusal); agent-facing text is plain English. Another
plugin may add a language for the namespace by contributing its own catalog.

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
    cardCounted: "Counted",
    cardCountedTimes: (count: number) => (count === 1 ? "Counted once" : `Counted ${count} times`),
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

See: target [§2, §5](reference/target-api.md#5-a-things-page-side-thingpage); [`plugins.md`](plugins.md).

### I want a card for my tool

A tool call shows in the transcript as a card; without one of its own it gets the generic card (the tool's name and its
first short string argument; its arguments and output when opened). A plugin gives its tools cards from its page facet
with `toolCard`, one per tool name; the card's words come from `describe`, the activity row's from `summary`.

```tsx
// tally/web.tsx
  toolCard(self, "tally_add", {
    describe: (call) => ({
      label: { kind: "edit", verb: messages.message("cardCounted"),
        object: call.args.kind === "object" ? String(call.args.value.tally) : undefined },
    }),
    summary: (count) => ({ message: messages.message("cardCountedTimes", count), count }),   // "Counted 3 times"
    hasResult: (call) => (call.status === "done" ? "after" : false),
    Result: ({ call }) => <p>{call.output}</p>,
  });
```

- `call.status` is the call's state, live from its slot, then from its result: `parked` while its slot sleeps,
  `interrupted` (a restart cut it) counts as an error. `call.session` is the session, for `useThing` in a card.
- The first card by plugin name wins a tool name; a second is reported.
- The transcript draws `Result` and `Detail` only when the call's activity row is open; keep them cheap.

Test: `apps/p4/plugins/transcript/test/transcript-view.test.ts`, "tool cards", with the probe's card
(`apps/p4/test/plugins/transcript-probe/web.tsx`). See: target [§18](reference/target-api.md#tool-cards).

### I want to draw my entry kind in the transcript

A plugin that writes entries of its own kind (a message another person sent, a note) declares the kind with Durable's
`defineEntry<D>` in its contract (`/v1`) and draws it with `entryRenderer`: the entry's data is typed by the kind and
never checked at run time, so a changed shape is a new entry kind.

```ts
// tally/contract.ts
/** A note about a tally in a transcript: who wrote it and its text (a changed shape is a new entry kind). */
export const TallyNote = defineEntry<{ from: string; text: string }>("tally.note");
```
```tsx
// tally/web.tsx
  entryRenderer(self, TallyNote, ({ entry }) => <p>{`${entry.data.from}: ${entry.data.text}`}</p>);
```

- One renderer per entry kind: the first by plugin name wins, a second is reported. A kind with none renders its model
  message as a person's message if it carries one, else nothing.
- The renderer gets `session` and `conversation` beside the entry: it renders inside that conversation's transcript.

Test: `apps/p4/plugins/transcript/test/transcript-view.test.ts`, "draws another plugin's entry kind". See: target
[§18](reference/target-api.md#18-reusing-built-ins).

---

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
  it("lists and counts with Count", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      assert.deepEqual(toolNames(part), ["tally_add", "tally_list"]);
      assert.deepEqual(JSON.parse(await runTool(part, "tally_add", { tally, by: 2 }, context)), { count: 2 });
    });
  });
```
```ts
// tally/test/worker.test.ts
  it("refuses tally_add once Count is taken back after the offer", async () => {
    const tally = await k.thingIn(s1, "Laps");
    await k.giving({ session: "s1", workspace: s1 }, [tally], async (part) => {
      await k.tick(s1, tally, AGENT, "write", false);
      await refused(runTool(part, "tally_add", { tally, by: 1 }, context));
    });
  });
```

- Never a stand-in object imitating a held reference: a withheld tick must remove the member.
- Test with nothing held too (`[]`: no tools), and a hook by calling it ([a hook while
  held](#i-want-a-hook-while-my-kind-is-held-a-gate)).
- A part needing a model's answer runs on a real server: [the next
  recipe](#i-want-to-test-against-a-real-server-with-a-model).

See: [`testing.md`](testing.md), "A kind's tests"; target
[§6](reference/target-api.md#6-a-things-harness-part-thingharness-behind-code-mode).

### I want to test against a real server, with a model

`testServer({ plugins })` (`/v1/testing`) starts p4's real server in the test's process on a fresh data directory,
the built-in plugins and yours loaded, session workers forked as real processes. `host.root(fn)` runs code as the
server; `client(principal)` is a link signed in as a person, as their page is. `testModelProvider` makes a model
provider in a workspace whose models (`faux-1`, `faux-thinking`) answer with a script, no sign-in.

```ts
// ops/test/ops.test.ts
let t: TestServer;
let owner: Person;
let ann: Person;
let home: string;
let notebook: string;
let session: string;
/** The caller key of `session`'s agents (their worker's principal). */
let agents: string;

before(async () => {
  t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
  // People come from sign-ins; a test makes them in the things plugin's own store.
  const store = await t.host.get(ThingsStore, {}, context);
  const machineOwner = await store.machineOwner({}, context);
  owner = { kind: "person", id: machineOwner.person, name: machineOwner.name };
  ann = { kind: "person", id: await store.createPerson({ name: "Ann", madeBy: BY }, context), name: "Ann" };
  ({ home, notebook } = await asServer(async (ctx) => setUpHome(await ctx.get(Things, {}), owner.id, ctx)));
  const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["Hello, Ann."] }, context);
  const model = { provider, model: "faux-1", thinking: "off" } as const;
  session = await asServer(async (ctx) =>
    startSession(await ctx.get(Things, {}), { workspace: home, name: "Errands", owner: owner.id, model }, ctx),
  );
  agents = callerKey({ kind: "worker", session });
});

after(() => t?.close(context));
```

- Load `TEST_MODEL_PROVIDER` among `plugins` for `testModelProvider`; each request takes the script's next answer (the
  last repeats).
- Start one server per file (`before`), close it in `after`; wait on effects (`until` on a watchable), never sleep.
- People come from sign-ins: a test of a built-in plugin makes them with the things plugin's store, as here.
- A plugin's facet alone, with stubs, is `testPlugin(dir, { kind: "server", stubs })`.

See: [`testing.md`](testing.md).

