# 10 · Logins and secrets: signing in to OpenAI

## The use case

Anna wants the agents in Coding to answer with OpenAI's models. She signs in to OpenAI once, in Coding, so every
session below gets the models. The OAuth token must never show up anywhere people or agents can read: not in the
login's state, not in a transcript, not in a tool result, not in an export. Later, in Deploy fix, Anna asks the agent
to compare its answer with Claude. There is no Anthropic login above the session, and an agent may never make one: a
credential is always a person's decision. So the agent asks, Anna gets the request in her inbox, signs in, and the
agent carries on with Claude.

## What you'll learn

- **The login family** `providers.login`: one family member per provider, people's Manage and the agents' Use
  (`authorize`), the harness part's `providers` and `ready`, and `session.hold` for a session-scoped object.
- **The vault:** `Secrets.put`, `get`, `replace`, with a sign-in attempt as the only way a secret comes in; vaults are
  a family whose `one` thing (`secrets.file`) sits in Pi.
- **Requests:** an agent's `thing_request` (`session.request`), the inbox, `Workspace.completeRequest` and
  `declineRequest`, and a request from a page (`Workspace.requestThing`) or from server code (`requestThing`).

## What Anna sees

*Adding a login in Coding: the login family's members, one per provider, then the chosen provider's sign-in.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Coding</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Add · Login</div>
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

*The request in Anna's inbox, as a sheet over the coding app: the login family's own sign-in form, nothing written for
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

### Logins are a family

**Problem.** Every provider signs in its own way (OAuth at OpenAI, a key for a compatible endpoint), lists its models
its own way and needs its own request code. Yet "the agents may use this login's models" and "Anna may sign in again"
mean the same for all of them.

**Example.** `providers.login` is a family ([chapter 9](09-interfaces-machines.md)). Its ticks are the agents' **Use**,
which gives `authorize` (the request auth of one model request), and people's **Manage** (sign in again). Its default
grant gives the agents Use and nobody else anything: the maker and the owner get Manage as maker and owner. Each
provider is a family member: `providers.openai`, `providers.anthropic`, `providers.github-copilot`,
`providers.compatible`. A family member supplies its sign-in form (page), its model list (server) and its request code
(worker).

A login reaches the workspaces below the one it is linked in, like any thing ([chapter 5](05-workspaces.md)): Anna's
OpenAI login in Coding serves Deploy fix, but not Weekly shop, a session in Family, because Coding isn't above Family.
For both, she would link it in Pi.

**Rule.** A login is a person's decision: the family and every family member is `makers: "people"`. Removing a login is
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
or above the workspace the owner is made in. Vaults are themselves a family, `secrets.vault`; p4 builds one family
member, `secrets.file` (sealed on disk), made in Pi as the family's `one` thing. A worker can't reach `Secrets` at all.

