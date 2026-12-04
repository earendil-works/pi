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
- **The vault:** `Secrets.put`, `get`, `replace`, with a sign-in attempt as the only way a secret comes in; Pi's fixed
  `secrets.file` vault has its `one` thing in Pi and is identified by the marker interface `secrets.vault`.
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
(`ModelProviderV1`, [chapter 9](09-interfaces-machines.md)). Its ticks are the agents' **Use**, which gives `authorize`
(the request auth of one model request), and people's **Manage** (sign in again). Its default grant gives the agents Use
and nobody else anything: the maker and the owner get Manage as maker and owner. Each provider is its own kind:
`providers.openai`, `providers.anthropic`, `providers.github-copilot`, `providers.compatible` (a compatible endpoint,
[ERNDL-1330](https://linear.app/earendil/issue/ERNDL-1330), planned). Each kind brings its sign-in form (page), its
`making` and data (server) and its request code (worker); the harness, the model pickers and the add dialog's "Model
providers" group go through the interface.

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
puts the credential into Secrets with `Secrets.put`, and keeps only the token and revision it gets back. When an
agent's model request needs auth, `authorize` reads the credential with `Secrets.get` on the server and answers the
request auth, in memory, to the session's worker.

**Rule.** A secret belongs to one ordinary thing and goes with it. Every `put` resolves Pi's fixed `secrets.file`
`one` thing and refuses while that thing is unavailable. `secrets.file` seals its key on disk and is identified by the
marker interface `secrets.vault`; workspaces are not secret owners. A worker can't reach `Secrets` at all.

*Where Anna's OpenAI credential lives: Secrets holds the encrypted value, the file vault holds its key, the login's
store the token, and the worker only the auth of one request.*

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
// request's auth for the agents (Use), signing in again for people (Manage). One kind per pi-ai built-in provider
// implements it (`providers.anthropic`, `providers.openai`, ...). The credential is in no state, input or result but
// `authorize`'s, which only a session's worker gets.

import { arr, defineInterface, defineThing, method, obj, oneOf, str } from "@earendil-works/p4/v1";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";

// ModelInfo ({ id, name, reasoning, contextWindow, cost }), RequestAuth and SignInMethod, the schemas the facets share,
// stand above in this file (not shown), as do the model lists (section 14) and the sign-in's contract.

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

/** One kind per pi-ai built-in provider, never made by an agent (a credential is a person's decision). */
function builtInModelProvider(id: string) {
  return defineThing(`providers.${id}`, { implements: ModelProviderV1, version: 1, makers: "people", ticks: {}, input: ModelProviderInput });
}

/** The kinds, in the order of `BUILT_IN_PROVIDERS` (`kinds.ts`: pi-ai's ids and names, pinned to pi-ai by a test). */
export const BUILT_IN_MODEL_PROVIDERS = BUILT_IN_PROVIDERS.map(({ id }) => builtInModelProvider(id));
```

- **Use is for agents only.** A person never gets `authorize`, so no page can read a request's auth. People's tick is
  Manage.
- **No `everyone` grant.** Leo isn't let in on Anna's model provider: it isn't in his lists. His sessions' agents still
  get its models, through the Agents row.
- **The make input is an attempt id.** The things layer stores a pending make's input; an attempt id is safe to store,
  a token isn't.
- **Another plugin's provider** (a local engine, a company gateway) is one more kind implementing `ModelProviderV1`,
  with its own store and Settings: the harness, the pickers and the add dialog take it as they take OpenAI.

### `providers/server.ts`: each provider's object and sign-in flow

Each kind's sign-in is a **flow** in the plugin's registry `CredentialFlows`, named as the kind: the person's attempt
runs it on the server and keeps the credential until a make or a sign in again adopts it. Each provider's `making`
adopts the maker's own attempt; its object replaces the credential when a manager signs in again. Until the vault
([ERNDL-1282](https://linear.app/earendil/issue/ERNDL-1282), planned) the plugin's own store keeps the credential;
with it, `making` puts it in the vault and the store keeps the token (the excerpt after the code).

```ts
// excerpt: providers/server.ts: the model provider interface's owner, and each provider's kind with its flow: its
// info for everyone let in, `authorize` for the agents (Use), sign in again for its managers (Manage), and a `making`
// that closes over its kind: the maker's own finished attempt of the kind's flow, adopted once, into the store.

import { type Ctx, defineFacet, invalid, type Provider, type Source } from "@earendil-works/p4/v1";
import { loadProvider, thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { CredentialFlows, CredentialSignIns, ModelProviderAccount, ModelProviderStore, ModelProviderTypes } from "./contract.server.ts";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "./contract.ts";
import { modelProviderFlow } from "./credential-flows.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { infoOf } from "./model-provider.ts";

export default defineFacet((host, self) => {
  // ...the store, the sign-ins, the account and the model lists served here (not shown)
  thingInterface(host, ModelProviderV1);                                   // the owner: the interface's history
  for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
    // From the built-in list (id, name, sign-in labels): no pi-ai provider is loaded to declare the kind.
    const provider = BUILT_IN_PROVIDERS[at]!;
    const load = loaderOf(provider.id);   // `loadProvider(id)` at the first sign-in, request or account read, then kept
    self.contribute(ModelProviderTypes, [{ id: provider.id, name: provider.name, load }]);
    self.contribute(CredentialFlows, [modelProviderFlow(Kind.name, provider, load)]);
    thingServer(host, Kind, {
      implement: ({ thing, caller, self }) => {
        const store = self.get(ModelProviderStore, {});
        const account = self.get(ModelProviderAccount, { thing, provider: provider.id });
        return {
          info: infoOf(self, store, account, thing, provider),
          // Use: the request auth of one model request; the store refreshes it when it expired, one refresh at a time.
          authorize: (_args, ctx) => store.authorize({ thing }, ctx),
          // Manage: the caller's own new sign-in at this kind's provider replaces the credential (another account too).
          signInAgain: async ({ attempt }, ctx) => {
            await store.replace({ thing, provider: provider.id, credential: await adopted(Kind.name, caller, attempt, ctx) }, ctx);
            return null;
          },
        };
      },
      making: async ({ thing, input, by }, ctx) => {
        const credential = await adopted(Kind.name, by, input.attempt, ctx);
        await (await ctx.get(ModelProviderStore, {})).create({ thing, provider: provider.id, credential }, ctx);
      },
      // Safe to repeat: after a make refused past `making`, and after the last unlink.
      deleted: async (thing, ctx) => (await ctx.get(ModelProviderStore, {})).remove({ thing }, ctx),
    });
  }
});

/** Person `by`'s own finished attempt, adopted once; refused for anyone but a person and for another kind's flow. */
async function adopted(flow: string, by: Source, attempt: string, ctx: Ctx): Promise<unknown> {
  if (by.kind !== "person") throw invalid("args", `providers: a person signs in to ${flow}`);
  const found = await (await ctx.get(CredentialSignIns, { person: by.person })).adopt({ attempt }, ctx);
  if (found.flow !== flow) throw invalid("args", `providers: a ${found.flow} sign-in can't sign in to ${flow}`);
  return found.credential;
}

/** Loads pi-ai's built-in provider `id` at the first call, and answers the same provider after it. */
function loaderOf(id: string): () => Promise<Provider> {
  let loaded: Promise<Provider | undefined> | undefined;
  return async () => {
    loaded ??= loadProvider(id);
    const provider = await loaded;
    if (provider === undefined) throw new Error(`providers: pi-ai has no provider ${id}`);
    return provider;
  };
}
```

With Secrets, `making` stores the credential and the provider store keeps its token and revision; `authorize` reads
it for the owning thing, and an OAuth refresh replaces it only at the revision that was read:

```ts
// excerpt: providers/store.ts
const secrets = await ctx.get(Secrets, {});
const { token, revision } = await secrets.put({ thing, value: credential }, ctx);
const current = await secrets.get({ thing, token }, ctx); // refused when the token isn't this thing's
const nextRevision = await secrets.replace(
  { thing, token, value: refreshed, expectedRevision: current.revision },
  ctx,
);
```

- **`CredentialFlows`** holds one flow per kind, named as the kind: its methods (OAuth, an API key) from the built-in
  list's labels, and running it to a credential with the provider loaded then. MCP and Radius sign-ins add their flows
  to the same registry later.
- **A provider is loaded at its first use**, a sign-in, a request's auth or its account's models, not at the start:
  the server holds only the providers of its model providers (`loadProvider`, as a worker loads them). Its account
  (`ModelProviderAccount`) goes live once its provider is loaded, so no holder reads a model provider without its
  models.
- **`CredentialSignIns { person }`** is the providers plugin's own object, one per person: a finished sign-in waits
  there, in memory, for its person. Both paths open the object of the person who acts (the maker in `making`, the caller
  in `signInAgain`), so an attempt id someone else started finds nothing.
- **`adopt({ attempt })`** takes the attempt once and answers `{ flow, credential }`. The kind comes from where the
  code runs, never from a data field: each kind's `making` and `signInAgain` close over its flow. A sign-in of another
  flow makes or renews nothing. Neither checks that the account is the same: signing in again may switch the model
  provider to another account at that provider.
- **Each kind is an ordinary kind:** `thingServer` serves it with its own `implement` and hooks, its data in the
  plugin's store keyed by thing. The server's registry is what "installed" means (chapter 9), so a provider missing
  here is in no `makes`.
- **The credential reaches no caller:** the store's named query for `info` leaves it out; `authorize` answers only the
  request auth; a provider's error text reaches neither a caller nor the log.
- **`put` happens before the make commits.** If `making` throws after it, or the make is refused afterwards (Anna lost
  Make while `making` awaited), the things layer removes the secret with the failed make. A committed secret follows
  its owning ordinary thing and is removed after the kind's `deleted` hook. Pi's fixed file vault cannot be unlinked
  or deleted.

### `providers/worker.ts`: `providers`, `models_list` and `ready`

A held model provider with Use becomes one pi-ai provider in the session, under the thing's id, so two model providers
of one pi-ai provider stay two and a model choice names the one it came from. It holds only the models in use: the
session's settings name them, and each is fetched once as its definition (`SessionModels.definition`, from the server)
and added to its provider before the harness configures a conversation with it. Its requests take their auth from the
thing's `authorize` and run on the kind's request code, loaded at the first request.

```ts
// excerpt: providers/worker.ts: each kind registered with its request code, and the interface's one part over the held
// model providers of every kind.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { loadProvider, ModelProviderCode, SessionSettings, thingHarness } from "@earendil-works/p4/v1/worker";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "./contract.ts";
import { ModelsInUse } from "./models-in-use.ts";
import { modelsList } from "./tools.ts";

export default defineFacet((host, self) => {
  // ...ModelProviderCode served here (one entry per kind, the first by plugin name wins)
  for (const Kind of BUILT_IN_MODEL_PROVIDERS) thingHarness(self, Kind);       // each kind registered on the worker
  self.contribute(ModelProviderCode, BUILT_IN_MODEL_PROVIDERS.map((Kind) => ({
    kind: Kind.name,
    load: async () => (await loadProvider(Kind.name.slice("providers.".length)))!,   // pi-ai's, at the first request
  })));
  contribute(host, "providers.worker", (object) => {
    const code = object.registry(ModelProviderCode);
    const settings = object.registry(SessionSettings);                         // the models the session chose
    const inUse = new ModelsInUse(() => settings.value, (kind) => code.value.get(kind)?.value);
    object.on(settings, () => inUse.sync());
    const tools = [modelsList(inUse)];
    thingHarness(object, ModelProviderV1, (things, session) => {
      const usable = things.filter((held) => held.granted.has("use") && code.value.has(held.kind));
      inUse.keep(usable);
      return {
        namespace: { name: "models", description: "The models this session's agents may use." },
        tools,
        providers: usable.map((held) => inUse.provider(held)),
        again: (refresh) => inUse.listen(refresh),                               // a definition in: given again
        effect: async (_h, context) => inUse.attach(session, context),          // SessionModels held for the part
        ready: (context) => inUse.ready(usable, context),
      };
    });
  });
});
```

- **One part over every kind:** `thingHarness(self, ModelProviderV1, part)` gets the held model providers of every kind
  implementing the interface, each with its `kind` and its reference typed as the interface. A kind's request code
  comes from the owner's registry `ModelProviderCode`, keyed by kind; another plugin's provider kind contributes its own
  entry there.
- **`providers`**: one pi-ai `Provider` per held model provider with Use, registered under its thing's id: a model
  choice `{ provider, model, thinking }` names the model provider as its `provider`. A request runs on the model as the
  provider holds it then; one it no longer holds is refused, never sent.
- **Models on demand:** `ModelsInUse` follows each listed provider's rows (`ModelProviderModels`) while a model of it is
  named: a changed list fetches its definitions again (the old one kept meanwhile), a model no longer offered is
  dropped. Each change gives the part again (`again`), so its providers compose a new `Models` and the harness
  configures the model only then.
- **`session.hold(Contract, params, ctx)`** holds a session-scoped object as the session's worker for as long as `ctx`
  lasts; here `SessionModels`, whose `definition` and `list` only the session's worker may call, held with the part's
  `effect` context (the part's `ready` is asked only when a submit or a resume waits). A tool needing an object for one
  call uses `chord(async (ctx) => ..., context)` instead.
- **`ready(ctx)`** resolves once the session's models are complete and the models in use are defined; cancelled by
  `ctx`, it fails saying what is still loading. The harness waits for it at each resume and submit, at most 10 s, and
  asks it again when the session's settings change.
- **`models_list`** answers `SessionModels.list`: the session's model providers' rows, filtered on the server.

### `providers/web.tsx`: the group's heading, each provider's look and sign-in form

```tsx
// excerpt: providers/web.tsx: the model provider interface's page side: the add dialog's group heading, each provider
// kind's look, Settings part (sign in again, for its managers) and sign-in form as its make step, and the model picker.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, componentOf, interfaceHeading, KeyIcon, thingPage } from "@earendil-works/p4/v1/web";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "./contract.ts";
import { ModelPicker } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { ModelPickerView } from "./model-picker.tsx";
import { modelProviderSettings } from "./model-provider-settings.tsx";
import { signInMake } from "./sign-in-form.tsx";

export default defineFacet((_host, self) => {
  interfaceHeading(self, ModelProviderV1, { title: messages.message("modelProviders"), Icon: KeyIcon });
  for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
    const { name } = BUILT_IN_PROVIDERS[at]!;
    thingPage(self, Kind, {
      title: messages.message("providerText", name),
      Icon: KeyIcon,
      views: [],
      Make: signInMake(Kind.name, name),               // the sign-in form: hands { attempt }, never the credential
      Settings: modelProviderSettings(Kind.name),      // status, models, and Sign in again with Manage
    });
  }
  self.contribute(Components, [componentOf(ModelPicker, ModelPickerView)]);
  self.contribute(Translations, messages.translations);
});
```

The sign-in form (`SignInForm`, `providers/sign-in-form.tsx`) holds `CredentialSignIn`: it picks the method (OAuth or a
key, when the kind offers both), starts the person's attempt (or resumes their running one), shows the provider's
address as a link that opens a new tab (the page never navigates away), a device code with its copy button, and each
question as a field, and hands the finished attempt's id on. The Settings part shows the provider, its status and its
account's models; "Sign in again" (with Manage) opens the same form in a sheet and ends with `signInAgain`.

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
retry: one open request per plugin and key. The coding app's first-login ask is the page's: its start screen and the
new-session sheet offer "Sign in to a model provider" while no model is offered (target §25, [ERNDL-1275 p4: Coding
app: the coding and project workspace kinds and the app view](https://linear.app/earendil/issue/ERNDL-1275)).
`requestThing` is the server's way to ask when an app needs it, e.g. from a workspace kind's `made`:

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

1. In Deploy fix, Anna writes "compare with Claude". The agent's models (`models_list`) are only OpenAI's (Anna's
   login from Coding). It runs a script that calls `thing_request` for `providers.anthropic` and gets
   `{ request, status: "waiting for a person" }` at once. It tells Anna it asked.
2. The things plugin raises an inbox item in Deploy fix. Anna is present there and, as the session's maker, holds
   `@make:*`; model provider kinds are `makers: "people"`, so Make for `providers.anthropic` counts for her. Leo, if present, gets the
   item only if his Make there covers `providers.anthropic` (its own, the interface's or `@make:*`).
3. Anna opens the item. It draws Anthropic's `Make`: the sign-in form runs the kind's flow (OAuth); the server holds
   the credential as Anna's attempt; `onReady({ attempt })`.
4. The inbox calls `completeRequest({ request, name: "Anthropic", input: { attempt } })`. The kind's `making` adopts
   the attempt and stores the credential using Pi's fixed file vault, the store keeping only the token and revision.
   One commit makes the login in Deploy fix, writes the Agents' Use and Anna's Manage, consumes the request and stores
   the reply. The request named no workspace, so the login sits in the session and serves only it; asking for
   `workspace: coding` would need the agent present in Coding, which a session's agent isn't (above).
5. The worker's held list gains the model provider; the interface-wide part answers a second provider, under its
   thing's id; `SessionModels` lists it once its rows are in.
6. The notice reaches the conversation. The agent picks a Claude model for itself through its agent thing ([chapter
   11](11-sessions.md)); the worker fetches that model's definition and the harness configures the conversation with it
   before its next request; the agent runs the comparison. At no step did a token pass through the page's state, the
   transcript or the worker's storage.

## Recap

| API | What it does |
|---|---|
| `providers.model-provider` (`ModelProviderV1`), its kinds (`providers.openai`, ...) | the model provider interface: agents' Use gives `authorize`, people's Manage gives sign in again; one kind per provider ([reference](16-reference.md)) |
| harness `providers` | one pi-ai provider per held model provider, under its thing's id |
| harness `ready(ctx)` | resolves once the part's gifts are complete (the session's models, the models in use defined); asked again for changed settings |
| `session.hold(Contract, params, ctx)` | a session-scoped object held as the session's worker while `ctx` lasts |
| `RequestOutcome` | a request's answer: made (with the thing) or declined (with why) |
| `SessionModels { session }` | the model providers the session's agent may Use, nearest last, and `complete`; for the session's worker, one model's `definition` and the merged `list` |
| `ModelProviderModels { provider }`, `NewSessionModels { workspace }` | one model provider's rows, shared by every holder; the model providers a new session's agents there would get |
| `CredentialFlows`, `CredentialSignIns { person }`, `CredentialSignIn` | the sign-in flows (one per kind), a person's attempts, the page's sign-in (server and page) |
| `ModelProviderCode`, `ModelDefinitions` | a kind's request code on the worker, its models' definitions on the server, keyed by kind |
| `Secrets.put({ thing, value })` | stores a secret using Pi's fixed file vault, answers `{ token, revision }` (server only) |
| `Secrets.get` / `replace` / `remove` | read, refresh in place, drop a secret, always with its owning thing |
| `secrets.vault` (`VaultV1`), `secrets.file` | the vault interface and its sealed-file kind, Pi's `one` vault |
| `thing_request`, `session.request(args, api, ctx)` | an agent asks people for a thing; answers at once, the reply comes as a notice |
| `Workspace.requestThing({ kind, why })` | a person asks for a kind, or any kind of an interface (not guests) |
| `requestThing(things, Kind, { workspace, why, key, by }, ctx)` | server code asks; one open request per plugin and key; no reply |
| `Workspace.completeRequest`, `declineRequest` | the inbox's answers, bound to the request, one winner |

Next: [11 · Sessions](11-sessions.md), where Anna starts Deploy fix and its agents live in a thing of their own.
