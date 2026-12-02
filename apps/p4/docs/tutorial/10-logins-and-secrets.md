# 10 · Logins and secrets: signing in to OpenAI

## The use case

Anna wants the agents in Coding to answer with OpenAI's models. She signs in to OpenAI once, in Coding, so every
session below gets the models. The OAuth token must never show up anywhere people or agents can read: not in the
login's state, not in a transcript, not in a tool result, not in an export. Later, in Deploy fix, Anna asks the agent
to compare its answer with Claude. There is no Anthropic login above the session, and an agent may never make one: a
credential is always a person's decision. So the agent asks, Anna gets the request in her inbox, signs in, and the
agent carries on with Claude.

## What you'll learn

- **The model provider interface** `providers.model-provider`: one kind per provider implementing it, people's Manage
  and the agents' Use (`authorize`), the interface-wide harness part's `providers` and `ready`, and `session.hold` for a
  session-scoped object.
- **The vault:** `Secrets.put`, `get`, `replace`, with a sign-in attempt as the only way a secret comes in; vaults are
  kinds implementing the interface `secrets.vault`, whose kind `secrets.file` has its `one` thing in Pi.
- **Requests:** an agent's `thing_request` (`session.request`), the inbox, `Workspace.completeRequest` and
  `declineRequest`, and a request from a page (`Workspace.requestThing`) or from server code (`requestThing`).

## What Anna sees

*Adding a login in Coding: the Model providers group, one kind per provider, then the chosen provider's sign-in.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Coding</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Add · Model providers</div>
    <div class="row on"><span class="badge k-login">O</span> OpenAI <span class="muted">· ChatGPT subscription or API key</span></div>
    <div class="row"><span class="badge k-login">A</span> Anthropic</div>
    <div class="row"><span class="badge k-login">G</span> GitHub Copilot</div>
    <div class="row"><span class="badge k-login">C</span> Compatible endpoint <span class="muted">· base URL and key</span></div>
    <div class="row"><span class="btn primary">Sign in with OpenAI</span> <span class="muted">opens OpenAI's page</span></div>
  </div>
</div>
```

*The login's Share modal: the agents may use it, Anna manages it, and for Leo it doesn't exist.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · OpenAI (anna@…)</div>
    <table class="ticks">
      <tr><th></th><th>Manage</th><th>Use</th></tr>
      <tr><td>Everyone here</td><td><span class="c empty"></span></td><td></td></tr>
      <tr><td>Anna <span class="muted">· maker</span></td><td><span class="c given"></span></td><td></td></tr>
      <tr><td>Agents</td><td></td><td><span class="c given"></span></td></tr>
    </table>
    <div class="note">No tick for Leo: he doesn't see this login, but his sessions' agents use its models.</div>
  </div>
</div>
```

*The request in Anna's inbox, as a sheet over the coding app: the provider kind's own sign-in form, nothing written for
the inbox.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Inbox · request</div>
    <div class="row"><span class="badge k-session">D</span> The agent of <b>Deploy fix</b> asks for a login: Anthropic</div>
    <div class="row muted">"Sign in to Anthropic so I can compare the fix with Claude."</div>
    <div class="row"><span class="btn primary">Sign in with Anthropic</span> <span class="btn">Decline</span></div>
    <div class="note">Shown to the people present in Deploy fix who may make Anthropic logins there.</div>
  </div>