*Where Anna's OpenAI credential lives: the vault holds the value, the login's store the token, the worker only the auth
of one request.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    SI["OpenAI.page Make<br/><small>sign-in, hands { attempt }</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    LP["login harness part<br/><small>providers, ready</small>"]
  end
  subgraph SERVER["Server"]
    LK["providers.login<br/><small>making, authorize</small>"]
    V[("secrets.file vault<br/><small>sealed credentials</small>")]
    LS[("LoginStore<br/><small>thing → token</small>")]
  end
  API[("OpenAI<br/><small>the provider, outside p4</small>")]
  SI -- "make(LoginKind, { familyMember: OpenAI, input: { attempt } })" --> LK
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
but the login family is `makers: "people"`, so `session.makes` never offers logins. The agent must not wait for an
answer either: a person may take hours, and the run would sit busy.

**Example.** The agent calls `thing_request`, which every agent has (in the namespace `things`, behind code mode). The
tool answers at once: `{ request, status: "waiting for a person" }`. The things plugin raises an **inbox** item for
the people present in the session who may make Anthropic logins there. Anna opens it; the item draws the Anthropic
family member's own `Make` part, the sign-in form the add dialog uses. When she is done, the inbox calls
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
  participant L as Server: login family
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

### `providers/contract.ts`: the family and its family members

```ts
// excerpt: providers/contract.ts
// the login family. One kind for every sign-in at a model provider: its state, ticks and default ticks once. One
// family member per provider (this tutorial plugin has four; the real one has every pi-ai built-in) supplies the
// sign-in form (page), the model list (server) and the request code (worker). The credential is in no state, input or
// result but `authorize`'s, which only a session's worker gets.

import type { ComponentType } from "react";
import {
  type Api,
  arr,
  type Ctx,
  defineThingFamily,
  familyMemberParts,
  type MessageData,
  method,
  type Model,
  nul,
  obj,
  oneOf,
  type Provider,
  type Static,
  str,
  union,
} from "@earendil-works/p4/v1";
import type { MakeProps } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

// ModelInfo, RequestAuth and SignInMethod, the schemas the facets share, stand above in this file (not shown).

/** A login as everyone let in sees it: provider, how it signs in, whether its credential works, its models. */
export const LoginInfo = obj({
  provider: str(),
  providerName: str(),
  method: SignInMethod,
  status: oneOf("signedIn", "signInAgain"),
  models: arr(ModelInfo),
});

/** What a make step hands over: a finished sign-in attempt of its maker, never a secret. */
export const LoginInput = obj({ attempt: str() });

/**
 * What a family member supplies on the server: its provider's full model definitions for one credential (pi-ai's, what a
 * request needs; the catalog loop asks and derives the pickers' `ModelInfo` summaries from them).
 */
export type LoginServer = { models(credential: string, ctx: Ctx): Promise<readonly Model<Api>[]> };

/** What a family member supplies on a session's worker: the provider's request code, loaded on the first request. */
export type LoginWorker = { requestCode(): Promise<Provider> };

/** What a family member supplies on the page: its name and icon, and its sign-in form as the make step. */
export type LoginPage = { title: MessageData; Icon: ComponentType; Make: ComponentType<MakeProps<Static<typeof LoginInput>>> };

export const LoginKind = defineThingFamily("providers.login", {
  version: 1,
  makers: "people",
  // `login` (null until the credential is stored) is given by no tick: for everyone let in.
  state: { login: union([LoginInfo, nul()]) },
  methods: {
    authorize: method(obj({}), RequestAuth),
    signInAgain: method(LoginInput),
  },
  ticks: {
    use: { label: messages.message("tickUse"), for: "agents", gives: ["authorize"] },
    manage: { label: messages.message("tickManage"), for: "people", gives: ["signInAgain"] },
  },
  // No `everyone`, no `guests`: only the maker, the owner and the agents are let in.
  defaultTicks: { agents: ["use"] },
  familyMembers: familyMemberParts<{ server: LoginServer; worker: LoginWorker; page: LoginPage }>(),
});

/** One login family member per provider: the same make input, no config. */
function loginFamilyMember(provider: string) {
  return LoginKind.familyMember(`providers.${provider}`, { version: 1, makers: "people", config: obj({}), input: LoginInput });
}

export const OpenAI = loginFamilyMember("openai");
export const Anthropic = loginFamilyMember("anthropic");
export const GitHubCopilot = loginFamilyMember("github-copilot");
export const Compatible = loginFamilyMember("compatible");
```

- **Use is for agents only.** A person never gets `authorize`, so no page can read a request's auth. People's tick is
  Manage.
- **No `everyone` grant.** Leo isn't let in on Anna's login: it isn't in his lists. His sessions' agents still get its
  models, through the Agents row.
- **The make input is an attempt id.** The things layer stores a pending make's input; an attempt id is safe to store,
  a token isn't.

### `providers/server.ts`: the login on the server, the credential in the vault

`Secrets` is a server-only object (`/v1/server`). Each provider's family member puts the credential in its `making`;
the family's object replaces it when a manager signs in again.

```ts
// providers/server.ts: the login family's object: its info for everyone let in, `authorize` for the agents (Use), sign
// in again for its managers (Manage). Each provider's family member brings its model definitions and a `making` that
// closes over its provider: the credential goes from the maker's finished sign-in attempt into the vault, and the
// login's store keeps only the token.

import { type Ctx, defineFacet, forbidden, invalid, type Source, Translations } from "@earendil-works/p4/v1";
import { callerOf, Secrets, thingFamilyMemberServer, thingServer } from "@earendil-works/p4/v1/server";
import { catalogOf } from "./catalog.ts";
import { LoginAttempts, LoginStore } from "./contract.server.ts";
import { Anthropic, Compatible, GitHubCopilot, LoginKind, OpenAI } from "./contract.ts";
import { loginOf } from "./login-info.ts";
import { messages } from "./messages.ts";
import { serveLoginAttempts } from "./sign-in.ts";
import { serveLoginStore } from "./store.ts";

export default defineFacet((host, self) => {
  serveLoginStore(host);
  serveLoginAttempts(host);
  thingServer(host, LoginKind, {
    implement: ({ thing, caller, self }) => {
      const store = self.get(LoginStore, {});
      const secrets = self.get(Secrets, {});
      return {
        login: loginOf(self, store, thing),
        // Use: the request auth of one model request; the store reads the secret and refreshes it when it expired.
        authorize: (_args, ctx) => store.authorize({ thing }, ctx),
        // Manage: a new sign-in at the login's own provider, the caller's own attempt; same token, same vault.
        signInAgain: async ({ attempt }, ctx) => {
          if (caller.kind !== "person") throw forbidden("providers: only a person signs in");   // Manage is for people
          const attempts = await ctx.get(LoginAttempts, { person: caller.person });
          const { provider, credential } = await attempts.adopt({ attempt, thing }, ctx);
          const { token, provider: own } = await store.tokenOf({ thing }, ctx);
          if (provider !== own) throw invalid("args", `providers: a ${provider} sign-in can't renew a ${own} login`);
          await secrets.replace({ token, owner: thing, value: credential }, ctx);
          await store.signedIn({ thing }, ctx);
          return null;
        },
      };
    },
  });
  thingFamilyMemberServer(host, OpenAI, serverPart("openai"));
  thingFamilyMemberServer(host, Anthropic, serverPart("anthropic"));
  thingFamilyMemberServer(host, GitHubCopilot, serverPart("github-copilot"));
  thingFamilyMemberServer(host, Compatible, serverPart("compatible"));
  self.contribute(Translations, messages.translations);
});

