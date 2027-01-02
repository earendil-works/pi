# Changelog

## [Unreleased]

### New Features

- **Your plugins keep working after an update**: a plugin gets what it uses of Pi's own plugins as it was in the Pi Roam it was written for, and Pi translates. Its page under Plugins says which version that is. What an update does change is under Breaking Changes. See [When Pi Roam is updated under your plugin](docs/writing-plugins.md#7-data-changes-after-shipping-and-a-new-pi-roam).
- **Plugins bring the plugins they need**: installing one installs what it requires, and updates what is too old, after one yes. A plugin's page shows what is missing, off or too old. See [I want my plugin to bring the plugins it needs](docs/recipes.md#i-want-my-plugin-to-bring-the-plugins-it-needs).
- **You decide which tools agents get, place by place**: the tools for documents, widgets, boards, sessions, projects, instructions and MCP servers come in sets with a switch per tool, and "Agents in here can change this" keeps agents from changing a place's settings.
- **Pi on your home screen**: "Add to home screen" on a phone and "Open Pi as an app" on a computer, in Your settings. On an iPhone or iPad the icon signs itself in.
- **Share and Settings where you are**: in a tab's menu, in the ⋯ of a thing or place shown by itself, and in the sidebar. Plugins can add items to a tab's menu. See [I want my item in a tab's menu](docs/recipes.md#i-want-my-item-in-a-tabs-menu).
- **Port forwards in a machine's Settings**: open one, make it public or private, copy its link, close it.
- **Plugins install without Node or npm on your computer**: the Mac app and the command-line install bring their own npm.

### Breaking Changes

**Installed plugins keep working as they are,** but for the few the first part names. A plugin gets the contracts of Pi Roam's own plugins as they were in the version it was written for (1.12.0 at least), and the running Pi translates between those and its own. What breaks is in two parts:

- **When Pi Roam is updated**: what Pi does differently, for every Pi and every plugin, whatever version the plugin was written for. Look at the first entry before you update: places with "Inherit things" off lose what came down to them from above.
- **Once you build your plugin with 1.13.0**: what an author changes after raising the version in `devDependencies`. A plugin nobody touches isn't hit.

#### When Pi Roam is updated

- In a place whose "Inherit things" is off, rules and policies from above no longer apply: nothing that lives in a place above comes down to it, unless somebody shows it there. Until now this let some things through: plugins' command rules, policies, sandbox machines, bots, robots and settings (every kind that sets `placeAtLeast`), and Agent to agent. The agents there also lose the tools for documents, widgets, boards, sessions, projects, instructions and MCP servers: every session had them, and they now come from seven tool sets at Global (see Added). Nothing is deleted: what lives in such a place stays, people make and change things there as before, and above it everything applies as it did. **Look before you update:** a rule that kept agents from running a command no longer checks them there.

  Such a place says so in its Settings, under Inherit things: "Off: nothing from … is inherited here." To give it something back, press Enable here on it under Disabled here, or make one in the place. An agent that is Admin finds what doesn't come down to each place, before and after the update, and shows a thing again:

  ```ts
  for (const place of await tools.pi__things__workspace__workspaces({})) {
  	if (place.inert) continue; // named only, you have no role there
  	const things = await tools.pi__things__workspace__things({ workspace: place.workspace });
  	const hidden = things.filter((thing) => thing.hidden).map(({ name, thing }) => `${name} (${thing})`);
  	if (hidden.length > 0) text(`${place.path.map(({ name }) => name).join(" / ")} ${place.workspace}: ${hidden.join(", ")}`);
  }
  await tools.pi__things__workspace__hide({ workspace, thing, shown: true }); // show one again
  ```

  Whom it hits: every Pi with such a place, and plugins whatever Pi Roam they were written for. A plugin's code doesn't change, but in such a place its things can be missing, and so can other plugins' tools its agents call (a message to another session, a new session). Code that takes `placeAtLeast` to mean "comes down to every place" is wrong now. Server code shows a thing with Hide at the place:

  ```ts
  // Before: nothing to do, the rules came down to every place
  // After
  const place = withTicks(await ctx.get(Workspace, { workspace }), "hide");
  await place?.hideThing({ thing: rules, shown: true }, ctx);
  ```

- A plugin whose author allows only Pi Roam 1.12 (`"@earendil-works/pi-roam": "~1.12.0"` in its `peerDependencies`) keeps running where it is installed, and its page under Plugins says "Needs Pi Roam ~1.12.0, runs on 1.13.0"; it can't be newly installed until its author allows 1.13. A few plugins turn themselves off on a version of Pi Roam they don't know: what they add is missing then, and some say so in their settings, until their author updates them.

- Agents need Admin to delete or move a tool set, a setting (session defaults, AGENTS.md files, skills, prompt templates, `mcp.json`, the public address), instructions, an MCP server, a machine or a model provider; Editor was enough, and a session's own agents are Editor of it (disabling one took Admin already). Nothing changes for people. Give the agents Admin at the place if they are to do it:

  ```ts
  // Before: agents that are Editor of `workspace`
  await tools.pi__things__workspace__remove({ workspace, thing: documentTools }); // { removed: true }
  // After: refused, naming Admin; a person gives the role, or the agents ask for it
  await tools.pi__things__workspace__ask_elevation({ workspace, why: "Replace the document tools here" });
  ```

  Whom it hits: agents and scripts that delete or move one of Pi Roam's own. A tool set a plugin declares with `toolSwitches` asks for Admin once the plugin is built with 1.13.0 (its kind then sets `placeAtLeast: { people: editor, agents: admin }`); written for 1.12.0 it goes on asking for Editor.

- Agents no longer make the first tool set or setting of a place: where none of a kind is in effect (missing, disabled or not inherited), its `make`, `config`, `switch` and `configure` are gone too. A person adds it, or agents elsewhere that are Admin there do. Whom it hits: agents that use Pi Roam's own sets and settings. A plugin's own tool set follows once the plugin is built with 1.13.0; until then its agents that are Admin still make the first one.

- `AgentConversation` (`/v1/sessions`) gives system messages without their text, in `view` and `entries`, to every reader: `content` is empty, `sections` is gone, and `emptied.chars` says how long the text was. Whom it hits: every plugin that reads the prompt there, also one written for 1.12.0: it gets an empty text, so what it counts or shows of the prompt is 0. `emptied.chars` is enough for a count. For the text, read the conversation on the session's worker, where entries are whole, and don't pass it on to people who only have Read:

  ```ts
  // Before, on a page or the server
  const prompts = view.entries.filter(SystemEntry.is);
  // After, in the worker facet (`SessionHarness` from /v1/worker/harness)
  const open = await until(self.registry(SessionHarness), (harness) => harness !== undefined, ctx);
  const conversation = await open!.durable.root(ctx);
  const { items } = await conversation.entries({ order: "ascending" }, 100, undefined, ctx);
  const prompts = items.filter(SystemEntry.is);
  ```

- The agents' `pi__control__plugins__update` answers `{ kind: "updated", changed, notes }`, and `pi__control__plugins__remove` refuses to remove a source while other plugins need its plugins. Whom it hits: scripts, skills and prompts that call them, whatever Pi Roam they were written for; a plugin's code that calls `ControlPlugins` isn't hit, see `ControlPlugins` below:

  ```ts
  // Before
  const { sources } = await tools.pi__control__plugins__update({ source });
  await tools.pi__control__plugins__remove({ source });
  // After
  const { sources } = (await tools.pi__control__plugins__update({ source })).changed;
  await tools.pi__control__plugins__remove({ source, anyway: true }); // once the person said yes
  ```

- Whoever can see a machine sees its open port forwards and their public links, in its Settings, also where the port forward tools are disabled: they hold only the agents' switches now. To hide forwards from somebody, take away their access to the machine. No plugin's code is hit.

- In Pi's app on the home screen of an Android phone, a plugin's own full page (an HTML route, `/x/<plugin>/…`) is at `/pwa/x/<plugin>/…`. Its routes still see `/x/<plugin>/…`, its links, forms and redirects work as they are, and nothing changes in a browser, on an iPhone or on a desktop. A page whose script reads its path from `location.pathname`, or whose route sets a cookie without `Path=/`, stops working there; so does code in Pi's own page that compares `location.pathname` itself (giving it to `navigate` works). In Chrome on Android a route sees `Sec-Fetch-Dest: empty` and no `Sec-Fetch-User` for a page another page opens. Whom it hits: plugins that read such a path or set such a cookie, whatever Pi Roam they were written for. In Pi's page ask the new `useRoute()` or `currentAddress()` (`/v1/web`); in a page of your own take the prefix off, which works on 1.12.0 too, and give a cookie `Path=/`:

  ```ts
  // Before
  const marked = location.pathname; // in Pi's page
  const room = location.pathname.slice("/x/acme.polls/".length); // in a page of your own
  headers["Set-Cookie"] = `poll=${id}; HttpOnly`; // or with Path=/x/acme.polls
  // After
  const marked = currentAddress(); // with the query
  const room = location.pathname.replace(/^\/pwa(?=\/)/, "").slice("/x/acme.polls/".length);
  headers["Set-Cookie"] = `poll=${id}; Path=/; HttpOnly`;
  ```

- Notifications from a plugin's own push worker (one registered under `/x/<plugin>/`) come from Chrome instead of Pi's app once Pi is installed on an Android phone, and not at all where Android doesn't allow Chrome to notify. A press that opens one of Pi's addresses with `clients.openWindow` shows a Chrome tab, no longer the app. Asked for in a tab of Chrome while the app is installed, the permission is denied without a question. Nothing changes on other systems. Whom it hits: plugins with a push worker of their own, whatever Pi Roam they were written for. Until such a plugin is updated, allow Chrome's notifications in Android's settings. In the app, register the worker under the app's prefix, look it up there, make its push subscription anew, and drop the old one, on your server too: a phone with both gets each notification twice:

  ```ts
  // Before
  await navigator.serviceWorker.register("/x/acme.polls/worker.js"); // in Pi's page
  await clients.openWindow(`/at/w/${session}`); // in the worker
  // After: with "/pwa" in Pi's app on Android
  const own = "/x/acme.polls/";
  const scope = location.pathname.startsWith("/pwa/") ? `/pwa${own}` : own; // for getRegistration(scope) too
  const registration = await navigator.serviceWorker.register(`${scope}worker.js`); // subscribe with this one
  if (scope !== own) {
    const old = await navigator.serviceWorker.getRegistration(own);
    // Without one of its own, this answers with Pi's worker: leave that alone.
    if (old !== undefined && new URL(old.scope).pathname === own) {
      await (await old.pushManager.getSubscription())?.unsubscribe();
      await old.unregister();
    }
  }
  const isOfApp = new URL(registration.scope).pathname.startsWith("/pwa/"); // in the worker
  await clients.openWindow(`${isOfApp ? "/pwa" : ""}/at/w/${session}`);
  ```

- `SignIns` (`/v1/server/sign-in`) is at version 2, with two more methods, `providerOf` and `named`. Code that calls it isn't hit. Code that serves it is, also when it was written for 1.12.0: another sign-in plugin, since Pi Roam's own plugins ask for version 2, and a test's stand-in:

  ```ts
  // Before
  host.serve(SignIns, () => ({ issue, verify, revoke, revokeOf /* , … */ }));
  // After
  host.serve(SignIns, () => ({
  	issue, verify, revoke, revokeOf, // , …
  	// The name of the provider the sign-in came from, `null` once it ended
  	providerOf: async (signIn) => rows.get(signIn)?.provider ?? null,
  	// These persons' names now: written to their sign-ins, then `runtime.nameLinks(names)`
  	named: async ({ persons }) => rename(persons),
  }));
  ```

  A test that makes these values by hand needs the new fields too: `ServerRuntime` has `nameLinks`, `ApplyResult` `manifests`, `PluginListRow` `lacking`.

#### Once you build your plugin with 1.13.0

- Contracts of built-in plugins no longer hand out functions that decide who may do or see something, or that reach into the plugin: the running plugin hands them out through a registry, so a fix reaches a plugin built long ago. The imports below are gone, each with what to write instead. Read the registry in a call with `ctx.registry(R)`, or in an object or an admission with `self.registry(R)`, and read `.value` at each use, never keep a function from it; only `derive` hands you the value itself, anew after each update ([Functions the running plugin hands out](docs/plugins.md#functions-the-running-plugin-hands-out)).

  **Who may use a machine** (`/v1/server/environments`): `machineAnswer`, `machineAvailable`, `machineAccess`, `machineDenial`, `checkMachine` and `machineTick` are `MachineRules`. The type `MachineAnswer` is gone without a successor: nobody gets the answer, only what follows from it (`MachineDecision`):

  ```ts
  // Before: in a call
  const answer = await machineAnswer(things, workspace, machine, caller, ctx);
  checkMachine(machine, caller, answer);
  if (!machineAvailable(caller, answer)) return;
  // After
  const rules = await ctx.registry(MachineRules);
  await rules.value.check({ workspace, machine, caller }, ctx);
  if ((await rules.value.decide({ workspace, machine, caller }, ctx)).kind !== "use") return;

  // Before: in an admission (`givesTo` is from /v1/server)
  self.derive([givesTo(self, workspace, caller)], ([given]) =>
  	machineAccess(caller, given[machine]) === "none" ? deny("not here") : allow({}));
  // After: `decision.denial` says why, as machineDenial did
  self.derive([givesTo(self, workspace, caller), self.registry(MachineRules)], ([given, rules]) => {
  	const decision = rules.decideIn({ given, machine, caller });
  	return decision.kind === "none" ? deny(decision.denial.text, decision.denial.message) : allow({});
  });

  // Before: in a kind's `making`
  const tick = machineTick(caller);
  const requires = tick === undefined ? [] : [{ kind: "answer", workspace, thing: machine, caller, tick }];
  // After
  const requires = (await ctx.registry(MachineRules)).value.requirements({ workspace, machine, caller });
  ```

  **Which files a caller reaches from a place** (`/v1/server/files`): `placeReachNow`, `reachablePath`, `foldersNow`, `inFolders` and `outsideFolders` are `PlaceRules`. `placeAccess`, for an admission, is `MachineRules.decideIn`, and its type `PlaceAccess` is `MachineDecision` (both `/v1/server/environments`):

  ```ts
  // Before
  const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
  if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
  const real = await reachablePath(host, reach, workspace, path, ctx);
  if (reach.kind === "read" && !inFolders(reach.folders, root)) throw outsideFolders(root);
  // After: one call asks, follows the links and refuses
  const rules = await ctx.registry(PlaceRules);
  const real = await rules.value.realPath({ workspace, machine, caller, path }, ctx);
  // only where you check folders yourself
  const reach = await rules.value.reach({ workspace, machine, caller }, ctx);
  if (reach.kind === "read" && !rules.value.inside({ folders: reach.folders, path: root }))
  	throw rules.value.outside(root);

  // Before: in an admission
  self.derive([placeAccess({ workspace, machine }, caller, self)], ([access]) =>
  	access.kind === "none" ? deny(access.denial.text, access.denial.message) : allow({ access: access.kind }));
  // After
  import { givesTo } from "@earendil-works/pi-roam/v1/server";
  import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
  self.derive([givesTo(self, workspace, caller), self.registry(MachineRules)], ([given, rules]) => {
  	const access = rules.decideIn({ given, machine, caller });
  	return access.kind === "none" ? deny(access.denial.text, access.denial.message) : allow({ access: access.kind });
  });
  ```

  **Plugins' states, and agents at the server's machine** (`/v1/server/control`): `agentsHoldWork`, `entryState` and the type `EntryInputs` are `PluginFacts`:

  ```ts
  // Before
  if (!(await agentsHoldWork(session, ctx))) throw forbidden("no Work on This device");
  const state = entryState(row, inputs);
  // After
  const facts = await ctx.registry(PluginFacts);
  if (!(await facts.value.agentsHoldWork(session, ctx))) throw forbidden("no Work on This device");
  const state = (await facts.value.states(ctx))(row);
  ```

  **Model providers' texts without secrets** (`/v1/server/providers`): `redactedAnswer` is `ProviderTexts`:

  ```ts
  // Before
  log(redactedAnswer(text, key));
  // After
  log((await ctx.registry(ProviderTexts)).value.redacted({ text, secret: key }));
  ```

  **A conversation stopped or emptied** (`/v1/worker/sessions`): `stopConversation` and `emptyQueue` are `Conversations`:

  ```ts
  // Before
  await stopConversation(open, conversation, ctx);
  await emptyQueue(open, conversation, ctx);
  // After
  const conversations = await ctx.registry(Conversations);
  await conversations.value.stop({ open, conversation }, ctx);
  await conversations.value.emptyQueue({ open, conversation }, ctx);
  ```

  **A link to a place of the person's settings** (`/v1/web/chrome`): `meRoute` is `MeAddress`:

  ```tsx
  // Before
  const href = useModalRouteHref();
  <a href={href(MeModalRoute, meRoute.format({ kind: "profile" }))}>{label}</a>;
  // After: `undefined` until the chrome is there
  const address = useRegistry(MeAddress);
  address && <a href={href(MeModalRoute, address.format({ kind: "profile" }))}>{label}</a>;
  ```

- `TimeAgo` (`/v1/web/sessions`), `LimitRow`, `ManageRow` (`/v1/web/harness`), `MachineSettingsExtras` (`/v1/web/environments`) and `PublicAddressPartsAt` (`/v1/web/things`) are drawn by the running Pi: the same names and props, and a fix of their looks reaches every plugin. Their code is no longer in your page script, so a component test of your own that names its `builtIns` shows nothing in their place until it loads the plugin that draws them:

  ```ts
  // Before
  const page = await componentPage({ builtIns: [] });
  // After: with TimeAgo
  const page = await componentPage({ builtIns: ["sessions", "transcript", "mentions", "preferences"] });
  // After: with LimitRow or ManageRow
  const page = await componentPage({ builtIns: ["things", "harness", "transcript", "preferences", "mentions"] });
  ```

- These names, which no published plugin we know of imports, are gone. `/v1/web/chrome`: `freeWithin`. `/v1/environments`: `plainFetch` (`fetch` itself; a machine's is `MachineHost.fetch`). `/v1/server/environments`: `machineHome` (`MachineHost.home`). `/v1/web/layout`: `neighbourOf`, `zoomPane`, `startPaneDrag`, the type `PaneDirection`. `/v1/web/mcp`: `useSessionFileServerNames`, and with it the import. `/v1/web/mentions`: `byRank`. `/v1/sign-in`: `signInOf`. `/v1/web/subagents`: `revealKey` and `SubagentReveal` (`SubagentAddress` says which message a tab shows). `/v1/web/things`: `SharePartsAt`, where Pi's own pages draw the `ShareParts` you contribute to as before. `/v1/web/transcript`: `useModelChoice`, the type `ModelSetter`.

- A tool set's part built around `managedTools` (one you didn't give with `switchedTools`) has to say when none is in effect, or it offers tools whose every call is refused:

  ```ts
  // Before
  thingHarness(self, ToolsKind, (things) => {
  	const read = withTicks(things.at(-1)?.ref, "read");
  	if (read === undefined) return {};
  	return managedPart(read.disabled.value);
  });
  // After: with none in effect the kind's own tools are left out
  thingHarness(self, ToolsKind, (things) => {
  	const read = withTicks(things.at(-1)?.ref, "read");
  	if (read === undefined) return managedPart(undefined);
  	return managedPart(read.disabled.value);
  });
  // or, where the part does nothing else
  thingHarness(self, ToolsKind, (things) => managedHeld(things));
  ```

- `manage` is a tool set's own switch ("Agents in here can change this"): `toolSwitches` refuses it in its types, and a tool whose name ends in `__manage` is left out of the set, with a line in the server's log. Name the tool and its switch otherwise. The same type refuses a list of names TypeScript knows only as `string[]`; write it with `as const`:

  ```ts
  // Before
  const SWITCHES: [string, ...string[]] = ["roll", "manage"];
  // After
  const SWITCHES = ["roll", "organize"] as const;
  export const DiceToolsKind = dicePlugin.thing("tools", toolSwitches(SWITCHES, "Dice tools"));
  ```

- `ControlPlugins` (`/v1/control`) is at version 2, and `InstallAnswer`, `PluginDetails`, `PreviewPlugin`, `SourcePreview` and `SOURCE_METHODS` with it. `update` may ask before it does more than update its source, and `PluginDetails` has `lacking` (a `PluginNeed` each: missing, off or too old, and where it comes from) instead of `needs`, and `writtenFor`. `PreviewPlugin`'s requirements can also be `added` or `updated`:

  ```ts
  // Before
  const { needs } = await plugins.details(key, ctx);
  const { sources } = await plugins.update({ source }, ctx);
  // After
  const needs = (await plugins.details(key, ctx)).lacking.map(({ plugin }) => plugin);
  const answer = await plugins.update({ source }, ctx);
  if (answer.kind === "updated") show(answer.changed.sources, answer.notes);
  // It would install, update or remove other plugins too: show `answer.why` and `answer.preview`, then
  else await plugins.install({ ticket: answer.preview.ticket, turnOn: [] }, ctx);
  ```

- `ForwardsOn` (`/v1/ports`) takes `{ workspace, machine }` without the port forwards thing, and opens, makes public and closes forwards too, for an owner with Use on the machine:

  ```tsx
  // Before
  const forwards = useHeld(ForwardsOn, { workspace, forwards: portsThing, machine }, ["status", "forwards"]);
  // After
  const forwards = useHeld(ForwardsOn, { workspace, machine }, ["status", "forwards"]);
  if (forwards.kind === "ready") await forwards.held.plain.open({ port: 3000 }, ctx);
  ```

- The message keys `errors`, `goToNewest` and `newest` of `/v1/html-widgets` and `toolsHeading` and `unsupported` of `/v1/ports` are gone with what they labelled. Only a plugin that translates Pi Roam is hit: its catalog no longer compiles until it leaves them out; readers see nothing of it:

  ```ts
  // Before
  messages: { newest: "Plus récente", goToNewest: "Aller à la plus récente" /* , … */ } satisfies Partial<MessagesOf<typeof messages>>,
  // After
  messages: { /* … */ } satisfies Partial<MessagesOf<typeof messages>>,
  ```

### Added

- Added contracts as the plugin knows them: a plugin gets the built-in plugins' contracts (`@earendil-works/pi-roam/v1/<plugin>`, `/v1/server/<plugin>`, …) of the Pi Roam it was written for, and the running Pi translates. They come from its own `node_modules`, else from the version its `package.json` names, which Pi fetches once for all plugins. Name the exact one you develop with in `devDependencies` (`"@earendil-works/pi-roam": "1.13.0"`, as `pi-roam plugin new` writes it), and raise the peer range with it: `^1.13.0`, as on an older Pi Roam your plugin would get that one's contract files. A plugin that names none, or one before 1.12.0, gets those of 1.12.0, one that names a newer one than runs those of the running Pi; the Plugins page says which. `/v1`, `/v1/server`, `/v1/worker`, `/v1/web`, `/v1/web/kit` and React are the running Pi's as before. See [When Pi Roam is updated under your plugin](docs/writing-plugins.md#7-data-changes-after-shipping-and-a-new-pi-roam)
- Added `ctx.registry(R)` for plugins: a method, a routine or a tool reads a registry it didn't declare with `self.registry`, and its object is live without the plugin that serves it. Read `.value` where you use it (`(await ctx.registry(R)).value.check(…)`): a function kept in a variable is the old one after an update
- Added `requiresFrom` to `plugin.json`: where the plugins of `requires` come from (`{ "acme.votes": { "source": "npm:@acme/votes", "atLeast": "1.2.0" } }`; an npm package or a git repository, a branch if you name one, never a version, range, tag or commit). Installing a plugin installs what it requires and updates what is too old, with one yes for all of it or nothing, and an update brings what its new version requires. A name in `requires` without a source works as before. Pi Roam 1.12.0 and older warn about the field and install the plugin alone. See [I want my plugin to bring the plugins it needs](docs/recipes.md#i-want-my-plugin-to-bring-the-plugins-it-needs)
- Added what a plugin lacks to its page, `pi-roam plugin list` and the agents' list: each required plugin that is missing, off or too old, with Install where its source is known. Removing a plugin others need asks first
- Added `--yes` to `pi-roam plugin update`, for an update that installs, updates or removes other plugins; without it the command shows them and asks once
- Added a warning to `pi-roam plugin check` for another author's plugin in `requires` without a source
- Added a warning to `pi-roam plugin check` where the peer range of `@earendil-works/pi-roam` admits an older version than the one in `devDependencies`: an older Pi Roam builds the plugin with its own contract files, which lack what came since
- Added `testServer({ writtenFor: true })` (`/v1/testing`): runs your plugin with the contracts of the Pi Roam it was written for, as on a person's Pi
- Added `prepublishOnly` to the `package.json` `pi-roam plugin new` writes: `npm publish` runs the check and the server tests first
- Added seven tool sets, each with a switch per tool, at Global with every tool on: Document tools, Widget tools, Board tools, Session tools, Project tools, Instructions tools and MCP server tools. A place can switch tools off, override the set or disable it; the tools keep their names. Server code gives a place one of its own with the set's kind (`DocumentToolsKind`, `WidgetToolsKind`, `BoardToolsKind`, `SessionToolsKind`, `ProjectToolsKind`, `InstructionsToolsKind`, `McpServerToolsKind`)
- Added the switch "Agents in here can change this" to session defaults, AGENTS.md files, skills, prompt templates, `mcp.json` and the public address. Off, agents in the place don't get the tools that change it
- Added a machine's port forwards to its Settings: open, make public or private, copy and close them there
- Added `pi.download(blob, name)` to widgets: saves a file to the person's device once they agree to its name and size
- Added deleting archived places to the agents' `pi__things__workspace__remove`, without restoring them first
- Added `RunLine`, `RunHead` and `MessageFoot` (`/v1/web/transcript`): components a plugin replaces or fills to draw a run's steps its own way, something above each run of the agent, and something under a message. See [I want the agent's steps shown in the chat, not only one line](docs/recipes.md#i-want-the-agents-steps-shown-in-the-chat-not-only-one-line)
- Added `WorkspaceChanges` (`/v1/server`): tells a plugin's handler when workspaces are archived, restored or removed, at least once and in order, also after a restart. See [I want to clean up when a workspace goes away](docs/recipes.md#i-want-to-clean-up-when-a-workspace-goes-away)
- Added `TabMenuActions` (`/v1/web/layout`): plugins add items to a tab's own menu, given what the tab shows. They show by a right click on the tab, under ⋯ beside the pane's "+" for the tab it shows, and on a phone on the tab's page in the sheet of tabs (the ⋯ of its row). See [I want my item in a tab's menu](docs/recipes.md#i-want-my-item-in-a-tabs-menu)
- Added `Pane.shows` (`/v1/web/layout`) for an app that places the pane grid: what each pane shows, so its tabs get plugins' items. Left out, tabs are as before. `SessionTab` and `PaneTabModel` have `shows` too
- Added Share… and Settings to a tab's own menu, before what plugins add: on a thing's tab that thing's, on Chat the session's. Share, for who may share it, opens over the session; Settings open in a tab beside the chat. Share's title now names a session or place too ("Share Deploy fix"), also from the sidebar
- Added a ⋯ to the title bar of a thing or place shown by itself (opened by a link, a search or the sidebar), with Share…, Settings and what plugins add to a tab's menu, also for a guest let in on the thing alone
- Added `back` to `RowSheet` (`/v1/web`): an arrow back in the icon's place, for a sheet with pages of its own
- Added `linksDevices: false` to `SignInProvider`: that provider's sign-ins can't sign in another device. Left out, they can, as before
- Added the pieces the built-in tool sets and settings use: `switchedTools` also takes a function making the tools from the session's objects; `switchesTools` takes `namespace` (the set's own tools listed beside those it switches) and `makes`; `MANAGED`, `ManageOff`, `manageValue`, `serveManage`, `managedHeld`, `ManageSetting` and `ManageDraft` give a settings kind the "Agents in here can change this" switch. See [I want to give agents tools](docs/recipes.md#i-want-to-give-agents-tools)
- Added `{ required: true }` to `useHeld`, `useHeldEach` and `useThing` (`/v1/web`), for what your plugin's `requires` names: once the other plugin is missing, off or at a version that doesn't serve yours, the hold answers `failed` with words for the person, such as "This needs Voice, which is turned off. Turn it on to use this." Without it the hold stays `loading`, as before. See [Another plugin that doesn't answer](docs/page.md#another-plugin-that-doesnt-answer)

  ```tsx
  const voice = useHeld(Voice, {}, ["last"], { required: true });
  if (voice.kind === "failed") return <ErrorLine text={voice.error} />;
  ```

- Added `useRegistryHold(Registry)` (`/v1/web`): another plugin's registry read as a hold (`loading`, `failed` with the same words, `ready` with its `value`), for a place that shows nothing without it. `useRegistry` answers `undefined` as before
- Added "Add to home screen" on phones and "Open Pi as an app" on computers, in Your settings and under You in Global's Settings: a button for the browser's own prompt, else where its menu has it; an iPhone gets the steps
- Added a page that puts Pi on an iPhone's or iPad's home screen as an icon that signs itself in the first time it is opened, as a sign-in of its own in your list. An icon that is signed out leads back to that page in Safari, in place of asking for a sign-in link
- Added `HOME_SCREEN_PATH` and `HOME_SCREEN_START` (`/v1`), that page's address and the name of an icon's start, and `AddToHomeScreen` (`/v1/web/sign-in`), what leads there on Pi's page
- Added `useDeviceWay` and `isPhoneWay` (`/v1/web/chrome`): whether and how Pi goes onto the device the page shows on; `ThisDeviceSection`, that section of the person's own settings (an address of `MeAddress`); and `AddToHomeScreenIcon` (`/v1/web`; `add_to_home_screen` in `plugin.json`)
- Added `Translations` on the server: a plugin that makes a page there can draw it in the reader's language, with the catalogs contributed from `server.ts`
- Added `PluginNeed`, `RequirementSource` and `WrittenFor` (`/v1`); `versionAtLeast`, `ServerRuntime.nameLinks(names)`, `ServerRuntime.plugins.writtenFor(key)` and `PluginRows.requiresFrom` (`/v1/server`)
- Added Grok 5 Beta to xAI's models, for teams with enterprise beta access
- Added npm to the command-line install: plugins from npm, and the dependencies of plugins from git, install on a computer without Node or npm, and an `npm` on `PATH` is no longer used. Run the installer again to get it
- Added npm to the Mac app, as to the command-line install: it installs plugins from npm, and the dependencies of plugins from git, without an npm on the Mac ([#13504](https://github.com/earendil-works/pi/issues/13504))
- Added `useRoute()` and `currentAddress()` to `/v1/web`: where Pi's page is, for a component and for code outside React. Use them instead of `location.pathname`, `location.href` and `document.URL`, which tell how the browser spells the address. `useRoute` stays in `/v1/web/kit` too. See [The address and links](docs/page.md#the-address-and-links)
- Added a warning to `pi-roam plugin check` for page code that reads `location.pathname`, `location.href` or `document.URL`
- Added room for a plugin's own installed app beside Pi's on an Android phone: a page with a manifest under `/x/<plugin>/` gets its own icon, name and window. Chrome refused it while Pi's app was installed. See [I want my plugin to be an app on a phone, beside Pi](docs/recipes.md#i-want-my-plugin-to-be-an-app-on-a-phone-beside-pi)
- Added this changelog to the docs the agents read, as `pi:changelog`, a section per version: ask an agent to update a plugin to a newer Pi Roam and it finds there what broke and what to change
- A mention type can give `useSentChip` (`MentionTypePage`, `/v1/web/mentions`): an icon, a label and a tooltip, from which the transcript draws its chip in an answer itself, with half the elements. Without it, and everywhere else, its `chip` is drawn as before
- An answer's code is coloured while it is written, line by line. Until now it stayed plain until the whole block was there

### Changed

- The command menu offers Share… and Copy invite link… only where you may share what is shown, and not for what is shared only through its place (a login, a machine, a tool set). Everybody had it before
- The sidebar's menus have the order of a tab's: what changes a thing or place first, then Share…, Settings and plugins' items. Settings moved above plugins' items at the usual orders 70-89 of `CodingRailActions`, Disable here above Share…, and a thing has Share… too, where its kind is shared on its own and you may share it. "Open settings" on a thing reads "Settings"
- A plugin's build leaves out the built-in plugins' contract files it doesn't use a name of: the median published plugin's page script is half the size
- Five kinds have a newer version, which you get once you build with 1.13.0, with nothing to change: in `AgentsFilesKind`, `SkillsKind`, `TemplatesKind` (`/v1/prompt`), `PublicAddressKind` (`/v1/public-address`) and `SessionDefaultsKind` (`/v1/sessions`) only `disabled` and `switchTool` are new
- A widget fills its pane; the bar with its version and errors is gone. Every version is still stored, and an address naming one shows it
- Tool sets are named as such: Documentation tools (was Docs), Subagent tools (Subagents), Agent to agent tools (Agent to agent), Places and things tools (Places and things), Port forward tools (Port forwards). A Pi that exists keeps the names its things have
- The switch "Agents pick their own tools" reads "Agents in here can change this"
- The top of a conversation says "Loading earlier messages…" while earlier messages wait to appear
- An install also says what came along and what the person should know of it: the agents' `pi__control__plugins__install` answers `with` and `notes`
- Global's Settings list Sign in another device and Sign-ins under You, beside Profile and Preferences
- A thing's ⋯ in a place's Settings has Share… (for who may share the thing), Settings and the items plugins add to things in the sidebar (`CodingRailActions`, a kind's own in `CodingRailRows`), which so show there too. Disable here stands beside Rename and Move…, no longer in red at the end: that is Delete's place alone
- Chrome on Android shows no bar of its own that offers to install Pi: the button in the settings opens the same prompt
- A link from Sign in another device, opened on an iPhone, leads to the page that puts Pi on its home screen once it signed the phone in; Continue to Pi is there too. Elsewhere it opens Pi as before
- A side entry with `tabs: "each"` opens another tab each time it is picked from "+"
- Where a kind has both a part and tools of its own, the part's `description` is its namespace's line in the prompt, not the one given to `thingTools`
- While another host holds a Pi's Radius server (a copied installation, for example), its link waits up to 5 minutes between tries, and as long as Radius asks, at most an hour
- A copy of a machine added through Radius (a cloned image, for example) waits the same way while the original is connected, and its `pi-env` agent's status and log say to add the copy as a new machine. A machine gets this with its agent's next update
- A hold of a contract somebody changed without giving it a new version says so, instead of "v1 does not match the served v1"
- `click` of the browser in tests waits until its target stands still, and `user.clear` until a click would reach the field
- Changed where Pi's app on an Android home screen lives: under `/pwa/`, no longer at the whole address. A phone that has it updates it by itself, without a question, usually within a day or two while it charges on Wi-Fi. Until Pi was opened once after that, Chrome's menu can go on saying a plugin's app is already installed. Links from other apps open Pi's app in Chrome 158 and newer, a tab in older versions. If a proxy in front of your Pi blocks or protects paths, give it the same rules under `/pwa/`; Pi's sign-in and invites (`/_pi-roam/…`) have one address as before
- The page serves the colour tokens (`--semantic-color-…`) in hex in place of `oklch()`. As CSS colours they work as before, in `color-mix()` and `oklch(from …)` too. A gradient or transition between two of them can look different in its middle: name the space where it matters (`linear-gradient(in oklab, …)`). Code that reads the text of a token finds `#rrggbb` or `#rrggbbaa`

### Fixed

- Fixed a plugin's own tests refusing it (`outside the plugin's root`) where Pi Roam is installed in the plugin's folder, as `npm install` does, and the plugin imports a built-in plugin's contract: `testServer` and `componentPage` build it
- Fixed one cause of a conversation jumping when you catch it gliding with a finger on an iPhone and drag on, or scroll up with a trackpad while an answer is written in Safari or the Mac app: after a bounce at the top it loaded earlier messages in the middle of the scroll ([#13531](https://github.com/earendil-works/pi/issues/13531))
- Fixed the buttons appearing under a finished answer moving what you read further up in Safari and the Mac app
- Fixed going back to a conversation in Safari and the Mac app standing at its end, not where you were reading: your place went into the conversation you were leaving. In every browser, going back could also land a little below your place where the message at the top wasn't among the newest drawn
- Fixed losing your place as earlier messages load at a compaction, or at an activity line when two answers used the same tool call id
- Fixed part of the pause in long conversations in Safari and the Mac app as an answer starts and ends
- Fixed a conversation in Safari and the Mac app stopping short of its end while an answer is written: as a block of the answer was drawn anew, as file names in older answers turned into links just after you opened it, right after you scrolled to its end with a trackpad, and after a hard flick to the end of an answer growing fast ([#13888](https://github.com/earendil-works/pi/issues/13888))
- Fixed a conversation no longer following its end once the mouse wheel turned the steps of an activity line ([#13888](https://github.com/earendil-works/pi/issues/13888))
- Fixed scrolling up through many very short messages in Safari and the Mac app drawing them in so many steps that an error could replace the conversation ([#13531](https://github.com/earendil-works/pi/issues/13531))
- Fixed Pi opened from an iPhone's home screen asking for a sign-in link that could only open in Safari: add it again by the new page, and delete the old icon
- Fixed a session's system prompt, with its instructions and the files it holds, being sent to the browser of everyone who may read the session. Session Info still shows it to those with Configure
- Fixed a renamed person still being called by their old name by agents, review comments and page errors until they signed in again
- Fixed bash commands that wait for a person's approval running without an answer once the rules that asked were disabled, deleted or no longer inherited, in the approvals recipe (`rc-approvals`). If your plugin started as a copy of it, take over its `worker.ts` and the `placeAtLeast` of its `contract.ts`
- Fixed a plugin's tool named as its set's own `make`, `config` or `switch` costing the agents every tool of the set: that tool alone is left out, and the server's log says what to name it
- Fixed a cancelled `write` or `edit` leaving the file empty or cut short ([#13228](https://github.com/earendil-works/pi/issues/13228))
- Fixed commands on macOS and Windows machines reached through Radius running at background priority; a machine gets this with its `pi-env` agent's next update
- Fixed some requests sent from a Windows machine keeping their connection open after they were cancelled or timed out; 64 of those held up every further request from that machine
- Fixed `pi-roam` on Windows not finding a server of a build from before 2026-12-21: `status` said it wasn't running, `restart` started a second one beside it, and `migrate` failed. It now finds and stops it
- Fixed `pi-roam start`, `restart` and `status` only pointing to the log when the data is from before Pi Roam's first release: they say to run `pi-roam migrate`
- Fixed agents being told that a widget can't open files of the person's computer: a file input or a drop zone does
- Fixed plugins failing to install on Windows with `EPERM: operation not permitted, symlink` for a person without Developer Mode or administrator rights: Pi links a plugin's files with a junction there, which needs neither ([#13872](https://github.com/earendil-works/pi/issues/13872))
- Fixed a plugin from git only saying that git isn't installed: it says to install git first and how, on the system Pi runs on, with a link to git's page for macOS, Windows or Linux, which opens in a new tab from the Plugins page; also where npm needs git for a dependency. The next try finds it without a restart of the Pi (Windows still needs one). On a Mac without Apple's developer tools, neither an install nor an update check opens Apple's window offering them any more
- Fixed sessions working on a remote machine (Radius, SSH, a sandbox): the machine's AGENTS.md files are there from the first request, files mentioned there can be read, and the servers in that machine's `~/.config/pi/mcp.json` start for the first time (the project's `.pi/mcp.json` too, where its switch is on). Look at that file before you update: its programs run there as soon as a session works on the machine. A server in it with the same name and public address as one from another machine's `mcp.json` you signed in to uses that sign-in too, its requests, with the tokens in them, leaving from the machine; one with the alias and address of an MCP server added in Settings doesn't run, that server is used. To keep the file from running, turn off "The machine's file" under "mcp.json" in a place's Settings (at Global for every place without its own). In a plugin, `OpenHarness.env` takes any context, also one of your own
- Fixed the browser restyling the whole page for every element added to it, such as each word of a streaming answer, where a plugin's CSS has a `:has()` rule that checks elements high up in the page: two rules of the transcript and the Inbox caused it ([#13948](https://github.com/earendil-works/pi/issues/13948) by [@HazAT](https://github.com/HazAT))
- Fixed part of the delay of each key typed into a session's composer in Safari and in Pi's Mac app, the longer the conversation the more: two rules of the session's frame and the composer made the browser check the whole conversation again for every key ([#13943](https://github.com/earendil-works/pi/issues/13943))
- Fixed part of the stutter in Safari and the Mac app while you read back through a long conversation as an answer is written: every code block, table and formula kept animating its edges, even far off screen or with nothing to scroll
- Fixed a copy of text that starts outside a conversation giving the words of a file mention in it in place of its full path, as a copy inside the conversation does
- Fixed a conversation going to its end while it stood behind another tab of its pane: it keeps your place
- Fixed code in a conversation showing without its colours for a moment as a page opens