</div>
```

## The concept

### Model providers are an interface

**Problem.** Every provider signs in its own way (OAuth at OpenAI, a key for a compatible endpoint), lists its models
its own way and needs its own request code. Yet "the agents may use this login's models" and "Anna may sign in again"
mean the same for all of them.

**Example.** A login is a **model provider**, a thing of a kind implementing the interface `providers.model-provider`
(`ModelProviderV1`, [chapter 9](09-interfaces-machines.md)). Its ticks are the agents' **Use**, which gives
`authorize` (the request auth of one model request), and people's **Manage** (sign in again). Its default grant gives
the agents Use and nobody else anything: the maker and the owner get Manage as maker and owner. Each provider is its
own kind: `providers.openai`, `providers.anthropic`, `providers.github-copilot`, `providers.compatible`. Each kind
brings its sign-in form (page), its `making` and data (server) and its request code (worker); the harness, the model
pickers and the add dialog's "Model providers" group go through the interface.

A login reaches the workspaces below the one it is linked in, like any thing ([chapter 5](05-workspaces.md)): Anna's
OpenAI login in Coding serves Deploy fix, but not Weekly shop, a session in Family, because Coding isn't above Family.
For both, she would link it in Pi.

**Rule.** A login is a person's decision: every model provider kind is `makers: "people"`. Removing a login is
unlinking it (Link); the last link deletes it.

### The credential lives in a vault

**Problem.** If the OAuth token sat in the login's state, its make input or a hook's stored input, it would show up in
references, exports and logs. And every plugin with a secret would need its own sealed storage.

**Example.** Anna's sign-in finishes on the server as a **sign-in attempt**, held by the providers plugin and bound to
her. The add dialog hands the login's make step only the attempt's id. The login's `making` adopts the attempt once,
puts the credential into the vault with `Secrets.put`, and keeps only the token it gets back. When an agent's model
request needs auth, `authorize` reads the credential with `Secrets.get` on the server and answers the request auth, in
memory, to the session's worker.

**Rule.** A secret belongs to one thing, its owner, and goes with it. The vault is chosen once, on `put`: the nearest at
or above the workspace the owner is made in. Vaults are themselves kinds implementing an interface,
`secrets.vault`; p4 builds one, `secrets.file` (sealed on disk), whose `one` thing is made in Pi. A worker can't reach `Secrets` at all.

*Where Anna's OpenAI credential lives: the vault holds the value, the login's store the token, the worker only the auth
of one request.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    SI["OpenAI.page Make<br/><small>sign-in, hands { attempt }</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    LP["model provider part (ModelProviderV1)<br/><small>providers, ready</small>"]
  end
  subgraph SERVER["Server"]
    LK["providers.openai<br/><small>making, authorize</small>"]
    V[("secrets.file vault<br/><small>sealed credentials</small>")]
    LS[("ModelProviderStore<br/><small>thing → token</small>")]
  end
  API[("OpenAI<br/><small>the provider, outside p4</small>")]
  SI -- "makeIn(coding, OpenAI, { input: { attempt } })" --> LK
  LK == "Secrets.put / get" ==> V
  LK -- "token" --> LS
  LP -- "authorize({})" --> LK
  LK -. "request auth, in memory" .-> LP
  LP -- "model request" --> API
  class LK,V focus;
  class SI,LP plugin;
  class LS,API store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### When the agent needs a login: requests

**Problem.** The agent in Deploy fix needs an Anthropic login. It holds Make for everything in its session (`@make:*`),
but every model provider kind is `makers: "people"`, so `session.makes` never offers one. The agent must not wait for an
answer either: a person may take hours, and the run would sit busy.

**Example.** The agent calls `thing_request`, which every agent has (in the namespace `things`, behind code mode). The
tool answers at once: `{ request, status: "waiting for a person" }`. The things plugin raises an **inbox** item for
the people present in the session who may make Anthropic logins there. Anna opens it; the item draws the Anthropic
kind's own `Make` part, the sign-in form the add dialog uses. When she is done, the inbox calls
`Workspace.completeRequest`, which makes the login through `make`'s path and consumes the request in the same commit.
The agent gets a notice in its conversation and continues.

**Rule.** A request asks people for a thing the asker can't make. The answer always goes back where the ask came from,
never to an address the asker chose. Requests show in the inbox, never in the transcript. A plugin writes nothing for
the inbox: a kind whose make needs a form already has its `Make` part.

*A request's path: the agent asks and carries on; the inbox shows the request to people who may make the thing; one of
them completes it; the answer comes back to the conversation.*

```mermaid
sequenceDiagram
  participant W as Worker (Deploy fix)
  participant T as Server: things plugin
  participant P as Anna's page (inbox)
  participant L as Server: providers.anthropic
  W->>T: thing_request: an Anthropic login, why
  T-->>W: waiting for a person
  T->>P: inbox item (Make for Anthropic logins)
  P->>P: Anthropic's Make: Anna signs in
  rect rgb(255,244,229)
  P->>T: completeRequest({ request, input })
  T->>L: making: adopt, Secrets.put
  T->>T: one commit: login, link, request done
  end
  T->>W: notice: made (requestId)
```

## The code

### `providers/contract.ts`: the interface and one kind per provider

```ts
// excerpt: providers/contract.ts
// What every model provider is (the interface `providers.model-provider`): its info for everyone let in, one
// request's auth for the agents (Use), signing in again for people (Manage). One kind per provider implements it (this
// tutorial plugin has four; the real one has every pi-ai built-in). The credential is in no state, input or result but
// `authorize`'s, which only a session's worker gets.

