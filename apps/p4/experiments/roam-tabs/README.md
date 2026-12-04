# roam-tabs

An experiment after the p4 mockup (sessions as tabs, `@` pills, `configure_session`), ported from p3's
`transcript-experiment` branch. It is not a built-in plugin: a Pi loads it from its own plugins folder, and it imports
p4 only through `/v1*`. The `@` pills need the transcript plugin's `MentionSources` registry and reference tags
(`plugins/transcript/references.ts`), which are built in on this branch.

- `tabs-app.tsx`: the global app **Tabs** (`roam-tabs.app`): the rail (`rail.tsx`; its arrangement per person and
  device in `tab-state.ts`; the tree below Pi from `tree.tsx`), and the main area by the address: a session
  (`session-pane.tsx`, with its setup panel `setup-panel.tsx`), a workspace's tab (`workspace-pane.tsx`), the
  new-session screen (`new-chat.tsx`: Pi's at the app's start, a workspace's with the piece `~new`), Reopen
  (`reopen.tsx`, ⌘K). A message whose first workspace pill points elsewhere starts its session there.
- `mentions.tsx`: what `@` suggests from this plugin in every composer: workspaces (with the folder their sessions
  start in), sessions, models, machines; each pick is sent as a tag the agent reads.
- `worker.ts`: given through the setup kind's one thing in Pi (`contract.ts`, `SetupKind`): `configure_session`
  (`configure-tool.ts`: title, chat or work, model, report target, cwd) and the setup hint (`setup-hint.ts`) while the
  session is unconfigured. `setup.ts` serves `TabsSetup` on the server: chat or work and the report target (its own
  store, `store.ts`), the title written as server code; the model and folder go through the agent thing, as the agent.

Not ported from p3: the agent's tree and session tools (`workspaces_list`, `workspace_create`, `workspace_move`,
`session_start`, `session_send`, `session_end`) and `configure_session`'s `workspace` (moving the session). p3 ran
them as server code for sessions an owner started; p4's `/v1` doesn't say who made a session, and an agent has no Link
where it would move things, so they need a rule of their own first.

## Trying it on a throwaway Pi

```sh
cd apps/p4
mkdir -p /tmp/p4t/plugins
ln -s "$PWD/experiments/roam-tabs" /tmp/p4t/plugins/roam-tabs
node --conditions=source --disable-warning=ExperimentalWarning src/bin.ts server --dir /tmp/p4t
```

Open the owner link it prints, sign in a model provider, then `/?app=roam-tabs.app` (or pick Tabs in the app
switcher). After a change, `src/bin.ts apply --dir /tmp/p4t` reloads the plugin.

## Tests

```sh
node --conditions=source --disable-warning=ExperimentalWarning --test --test-timeout=120000 "experiments/roam-tabs/test/*.test.ts"
```

`test/tabs-app.test.ts` runs in a browser with `P4_BROWSER_TESTS=1 CHROMIUM_BIN=<chromium>`; `P4_SHOTS=<dir>` keeps a
screenshot of each step.