/**
 * One provider's server part: its model definitions for a credential, `making` closing over the provider, and the
 * `deleted` that undoes what `making` wrote (the hooks of the part whose `making` ran are the ones that run).
 */
function serverPart(provider: string) {
  return {
    models: (_config: Record<string, never>, credential: string, ctx: Ctx) => catalogOf(provider, credential, ctx),
    making: loginMaking(provider),
    // Safe to repeat: after a make refused past `making`, and after the last unlink.
    deleted: async (thing: string, ctx: Ctx) => (await ctx.get(LoginStore, {})).remove({ thing }, ctx),
  };
}

/**
 * Before the commit that makes a `provider` login: adopts the maker's own finished attempt, once, refuses one for
 * another provider, and puts the credential into the vault (the nearest at or above `workspace`, where it is made).
 */
function loginMaking(provider: string) {
  return async ({ thing, workspace, input, by }: { thing: string; workspace: string; input: { attempt: string }; by: Source }, ctx: Ctx) => {
    const maker = callerOf(by);
    if (maker.kind !== "person") throw forbidden("providers: a login is made by a person signing in");
    const attempts = await ctx.get(LoginAttempts, { person: maker.person });
    const adopted = await attempts.adopt({ attempt: input.attempt, thing }, ctx);
    if (adopted.provider !== provider) throw invalid("args", `providers: a ${adopted.provider} sign-in can't make a ${provider} login`);
    const secrets = await ctx.get(Secrets, {});
    const token = await secrets.put({ value: adopted.credential, owner: thing, workspace }, ctx);
    await (await ctx.get(LoginStore, {})).create({ thing, provider, token }, ctx);
  };
}
```

Inside `LoginStore.authorize`, the store reads the value back for that owner, and writes a refreshed one in place:

```ts
// excerpt: providers/store.ts
// inside LoginStore.authorize
const value = await secrets.get({ token, owner: thing }, ctx);           // refused when the token isn't this owner's
await secrets.replace({ token, owner: thing, value: refreshed }, ctx);   // an OAuth refresh: same token, same vault
```

- **`LoginAttempts { person }`** is the providers plugin's own object, one per person (main's `SignIns { owner }`): a
  finished sign-in waits there, in memory, for its person. Both paths open the object of the person who acts (the
  maker in `making`, the caller in `signInAgain`), so an attempt id someone else started finds nothing.
- **`adopt({ attempt, thing })`** takes the attempt once and answers `{ provider, credential }`. The login's provider
  comes from where the code runs, never from a data field: each family member's `making` closes over its provider
  (`loginMaking("openai")`), and `signInAgain` compares with the provider stored for the login. A sign-in for another
  provider makes or renews nothing. Neither checks that the account is the same: signing in again may switch the
  login to another account at that provider.
- **The part that writes cleans up:** `making` writes the login's store row, so the same part's `deleted` removes it,
  both when the commit is refused after `making` (Anna lost Make meanwhile) and when the last link goes. The family
  has no `making`, so it has no `deleted` either.
- **Every family member registers here:** `thingFamilyMemberServer(host, Member, part)`, one call per provider, brings
  each provider's server part, its `models` (full definitions from the plugin's `catalogOf`, from which the catalog loop derives
  the pickers' `ModelInfo`), its `making` and its `deleted`. The server's registry is what "installed" means (chapter 9), so a
  provider missing here is in no `makes`. These are the complete files of a tutorial plugin with four providers on
  purpose; the real providers plugin registers every pi-ai built-in provider the same way. The facet also serves the
  plugin's private store and sign-in objects.
- **`put` happens before the commit.** If `making` throws after it, or the make is refused afterwards (Anna lost Make
  while `making` awaited), the things layer removes the secret with the failed make. After the login's `deleted`, its
  secret goes too: the kind writes no cleanup for it.
- **The vault is bound at `put`.** Linking the login elsewhere, or a nearer vault added later, changes nothing: `get`
  resolves by the token's binding.
- **A vault in use stays.** Unlinking Pi's file vault while Anna's login keeps a secret in it is refused with "vault in
  use", naming no owner (the caller may not see it).

### `providers/worker.ts`: `providers` and `ready`

A held login with Use becomes one model provider in the session: `openai~<login id>`, so two logins of one provider
stay two providers and a model choice names the login it came from. Its models are the login's entry in the session's
catalog, `SessionModels`, which the server computes. The harness waits for every part's `ready` before it picks a
model, so the first submit after a worker start never picks from a half-loaded catalog.

```ts
// providers/worker.ts: the login family's harness part. Each login the agent holds with Use gives one model provider
// of its own: its models are the login's entry in the session's catalog (`SessionModels.catalog`), its request auth the
// login's `authorize` on the server at each request, its request code its family member's. Every request waits for the
// session's models to be complete and is made on the model as the catalog has it then.