import { arr, defineInterface, defineThing, method, obj, oneOf, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

// ModelInfo, RequestAuth and SignInMethod, the schemas the facets share, stand above in this file (not shown).

/** A model provider as everyone let in sees it: provider, how it signs in, whether its credential works, its models. */
export const ModelProviderInfo = obj({
  provider: str(),
  providerName: str(),
  method: SignInMethod,
  status: oneOf("signedIn", "signInAgain"),
  models: arr(ModelInfo),
});

/** What a make step hands over: a finished sign-in attempt of its maker, never a secret. */
export const ModelProviderInput = obj({ attempt: str() });

export const ModelProviderV1 = defineInterface("providers.model-provider", {
  version: 1,
  // `info` is given by no tick: for everyone let in.
  state: { info: ModelProviderInfo },
  methods: {
    authorize: method(obj({}), RequestAuth),
    signInAgain: method(ModelProviderInput),
  },
  ticks: {
    use: { label: messages.message("tickUse"), for: "agents", gives: ["authorize"] },
    manage: { label: messages.message("tickManage"), for: "people", gives: ["signInAgain"] },
  },
  // No `everyone`, no `guests`: only the maker, the owner and the agents are let in.
  defaultTicks: { agents: ["use"] },
});

/** One kind per provider: the same make input; never made by an agent (a credential is a person's decision). */
function modelProvider(provider: string) {
  return defineThing(`providers.${provider}`, { implements: ModelProviderV1, version: 1, makers: "people", input: ModelProviderInput, ticks: {} });
}

export const OpenAI = modelProvider("openai");
export const Anthropic = modelProvider("anthropic");
export const GitHubCopilot = modelProvider("github-copilot");
export const Compatible = modelProvider("compatible");

/** The plugin's kinds with their pi-ai provider ids. */
export const PROVIDERS = [[OpenAI, "openai"], [Anthropic, "anthropic"], [GitHubCopilot, "github-copilot"], [Compatible, "compatible"]] as const;
```

- **Use is for agents only.** A person never gets `authorize`, so no page can read a request's auth. People's tick is
  Manage.
- **No `everyone` grant.** Leo isn't let in on Anna's model provider: it isn't in his lists. His sessions' agents still
  get its models, through the Agents row.
- **The make input is an attempt id.** The things layer stores a pending make's input; an attempt id is safe to store,
  a token isn't.
- **Another plugin's provider** (a local engine, a company gateway) is one more kind implementing `ModelProviderV1`,
  with its own store and Settings: the harness, the pickers and the add dialog take it as they take OpenAI.

### `providers/server.ts`: each provider's object, the credential in the vault

`Secrets` is a server-only object (`/v1/server`). Each provider's `making` puts the credential in the vault; its
object replaces it when a manager signs in again.

```ts
// providers/server.ts: the model provider interface's owner, and each provider's kind: its info for everyone let in,
// `authorize` for the agents (Use), sign in again for its managers (Manage), and a `making` that closes over its
// provider: the credential goes from the maker's finished sign-in attempt into the vault, the store keeps the token.

import { type Ctx, defineFacet, forbidden, invalid, type Source, Translations } from "@earendil-works/p4/v1";
import { callerOf, Secrets, thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns, ModelProviderStore } from "./contract.server.ts";
import { ModelProviderV1, PROVIDERS } from "./contract.ts";
import { infoOf } from "./model-provider-info.ts";
import { messages } from "./messages.ts";
import { serveCredentialSignIns } from "./sign-in.ts";
import { serveModelProviderStore } from "./store.ts";

export default defineFacet((host, self) => {
  serveModelProviderStore(host);
  serveCredentialSignIns(host);
  thingInterface(host, ModelProviderV1);                                   // the owner: the interface's history
  for (const [Kind, provider] of PROVIDERS) {
    thingServer(host, Kind, {
      implement: ({ thing, caller, self }) => {
        const store = self.get(ModelProviderStore, {});
        const secrets = self.get(Secrets, {});
        return {
          info: infoOf(self, store, thing),
          // Use: the request auth of one model request; the store reads the secret and refreshes it when it expired.
          authorize: (_args, ctx) => store.authorize({ thing }, ctx),
          // Manage: a new sign-in at this kind's provider, the caller's own attempt; same token, same vault.
          signInAgain: async ({ attempt }, ctx) => {
            if (caller.kind !== "person") throw forbidden("providers: only a person signs in");   // Manage is for people
            const adopted = await (await ctx.get(CredentialSignIns, { person: caller.person })).adopt({ attempt, thing }, ctx);
            if (adopted.provider !== provider) throw invalid("args", `providers: a ${adopted.provider} sign-in can't renew a ${provider} model provider`);
            const { token } = await store.tokenOf({ thing }, ctx);
            await secrets.replace({ token, owner: thing, value: adopted.credential }, ctx);
            await store.signedIn({ thing }, ctx);
            return null;
          },
        };
      },
      making: makingOf(provider),
      // Safe to repeat: after a make refused past `making`, and after the last unlink.
      deleted: async (thing: string, ctx: Ctx) => (await ctx.get(ModelProviderStore, {})).remove({ thing }, ctx),
    });
  }
  self.contribute(Translations, messages.translations);
});

/**
 * Before the commit that makes a `provider` model provider: adopts the maker's own finished attempt, once, refuses one
 * for another provider, and puts the credential into the vault (the nearest at or above `workspace`, where it is made).
 */
function makingOf(provider: string) {
  return async ({ thing, workspace, input, by }: { thing: string; workspace: string; input: { attempt: string }; by: Source }, ctx: Ctx) => {
    const maker = callerOf(by);
    if (maker.kind !== "person") throw forbidden("providers: a model provider is made by a person signing in");
    const adopted = await (await ctx.get(CredentialSignIns, { person: maker.person })).adopt({ attempt: input.attempt, thing }, ctx);
    if (adopted.provider !== provider) throw invalid("args", `providers: a ${adopted.provider} sign-in can't make a ${provider} model provider`);
    const token = await (await ctx.get(Secrets, {})).put({ value: adopted.credential, owner: thing, workspace }, ctx);
    await (await ctx.get(ModelProviderStore, {})).create({ thing, provider, token }, ctx);
  };
}
```

Inside `ModelProviderStore.authorize`, the store reads the value back for that owner, and writes a refreshed one in
place:

```ts
// excerpt: providers/store.ts
// inside ModelProviderStore.authorize
const value = await secrets.get({ token, owner: thing }, ctx);           // refused when the token isn't this owner's
await secrets.replace({ token, owner: thing, value: refreshed }, ctx);   // an OAuth refresh: same token, same vault
```

- **`CredentialSignIns { person }`** is the providers plugin's own object, one per person (main's `SignIns { owner }`):
  a finished sign-in waits there, in memory, for its person. Both paths open the object of the person who acts (the
  maker in `making`, the caller in `signInAgain`), so an attempt id someone else started finds nothing.
- **`adopt({ attempt, thing })`** takes the attempt once and answers `{ provider, credential }`. The provider comes
  from where the code runs, never from a data field: each kind's `making` and `signInAgain` close over its provider. A
  sign-in for another provider makes or renews nothing. Neither checks that the account is the same: signing in again
  may switch the model provider to another account at that provider.
- **Each kind is an ordinary kind:** `thingServer` serves it with its own `implement` and hooks, its data in the
  plugin's store keyed by thing. The server's registry is what "installed" means (chapter 9), so a provider missing
  here is in no `makes`. The facet also serves the plugin's private store and sign-in objects.
- **`put` happens before the commit.** If `making` throws after it, or the make is refused afterwards (Anna lost Make
  while `making` awaited), the things layer removes the secret with the failed make. After the kind's `deleted`, its
  secret goes too: the kind writes no cleanup for it.
- **The vault is bound at `put`.** Linking the model provider elsewhere, or a nearer vault added later, changes nothing:
  `get` resolves by the token's binding.
- **A vault in use stays.** Unlinking Pi's file vault while Anna's model provider keeps a secret in it is refused with
  "vault in use", naming no owner (the caller may not see it).

### `providers/worker.ts`: `providers` and `ready`

A held model provider with Use becomes one pi-ai provider in the session, under the thing's id, so two model providers
of one pi-ai provider stay two and a model choice names the one it came from. Its models are its entry in the session's
catalog, `SessionModels`, which the server computes. The harness waits for every part's `ready` before it picks a
model, so the first submit after a worker start never picks from a half-loaded catalog.

```ts
// providers/worker.ts: the model provider interface's harness part, over the held model providers of every kind. Each
// one the agent holds with Use gives one pi-ai provider of its own: its models are its entry in the session's catalog
// (`SessionModels.catalog`), its request auth its `authorize` on the server at each request, its request code its
// kind's. Every request waits for the session's models to be complete and is made on the model as the catalog has it.

import { type Api, BACKGROUND_CONTEXT, type Context, defineFacet, type Model, PluginError, type Provider, type Reference, SessionModels, until, withAbortSignal } from "@earendil-works/p4/v1";
import { type HarnessSession, type InterfaceHeld, lazyStream, thingHarness } from "@earendil-works/p4/v1/worker";
import { ModelProviderV1, PROVIDERS } from "./contract.ts";
import { requestCodeOf } from "./request-code.ts";

/** A model provider the agent holds, of any kind. */
type Held = InterfaceHeld<typeof ModelProviderV1>;

/** The session's models as a provider reads them: the catalog now, and a wait until it is complete. */
type Catalog = { now: () => readonly { provider: string; models: unknown }[]; complete: (ctx: Context) => Promise<void> };

/** This plugin's kinds' request code by kind name (pi-ai's, loaded on its first request). */
const REQUEST_CODE = new Map(PROVIDERS.map(([Kind, provider]) => [Kind.name, () => requestCodeOf(provider)]));

export default defineFacet((_host, self) => {
  for (const [Kind] of PROVIDERS) thingHarness(self, Kind);             // each kind registered on the worker
  thingHarness(self, ModelProviderV1, (things, session) => {
    const catalog = sessionCatalog(session, things);
    return {
      providers: things.flatMap((held) => {
        const provider = heldProvider(held, catalog);
        return provider === undefined ? [] : [provider];
      }),
      ready: catalog.complete,
    };
  });
});

/**
 * The session's catalog: `SessionModels`, held as the session's worker (the one holder granted `catalog`, pi-ai's full
 * model definitions; the pickers' `models` are summaries only).
 */
function sessionCatalog(session: HarnessSession, held: readonly Held[]): Catalog {
  let models: Reference<typeof SessionModels> | undefined;
  return {
    now: () => models?.catalog?.value ?? [],
    complete: async (ctx) => {
      models ??= await session.hold(SessionModels, { session: session.session }, ctx);
      await complete(models, held, ctx);
    },
  };
}

/** Resolves once the session's models are complete; cancelled by `ctx`, fails naming the providers still loading. */
async function complete(models: Reference<typeof SessionModels>, held: readonly Held[], ctx: Context): Promise<void> {
  try {
    await until(models.complete, (done) => done, ctx);
  } catch {
    const listed = new Set((models.catalog?.value ?? []).map(({ provider }) => provider));
    const loading = held.filter(({ thing }) => !listed.has(thing)).map(({ thing }) => thing);
    throw new PluginError("providers.loading", `providers: the models of ${loading.join(", ")} are still loading`, { loading });
  }
}

/** `held`'s pi-ai provider, under its thing's id; `undefined` without Use, or for a kind whose request code isn't here. */
function heldProvider({ thing, kind, ref }: Held, catalog: Catalog): Provider | undefined {
  const requestCode = REQUEST_CODE.get(kind);                        // another plugin's kind: its own part gives it
  const shown = ref.info.value;
  if (ref.authorize === undefined || requestCode === undefined) return undefined;
  /** Its models in the catalog now, under this provider's id. */
  const modelsNow = (): Model<Api>[] => {
    const entry = catalog.now().find(({ provider }) => provider === thing);
    // Assumed until SessionModels.catalog is typed: its entries are pi-ai's own model definitions for the account.
    return ((entry?.models ?? []) as Model<Api>[]).map((model) => ({ ...model, provider: thing }));
  };
  /** One request: the request code first (its first load may take a while), then the complete catalog's model. */
  const request = (
    model: Model<Api>,
    signal: AbortSignal | undefined,
    run: (code: Provider, model: Model<Api>) => ReturnType<Provider["streamSimple"]>,
  ) =>
    lazyStream(model, async () => {
      const code = await requestCode();
      await catalog.complete(signal === undefined ? BACKGROUND_CONTEXT : withAbortSignal(signal, BACKGROUND_CONTEXT));
      // Read and sent with nothing awaited between: a model hidden meanwhile is refused, never sent.
      const now = modelsNow().find((offered) => offered.id === model.id);
      if (now === undefined) throw new PluginError("providers.hidden", `providers: ${thing} offers no model ${model.id} any more`);
      // pi-ai's request code checks the model's own provider id, so requests go out under `shown.provider`.
      return run(code, { ...now, provider: shown.provider });
    }, undefined, signal);
  return {
    id: thing,
    name: shown.providerName,
    auth: {
      apiKey: {
        name: shown.providerName,
        // On the agent's reference: Use taken back refuses the next request.
        resolve: async () => (ref.authorize === undefined ? undefined : ref.authorize({}, BACKGROUND_CONTEXT)),
      },
    },
    getModels: () => modelsNow(),
    stream: (model, context, options) => request(model, options?.signal, (code, now) => code.stream(now, context, options)),
    streamSimple: (model, context, options) => request(model, options?.signal, (code, now) => code.streamSimple(now, context, options)),
  };
}
```

- **One part over every kind:** `thingHarness(self, ModelProviderV1, part)` gets the held model providers of every kind
  implementing the interface, each with its `kind` and its reference typed as the interface. This plugin's kinds take
  their request code from `REQUEST_CODE`; another plugin's provider kind gives its own pi-ai provider from its own part
  (`thingHarness(self, ItsKind, part)`), so its request code runs on the worker too.
- **`providers`**: one pi-ai `Provider` per held model provider, registered under its thing's id: a model choice
  `{ provider, model, thinking }` names the model provider as its `provider`.
- **`session.hold(Contract, params, ctx)`** holds a session-scoped object as the session's worker for as long as `ctx`
  lasts; here `SessionModels`, whose catalog only the session's worker may read, held with the `ready` context, which
  ends when the part is given again (the held model providers changed) or the harness closes. Each part's hold is its
  own reference, Chord sharing one wire hold among the worker's references to one object. A tool needing an object for
  one call uses `chord(async (ctx) => ..., context)` instead, whose references go when it settles.
- **`ready(ctx)`** resolves once what the part gives is complete; cancelled by `ctx`, it fails saying what is still
  loading. The harness calls it once per give and waits for it at each resume and submit, at most 10 s: a provider that
  never loads can't stop the agent.
- **`catalog`, not `models`:** `SessionModels.models` holds the pickers' summaries (`{ id, name, reasoning,
  contextWindow }`); only the session's worker is granted `catalog`, the full definitions a request needs.
- **Checked at each request:** a request waits for the catalog to be complete again and takes the model as the catalog
  has it then, after loading the request code; a model a provider lost meanwhile is refused instead of sent.
- **`authorize` at each request.** The credential stays on the server. Only the session's worker holds a reference with
  `authorize`; the answer lives in memory for one request. No tool result, prompt or environment variable gets it.

### `providers/web.tsx`: the group's heading, each provider's look and sign-in form

```tsx
// providers/web.tsx: the model provider interface's page side: the add dialog's group heading, and each provider
// kind's look, Settings part (sign in again, for its managers) and sign-in form as its make step.

import { defineFacet, type InterfaceRef, Translations, withTicks } from "@earendil-works/p4/v1";
import { interfaceHeading, KeyIcon, type MakeProps, pluginTitle, thingPage, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { ModelProviderV1, PROVIDERS } from "./contract.ts";
import { messages } from "./messages.ts";
import { SignInFlow } from "./sign-in.tsx";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: KeyIcon });
  interfaceHeading(self, ModelProviderV1, { title: messages.message("modelProviders"), Icon: KeyIcon });
  for (const [Kind, provider] of PROVIDERS) {
    thingPage(self, Kind, { title: messages.message(provider), Icon: KeyIcon, views: [], Settings: ModelProviderSettings, Make: signInStep(provider) });
  }
  self.contribute(Translations, messages.translations);
});

/** A provider's make step: its sign-in flow, which hands the finished attempt's id, never the credential. */
function signInStep(provider: string) {
  return function SignInStep({ onReady }: MakeProps<{ attempt: string }>) {
    return <SignInFlow provider={provider} onDone={(attempt) => onReady({ attempt })} />;
  };
}

/** A model provider's Settings part: provider and status for everyone let in; "Sign in again" for its managers. */
function ModelProviderSettings({ ref }: { ref: InterfaceRef<typeof ModelProviderV1> }) {
  const { t } = useMessages(messages);
  const info = useWatch(ref.info);
  const manage = withTicks(ref, "manage");                       // absent without Manage
  const action = useAction();
  if (info === undefined) return <p>{t("loading")}</p>;
  return (
    <section>
      <p>{info.providerName} · {info.status === "signedIn" ? t("signedIn") : t("signInAgainNeeded")}</p>
      {manage && <SignInFlow provider={info.provider} onDone={(attempt) => action.run((ctx) => manage.signInAgain({ attempt }, ctx))} />}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
```

`SignInFlow` (`providers/sign-in.tsx`, the plugin's own, as on main) starts an attempt on the server, opens the
provider's page or asks for a key, and calls `onDone` with the attempt's id when the server holds the credential. The
Settings part is written once against the interface: every provider kind's reference has `info` and, with Manage,
`signInAgain`.

### Requests: asking from the agent

From step 5 of the rework, the things layer's harness part gives every agent `thing_request` in the namespace
`things`. The model finds it with `searchTools` and calls it from a script:

```ts
// excerpt: code-mode script (Deploy fix)
const { request } = await tools.thing_request({
  kind: "providers.anthropic",
  why: "Sign in to Anthropic so I can compare the fix with Claude.",
});
// carries on at once; the answer arrives later as a notice in this conversation
```

Inside, the tool calls `session.request`. A plugin's own tool may call it too:

```ts
// excerpt: worker code
// a plugin's own tool
const { request } = await session.request({ kind: Anthropic, why }, api, ctx);   // workspace: the session
return { request, status: "waiting for a person" };
```

- **It answers at once,** in code mode too. It never parks: people keep talking to the agent while someone signs in.
- **The reply address comes from `api`,** the calling conversation, never from an argument.
- **Where an agent may ask:** in a workspace on its session's path where its agent is present: its own session (the
  default), or one above that its agent was put into. Coding is above Deploy fix, but its agent isn't present there,
  so it can't ask there.
- **The answer** arrives as a notice in that conversation, with `SubmissionDraft.requestId` set to the request's id,
  delivered until the worker acknowledges it; a worker that is down gets it when it starts.

### Requests: completing and declining

The inbox is built in. It completes and declines with the workspace's methods, as the person:

```ts
// excerpt: @earendil-works/p4/v1
// the Workspace contract
Workspace.completeRequest({ request, kind, name, input }, ctx)   // → { thing }
Workspace.declineRequest({ request, why? }, ctx)
// the answer the asker gets, as a notice: RequestOutcome (/v1)
type RequestOutcome = { kind: "made"; request: string; thing: string } | { kind: "declined"; request: string; why?: string };
```

- **Completing is bound to the request.** The thing is made in the stored workspace, of the stored kind (for a stored
  interface, the kind given, which must implement it), through `make`'s path: the responder must be present with Make
  for exactly that kind, the input is checked,
  and all of it again at the commit after `making`. That commit consumes the request.
- **One winner.** If Leo also opened the item and finishes second, his completion is refused ("already done"), makes
  nothing, and his sign-in attempt is discarded.
- **A request naming an interface** ("a model provider, any provider": `kind: ModelProviderV1`) is completed with a
  kind implementing it that the person picks from `makes`.
- **Declining** needs Make for the stored kind there (for an interface, for any kind implementing it). A request closes when its session or workspace goes.
- **Open ([ERNDL-707 Inbox (questions, approvals, notices)](https://linear.app/earendil/issue/ERNDL-707), Armin):**
  whether a request can be claimed ("Anna is on it") so two people don't both sign in.

### Requests from a page and from server code

A person can ask too. In the coding app ([chapter 12](12-an-app.md)), someone whose model picker offers nothing and who
may not make logins asks someone who can:

```tsx
// coding/ask-for-login.tsx: "Ask for a login", shown when the session has no model to offer.
import { ModelProviderV1, withTicks } from "@earendil-works/p4/v1";
import { useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

export function AskForLogin({ workspace }: { workspace: string }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(workspace);             // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const ask = ws && withTicks(ws, "request");                    // everyone present but guests
  const action = useAction();
  if (ask === undefined) return null;
  return (
    <>
      <button onClick={() => action.run((ctx) => ask.requestThing({ kind: ModelProviderV1.name, why: t("needLoginWhy") }, ctx))}>{t("askForLogin")}</button>
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}
```

Server code asks with `requestThing`. It gets no reply: the thing appears where it asked. A `key` makes it safe to
retry: one open request per plugin and key. The coding app asks for the first login when Coding is made. Where the
ask runs is open: a workspace kind has no `made` ([ERNDL-1249 p4: fixed things, private creation and
requires](https://linear.app/earendil/issue/ERNDL-1249), planned), and it is designed with [ERNDL-1275 p4: Coding app:
the coding and project workspace kinds and the app view](https://linear.app/earendil/issue/ERNDL-1275) (target §25):

```ts
// coding/first-login.ts
import { type Ctx, ModelProviderV1, type Source } from "@earendil-works/p4/v1";
import { requestThing, Things } from "@earendil-works/p4/v1/server";

/** Asks the people who may make a login in `coding` for one: a fresh install shows "Sign in to start". */
export async function askForFirstLogin(coding: string, by: Source, ctx: Ctx): Promise<void> {
  const things = await ctx.get(Things, {});
  await requestThing(things, ModelProviderV1, { workspace: coding, why: "Sign in to start", key: "first-login", by }, ctx);
}
```

## What happens when the agent asks for Claude

1. In Deploy fix, Anna writes "compare with Claude". The agent's catalog has only OpenAI models (Anna's login from
   Coding). It runs a script that calls `thing_request` for `providers.anthropic` and gets
   `{ request, status: "waiting for a person" }` at once. It tells Anna it asked.
2. The things plugin raises an inbox item in Deploy fix. Anna is present there and, as the session's maker, holds
   `@make:*`; model provider kinds are `makers: "people"`, so Make for `providers.anthropic` counts for her. Leo, if present, gets the
   item only if his Make there covers `providers.anthropic` (its own, the interface's or `@make:*`).
3. Anna opens the item. It draws Anthropic's `Make`: `SignInFlow` runs the OAuth flow; the server holds the
   credential as Anna's attempt; `onReady({ attempt })`.
4. The inbox calls `completeRequest({ request, name: "Anthropic", input: { attempt } })`. The kind's `making` adopts
   the attempt, puts the credential into Pi's file vault (the nearest at or above Deploy fix) and stores the token.
   One commit makes the login in Deploy fix, writes the Agents' Use and Anna's Manage, consumes the request and stores
   the reply. The request named no workspace, so the login sits in the session and serves only it; asking for
   `workspace: coding` would need the agent present in Coding, which a session's agent isn't (above).
5. The worker's held list gains the model provider; the interface-wide part answers a second provider, under its
   thing's id, and `ready`
   waits until `SessionModels` lists its models.
6. The notice reaches the conversation. The agent picks a Claude model for itself through its agent thing
   ([chapter 11](11-sessions.md)) and runs the comparison. At no step did a token pass through the page's state, the
   transcript or the worker's storage.

## Recap

| API | What it does |
|---|---|
| `providers.model-provider` (`ModelProviderV1`), its kinds (`providers.openai`, ...) | the model provider interface: agents' Use gives `authorize`, people's Manage gives sign in again; one kind per provider ([reference](16-reference.md)) |
| harness `providers` | one pi-ai provider per held model provider, under its thing's id |
| harness `ready(ctx)` | resolves once the part's gifts are complete (the session's models) |
| `session.hold(Contract, params, ctx)` | a session-scoped object held as the session's worker while `ctx` lasts |
| `RequestOutcome` | a request's answer: made (with the thing) or declined (with why) |
| `SessionModels { session }` | the models the session's agent may use, one entry per login, and `complete` |
| `Secrets.put({ value, owner, workspace })` | stores a secret in the nearest vault, answers its token (server only) |
| `Secrets.get` / `replace` / `remove` | read, refresh in place, drop a secret, always with its owner |
| `secrets.vault` (`VaultV1`), `secrets.file` | the vault interface and its sealed-file kind, Pi's `one` vault |
| `thing_request`, `session.request(args, api, ctx)` | an agent asks people for a thing; answers at once, the reply comes as a notice |
| `Workspace.requestThing({ kind, why })` | a person asks for a kind, or any kind of an interface (not guests) |
| `requestThing(things, Kind, { workspace, why, key, by }, ctx)` | server code asks; one open request per plugin and key; no reply |
| `Workspace.completeRequest`, `declineRequest` | the inbox's answers, bound to the request, one winner |

Next: [11 · Sessions](11-sessions.md), where Anna starts Deploy fix and its agents live in a thing of their own.