import { type Api, BACKGROUND_CONTEXT, type Context, defineFacet, type Model, PluginError, type Provider, type Reference, SessionModels, until, withAbortSignal } from "@earendil-works/p4/v1";
import { type HarnessSession, type HeldThing, lazyStream, thingFamilyMemberHarness, thingHarness } from "@earendil-works/p4/v1/worker";
import { Anthropic, Compatible, GitHubCopilot, LoginKind, OpenAI } from "./contract.ts";
import { requestCodeOf } from "./request-code.ts";

/** A login the agent holds. */
type Login = HeldThing<typeof LoginKind>;

/** The session's models as a provider reads them: the catalog now, and a wait until it is complete. */
type Catalog = { now: () => readonly { login: string; models: unknown }[]; complete: (ctx: Context) => Promise<void> };

export default defineFacet((_host, self) => {
  // Each provider's request code (pi-ai's, loaded on its first request): the worker part `familyMemberPart` gives below.
  thingFamilyMemberHarness(self, OpenAI, { requestCode: () => requestCodeOf("openai") });
  thingFamilyMemberHarness(self, Anthropic, { requestCode: () => requestCodeOf("anthropic") });
  thingFamilyMemberHarness(self, GitHubCopilot, { requestCode: () => requestCodeOf("github-copilot") });
  thingFamilyMemberHarness(self, Compatible, { requestCode: () => requestCodeOf("compatible") });
  thingHarness(self, LoginKind, (things, session) => {
    const catalog = sessionCatalog(session, things);
    return {
      providers: things.flatMap((held) => {
        const provider = loginProvider(held, catalog);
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
function sessionCatalog(session: HarnessSession, logins: readonly Login[]): Catalog {
  let models: Reference<typeof SessionModels> | undefined;
  return {
    now: () => models?.catalog?.value ?? [],
    complete: async (ctx) => {
      models ??= await session.hold(SessionModels, { session: session.session }, ctx);
      await complete(models, logins, ctx);
    },
  };
}

/** Resolves once the session's models are complete; cancelled by `ctx`, fails naming the logins still loading. */
async function complete(models: Reference<typeof SessionModels>, logins: readonly Login[], ctx: Context): Promise<void> {
  try {
    await until(models.complete, (done) => done, ctx);
  } catch {
    const listed = new Set((models.catalog?.value ?? []).map(({ login }) => login));
    const loading = logins.filter(({ thing }) => !listed.has(thing)).map(({ thing }) => thing);
    throw new PluginError("providers.loading", `providers: the models of logins ${loading.join(", ")} are still loading`, { loading });
  }
}

/** Login `held`'s provider, under the login's id; `undefined` without Use or before its credential is stored. */
function loginProvider({ thing, ref, familyMemberPart: member }: Login, catalog: Catalog): Provider | undefined {
  const shown = ref.login.value;
  if (shown === null || ref.authorize === undefined || member === undefined) return undefined;
  // Under the login's own id: a `ModelChoice` names its login, so the harness finds the model by it.
  const id = thing;
  /** The login's models in the catalog now, under this provider's id. */
  const modelsNow = (): Model<Api>[] => {
    const entry = catalog.now().find(({ login }) => login === thing);
    // Assumed until step 2 types `SessionModels.catalog`: its entries are pi-ai's own model definitions for the account.
    return ((entry?.models ?? []) as Model<Api>[]).map((model) => ({ ...model, provider: id }));
  };
  /** One request: the request code first (its first load may take a while), then the complete catalog's model. */
  const request = (
    model: Model<Api>,
    signal: AbortSignal | undefined,
    run: (code: Provider, model: Model<Api>) => ReturnType<Provider["streamSimple"]>,
  ) =>
    lazyStream(model, async () => {
      const code = await member.requestCode();
      await catalog.complete(signal === undefined ? BACKGROUND_CONTEXT : withAbortSignal(signal, BACKGROUND_CONTEXT));
      // Read and sent with nothing awaited between: a model hidden meanwhile is refused, never sent.
      const now = modelsNow().find((offered) => offered.id === model.id);
      if (now === undefined) throw new PluginError("providers.hidden", `providers: ${id} offers no model ${model.id} any more`);
      // pi-ai's request code checks the model's own provider id, so requests go out under `shown.provider`.
      return run(code, { ...now, provider: shown.provider });
    }, undefined, signal);
  return {
    id,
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

- **`providers`**: one pi-ai `Provider` per held login, registered under the login's id: a model choice
  `{ provider, model, thinking }` names the login as its `provider`.
- **`session.hold(Contract, params, ctx)`** holds a session-scoped object as the session's worker for as long as `ctx`
  lasts; here `SessionModels`, whose catalog only the session's worker may read, held with the `ready` context, which
  ends when the part is given again (the logins changed) or the harness closes. Each part's hold is its own reference,
  Chord sharing one wire hold among the worker's references to one object. A tool needing an object for one call uses
  `chord(async (ctx) => ..., context)` instead, whose references go when it settles.
- **`ready(ctx)`** resolves once what the part gives is complete; cancelled by `ctx`, it fails saying what is still
  loading. The harness calls it once per give and waits for it at each resume and submit, at most 10 s: a login that
  never loads can't stop the agent.
- **`catalog`, not `models`:** `SessionModels.models` holds the pickers' summaries (`{ id, name, reasoning,
  contextWindow }`); only the session's worker is granted `catalog`, the full definitions a request needs.
- **Checked at each request:** a request waits for the catalog to be complete again and takes the model as the catalog
  has it then, after loading the request code; a model a login lost meanwhile is refused instead of sent.
- **`authorize` at each request.** The credential stays on the server. Only the session's worker holds a reference with
  `authorize`; the answer lives in memory for one request. No tool result, prompt or environment variable gets it.

### `providers/web.tsx`: the login's look, its sign-in forms

```tsx
// providers/web.tsx: the login family's page side: its title and Settings part (sign in again, for its managers), and
// each provider's look and sign-in form as its make step.

import { defineFacet, Translations, withTicks } from "@earendil-works/p4/v1";
import { KeyIcon, type MakeProps, pluginTitle, thingFamilyMemberPage, thingPage, type ThingViewProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { Anthropic, Compatible, GitHubCopilot, LoginKind, OpenAI } from "./contract.ts";
import { messages } from "./messages.ts";
import { SignInFlow } from "./sign-in.tsx";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: KeyIcon });
  thingPage(self, LoginKind, { title: messages.message("login"), Icon: KeyIcon, views: [], Settings: LoginSettings });
  thingFamilyMemberPage(self, OpenAI, { title: messages.message("openai"), Icon: KeyIcon, Make: signInStep("openai") });
  thingFamilyMemberPage(self, Anthropic, { title: messages.message("anthropic"), Icon: KeyIcon, Make: signInStep("anthropic") });
  thingFamilyMemberPage(self, GitHubCopilot, { title: messages.message("githubCopilot"), Icon: KeyIcon, Make: signInStep("github-copilot") });
  thingFamilyMemberPage(self, Compatible, { title: messages.message("compatible"), Icon: KeyIcon, Make: signInStep("compatible") });
  self.contribute(Translations, messages.translations);
});

/** A provider's make step: its sign-in flow, which hands the finished attempt's id, never the credential. */
function signInStep(provider: string) {
  return function SignInStep({ onReady }: MakeProps<{ attempt: string }>) {
    return <SignInFlow provider={provider} onDone={(attempt) => onReady({ attempt })} />;
  };
}

/** The login's Settings part: provider and status for everyone let in; "Sign in again" for its managers. */
function LoginSettings({ ref }: ThingViewProps<typeof LoginKind>) {
  const { t } = useMessages(messages);
  const login = useWatch(ref.login);
  const manage = withTicks(ref, "manage");                       // absent without Manage
  const action = useAction();
  if (login === undefined || login === null) return <p>{t("signingIn")}</p>;
  return (
    <section>
      <p>{login.providerName} · {login.status === "signedIn" ? t("signedIn") : t("signInAgainNeeded")}</p>
      {manage && <SignInFlow provider={login.provider} onDone={(attempt) => action.run((ctx) => manage.signInAgain({ attempt }, ctx))} />}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
```

`SignInFlow` (`providers/sign-in.tsx`, the plugin's own, as on main) starts an attempt on the server, opens the
provider's page or asks for a key, and calls `onDone` with the attempt's id when the server holds the credential.

### Requests: asking from the agent

From step 5 of the rework, the things layer's harness part gives every agent `thing_request` in the namespace
`things`. The model finds it with `searchTools` and calls it from a script:

```ts
// excerpt: code-mode script (Deploy fix)
const { request } = await tools.thing_request({
  kind: "providers.login",
  familyMember: "providers.anthropic",
  why: "Sign in to Anthropic so I can compare the fix with Claude.",
});
// carries on at once; the answer arrives later as a notice in this conversation
```

Inside, the tool calls `session.request`. A plugin's own tool may call it too:

```ts
// excerpt: worker code
// a plugin's own tool
const { request } = await session.request({ kind: LoginKind, familyMember: Anthropic, why }, api, ctx);   // workspace: the session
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
Workspace.completeRequest({ request, familyMember?, name, input }, ctx)   // → { thing }
Workspace.declineRequest({ request, why? }, ctx)
// the answer the asker gets, as a notice: RequestOutcome (/v1)
type RequestOutcome = { kind: "made"; request: string; thing: string } | { kind: "declined"; request: string; why?: string };
```

- **Completing is bound to the request.** The thing is made in the stored workspace, of the stored kind and family
  member, through `make`'s path: the responder must be present with Make for exactly that pair, the input is checked,
  and all of it again at the commit after `making`. That commit consumes the request.
- **One winner.** If Leo also opened the item and finishes second, his completion is refused ("already done"), makes
  nothing, and his sign-in attempt is discarded.
- **A request naming no family member** ("a login, any provider") is completed with one the person picks from `makes`.
- **Declining** needs Make for the stored pair there. A request closes when its session or workspace goes.
- **Open ([ERNDL-707 Inbox (questions, approvals, notices)](https://linear.app/earendil/issue/ERNDL-707), Armin):**
  whether a request can be claimed ("Anna is on it") so two people don't both sign in.

### Requests from a page and from server code

A person can ask too. In the coding app ([chapter 12](12-an-app.md)), someone whose model picker offers nothing and who
may not make logins asks someone who can:

```tsx
// coding/ask-for-login.tsx: "Ask for a login", shown when the session has no model to offer.
import { LoginKind, withTicks } from "@earendil-works/p4/v1";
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
      <button onClick={() => action.run((ctx) => ask.requestThing({ kind: LoginKind.name, why: t("needLoginWhy") }, ctx))}>{t("askForLogin")}</button>
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}
```

Server code asks with `requestThing`. It gets no reply: the thing appears where it asked. A `key` makes it safe to
retry: one open request per plugin and key. The coding app asks for the first login when Coding is made (chapter 12
calls this from Coding's `made`):

```ts
// coding/first-login.ts
import { type Ctx, LoginKind, type Source } from "@earendil-works/p4/v1";
import { requestThing, Things } from "@earendil-works/p4/v1/server";

/** Asks the people who may make a login in `coding` for one: a fresh install shows "Sign in to start". */
export async function askForFirstLogin(coding: string, by: Source, ctx: Ctx): Promise<void> {
  const things = await ctx.get(Things, {});
  await requestThing(things, LoginKind, { workspace: coding, why: "Sign in to start", key: "first-login", by }, ctx);
}
```

## What happens when the agent asks for Claude

1. In Deploy fix, Anna writes "compare with Claude". The agent's catalog has only OpenAI models (Anna's login from
   Coding). It runs a script that calls `thing_request` for `providers.login` / `providers.anthropic` and gets
   `{ request, status: "waiting for a person" }` at once. It tells Anna it asked.
2. The things plugin raises an inbox item in Deploy fix. Anna is present there and, as the session's maker, holds
   `@make:*`; logins are `makers: "people"`, so Make for an Anthropic login counts for her. Leo, if present, gets the
   item only if his Make there covers logins.
3. Anna opens the item. It draws Anthropic's `Make`: `SignInFlow` runs the OAuth flow; the server holds the
   credential as Anna's attempt; `onReady({ attempt })`.
4. The inbox calls `completeRequest({ request, name: "Anthropic", input: { attempt } })`. The login's `making` adopts
   the attempt, puts the credential into Pi's file vault (the nearest at or above Deploy fix) and stores the token.
   One commit makes the login in Deploy fix, writes the Agents' Use and Anna's Manage, consumes the request and stores
   the reply. The request named no workspace, so the login sits in the session and serves only it; asking for
   `workspace: coding` would need the agent present in Coding, which a session's agent isn't (above).
5. The worker's held list gains the login; the login part answers a second provider, `anthropic~<id>`, and `ready`
   waits until `SessionModels` lists its models.
6. The notice reaches the conversation. The agent picks a Claude model for itself through its agent thing
   ([chapter 11](11-sessions.md)) and runs the comparison. At no step did a token pass through the page's state, the
   transcript or the worker's storage.

## Recap

| API | What it does |
|---|---|
| `providers.login` (`LoginKind`) | the login family: agents' Use gives `authorize`, people's Manage gives sign in again ([reference](16-reference.md)) |
| harness `providers` | one model provider per held login, under the login's id |
| harness `ready(ctx)` | resolves once the part's gifts are complete (the session's models) |
| `session.hold(Contract, params, ctx)` | a session-scoped object held as the session's worker while `ctx` lasts |
| `RequestOutcome` | a request's answer: made (with the thing) or declined (with why) |
| `SessionModels { session }` | the models the session's agent may use, one entry per login, and `complete` |
| `Secrets.put({ value, owner, workspace })` | stores a secret in the nearest vault, answers its token (server only) |
| `Secrets.get` / `replace` / `remove` | read, refresh in place, drop a secret, always with its owner |
| `secrets.vault`, `secrets.file` (`VaultKind`) | the vault family and its sealed-file family member, Pi's `one` vault |
| `thing_request`, `session.request(args, api, ctx)` | an agent asks people for a thing; answers at once, the reply comes as a notice |
| `Workspace.requestThing({ kind, familyMember?, why })` | a person asks (not guests) |
| `requestThing(things, Kind, { workspace, why, key, by }, ctx)` | server code asks; one open request per plugin and key; no reply |
| `Workspace.completeRequest`, `declineRequest` | the inbox's answers, bound to the request, one winner |

Next: [11 · Sessions](11-sessions.md), where Anna starts Deploy fix and its agents live in a thing of their own.
