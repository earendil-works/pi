# Things, workspaces and access: decisions

The decisions behind the target API ([`target-api.md`](target-api.md)), items 1 to 247, newest last, with who decided
and why. Later items win over earlier ones; `target-api.md` states the result and wins where an old item differs. Items
marked RECOMMENDED or "main session, reversible" were decided without Mario and stand unless he overturns them. Items
228 and 229 (roles, making) list the items they supersede in their own text; of those, only the newest two (225, 227)
carry a mark at their head. References to review notes and scratch files of the time are kept as names only; those files
are not in the repo.

The items are records of their time and keep its names: the app was p3 until p4 was built from its base ([ERNDL-1295 p4
skeleton: apps/roam from p3's base](https://linear.app/earendil/issue/ERNDL-1295), 2026-11-30), so they say `p3`,
`@earendil-works/p3/v1`, `P3Principal`, `p3.*` tokens and `apps/p3/...` paths where p4's names
([`names.md`](names.md), [`target-api.md`](target-api.md)) now apply. Read an item by its number, never the file whole.

# Decisions and directions of 2026-11-24 (with Mario, Armin in the morning)

Collected from the conversation, to be folded into the spec. DECIDED = Mario agreed; LEAN = our recommendation,
not yet agreed; OPEN = undecided. Supersedes the overnight story ((scratch notes, not kept)) where they differ.

## Chord

1. DECIDED: variants go; **grantable members** (state, events, methods) and **flags** come; admission hands the
   factory `granted`; grantable state and events are builders, called only if granted ((scratch notes, not kept)).
2. DECIDED (BUILT, confirmed in code): the handler's `Ctx` carries the caller (`ctx.principal`); `ctx.get` acts as the
   caller, `self.get` as the host. The principal is set per link at sign-in; only a parent link may name another on a
   hold. Of a context only abort and the trace cross links.
3. DECIDED (BUILT, P3): persisted data only in local objects with empty params; a remote object cannot persist.
4. DECIDED: index live reads by their equality conditions so a commit tests only candidate reads (a pure speedup;
   the existing skip test still decides). Design by Fable, review by Astra and Opus, build by an Opus builder,
   differential test (both paths re-run the same reads) and a bench re-run.
5. OPEN: `deny(reason, message?)` for messages people see; holders left silently stale after a commit that blocked
   longer than the link heartbeat (needs a fix and a test).

## Things

6. DECIDED: things are a plugin on Chord, for one access system (no kind writes `admit`), one storage and management
   of things, one way to contribute to the page (view, generic Setup pane) and the worker (harness part).
7. DECIDED: a kind is two Chord objects set up by `serveThing`: a **local store** (empty params) with the thing's
   **settings as a keyed document** per thing id (schema, version, `migrate`, `initial`: typed and migrated by Chord),
   and the **remote object** per thing and caller, which exposes `settings` (state) and `setSettings` (grantable, in
   the Manage bundle) plus the kind's members. Admission does not carry settings.
8. DECIDED: **no workspace settings**: a subtree that needs other behaviour links another thing and hides the one from
   above (instructions in German for Family; a session defaults thing per subtree).
9. DECIDED: **no templates** as a base concept: a new workspace starts with what its parent has; first rows come from
   the kind's `initial` plus a creator row; special setups are app code.
10. DECIDED: **makers** per kind: `anyone` (people and agents), `people` (never the agent), `plugin` (its own plugin
    only, the default). LEAN: for kinds with secrets, **the agent makes, a person completes**: `makers: "anyone"` with
    a completion step only a person can do (the token goes from the person's page into the secret, never through a
    transcript).
11. DECIDED vocabulary: **switches** (an item from above shown or hidden in a workspace, plus the two header
    defaults) and **ticks** (what a row gives on a thing).
12. LEAN: settings of a thing are global to it; who may do what is ticks and limits only.

## Workspaces and sessions

13. DECIDED: a **session is a session workspace**: its own workspace kind, a **leaf** (holds things and people, never
    workspaces). It has the workspace columns (Add things, Invite people, Set up) and the session columns (Read,
    Send, Stop, Manage). Its worker runs the main conversation and its subagents; the conversation objects on the
    worker are admitted by the session workspace's answer (`followThing`). Nested sessions: no, that is what subagents
    are for.
14. DECIDED: most per-session features are **things from above** the session can hide or replace (AGENTS.md from the
    location, instructions, MCP servers, the coding tools, voice, session defaults); what the session makes lives in
    its leaf; the conversation, branches, model choice, drafts are the session's own.
15. SUPERSEDED by the agent to agent brief as built ([ERNDL-726
    Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726): the `pi.agent-to-agent` plugin, target-api §9 "Agent
    to agent"). DECIDED: **agent to agent across sessions** is a **conversations node**, a thing: every session that
    sees it gets a `conversations` tool (list, send, read another session's latest answer; flags per row). Reach is
    where the node is linked; seeing the same node is the consent; hiding it cuts a session off both ways. OPEN:
    `create` (needs a configured target workspace) and stop/archive (left out). Inside a session: subagents, untouched.
16. DECIDED (as a worked example): **Discord** is a thing (`discord.bot`) linked into a plain workspace; its server code
    makes one session workspace per channel under it, sends messages in as the server with the Discord author as
    context, posts answers back; threads are subagents starting from the channel conversation. Who may wake it is a
    setting (Discord users are no persons). A "Create session for channel" button and an automatic switch.
17. LEAN: new sessions shared or private by default is a setting of the session defaults thing; "New private session"
    = make it + hide people from above.
18. OPEN: the owner flag against privacy; export of a thing linked in several workspaces. (Moving a workspace: decided,
    202.)

## Access and performance

19. DECIDED (direction): model access facts **Zanzibar-style**: one facts table (links, rows, switches, people) indexed
    by workspace and item; flattened recursion stored on write (each workspace's path to the root; presence for lists);
    one check per caller of a few live queries plus an in-memory derive; answers shared per (workspace, thing, set of
    parties). Bench round 2 (variant D) is measuring it, with heap attribution.
20. LEAN: a worker holds one "what my workspace gives me" object and a thing's own object only when it is called.
21. LEAN: identity: a person's groups come with their own sign-in (DECIDED 2026-11-23); tickets per person or per
    sign-in (OPEN); pluggable access feeds data (parties, rows, caps), never code.

## The access UX (OPEN, next)

22. The sheets overwhelm. Ideas: most people never open one; presets per thing ("people here can draw"); "What can
    Anna do here?" (outcomes, not rules); one "What the agent may use here" list; the grid for rare cases.

## Not yet written anywhere else

- Messages: errors carry a message in `details`; a server renders only for what leaves the system, in the
  recipient's language (`LocaleChoice` for the caller; another person's language: OPEN).
- The prompt's language: a thing setting of the instructions thing; mixed sessions answer in the writer's language.
  (Amended by 225: instructions have no language.)

## Late additions (2026-11-24 evening)

23. DECIDED: whoever brings a thing into a workspace accepts that everyone there may use it as its kind's first rows
    allow; only whoever has Set up edits ticks; "only for me" = link it into a workspace only you are in.
24. DECIDED: Files and Terminals are their own things (one each in Pi); a machine keeps Work here (agents) and Manage.
    Location is per conversation ({ machine, folder }), moved with the agents' `pi__sessions__session__configure` (its `location`; was `pi__sessions__agent__move`) (checked: machine visible here,
    Work here) or by a person with Manage. Panes open from a workspace action bar (a registry kinds contribute to) at
    the conversation's location. One terminal, many viewers, each with their own handle.
25. PROPOSED: a stream (terminal bytes, a download) holds its own reference as the person and closes when it is denied
    or loses the member ("an address is checked like a view").
26. DECIDED: "Rendered by" is only the default; "Open with…" any app that draws that workspace kind; the same ticks in
    every app.
27. PROPOSED: `defineWorkspace` (plain, session); a workspace's settings are the workspace thing's settings.
28. DECIDED (Mario): **a share is a thing** (`sharing.share`, makers: people, in one workspace, usually a session's),
    made by someone who may invite people there. It holds one invite link and the guests who came through it; its
    settings say what guests may do with the session (Read, or Read and Send) and which other things here they may use
    (none by default). Opening the link makes a person "via link" in the share's own guest group, which is never part
    of everyone here. The share writes its group's rows itself (source: the share), shown read-only as "Guests of
    <share>" and changed in its settings. Guests with Send make the agent act: the share's Setup shows "What the agent
    may use here". A new link invalidates the old; link off keeps current guests; deleting the share removes its
    group, rows and the persons it made. A read and a write link = two shares. (Replaces the earlier "guests as a
    built-in party" and "a group Guests that is part of everyone here".)
29. DECIDED (build order): switches first (simple); ticks start as the kinds' first rows only; editing ticks comes with
    the access UX design.

## From #area-services (2026-11-24 22:31 to 2026-11-25 00:53, Discord; Mario, Armin, Christian, Petr)

30. LEAN (Mario): **in 95% of cases nobody opens the Who may sheet.** People switch off what comes from above in
    their workspace and are done; a workspace shared with members of the Pi is a one-time setup where everyone
    brings what they want to bring. The tick grid is for fine-grained control, above all sharing with outsiders (a
    share's settings). Build it, then cut complexity as we use it: the 99% easy and footgun-proof, the 1% possible
    with full controls, which an agent can help with. Fits decision 29 (switches first; ticks start as first rows).
31. PROPOSED (Mario): **the setup agent** (first called the familiar), a chief-of-staff agent. The owner's setup agent is one long-running session in
    Pi with every right to make workspaces and things and change access: you say what you want, it does it. A
    workspace can have its own setup agent (Family's, for every member of Family), whose rights cover that workspace and
    everything below. In the model it needs no new mechanism: it is a session workspace whose named agent row
    (`agent:<session>`, "Things", parties) has Add things, Invite people and Set up on the workspace it serves.
    Consequence to state plainly: the setup agent acts with its own rows for whoever may Send to it, so **who may Send
    to Family's setup agent may, through it, set up Family**. Kinds with `makers: "people"` stay out of its reach; with
    "the agent makes, a person completes" it can prepare them (decision 10).
32. OPEN (Mario): since access is pluggable, access could be postponed while things are built: every admission
    allows everything to everyone (a faux `admitThing`), switches and ticks come after.
33. Ideas for the access UX (Christian): previews of what someone sees ("the real deal"); a compact, legible view of
    who has access, edited in an expanded state or popover (two steps per column); model it for different numbers of
    sessions, people and things; point-and-prompt (point at an element, tell an agent what to change, see the result
    at once, no transcript). Armin: sold on the concept and the bundling; wants a good UX around it. Christian keeps
    one coordinator session per project that makes and delegates to other sessions (close to the setup agent).
34. Confirmed (Mario to Petr): adding the same-ish thing twice works (two things of one kind in one workspace).
35. LEAN (bench round 2, `RESULTS-2.md`): build **D1**: one table of access facts, a stored path per workspace,
    presence for lists, one check per (caller, thing) of 2 live queries and 3 derives. At S2: 56 KiB per hold (C 54,
    A 272), flat in depth, root change 36 ms (C 4.1 s), sidebar from presence 9.7 ms. Shared answers (D2, D2b) pay
    only when many callers with the same parties hold the same things. Costs that remain are Chord's: a live query
    is about 10 KiB, and each reference to a store builds every named query's reader and label up front (about 9 KiB
    for 23 queries; building them on first use would save about 8 KiB per reference, `notes/chord-query-strings.md`
    in the bench); a commit inserting more than 8 facts re-runs every check (a new session: 368 ms at S2); every
    inserted fact is probed by every open check. OPEN until Mario decides.

## After the UX meeting (2026-11-25, Mario by voice)

36. PROPOSED: **levels: None, Read, Write, Manage.** Every kind declares what Read, Write and Manage mean in its own
    bundles (`levels: { read: [...], write: [...], manage: [...] }` in `defineThing`; Write includes Read, Manage
    includes Write). The everyday UI speaks only the four words, for a person, a group, everyone here, the agents
    and guests; bundles stay underneath for the rare finer case. Levels are data the things plugin reads; the share
    and the Setup pane need no knowledge of kinds (`levels.md`).
37. DECIDED (Mario): a kind declares **`defaultSettings`** and **`defaultTicks`** (was `settings.initial` and the
    kind's `initial` rows). `defaultTicks` may be written in levels (`{ everyone: "write", agents: "write" }`).
38. PROPOSED: **a share's guest access is one level setting:** guests get None, Read or Write on the session, on
    everything here, and on anything added later. The share writes its guest group's rows from the level, with
    itself as the source; deleting the share removes them. The per-kind map of decision 28 is dropped. Guests stay
    an outside group: everyone here never applies to them, so a canvas added after the share leaks nothing.
39. LEAN (pending numbers): **denormalize access, with background rewrites in small commits** and Zanzibar-style
    freshness (an answer may lag a change briefly, by a known bound). Measured in bench round 3: E1 (tables), E2
    (keyed documents per workspace).
40. LEAN: **lists and search are driven from presence** (party, workspace) plus the stored path as text, with prefix
    queries. Access is joined at query time, never kept in an index.
41. LEAN: **the plugin split:** the things plugin owns the tree, groups, facts and the derived tables, and exposes
    them as column sets; sessions, search and other plugins join them read-only.

## From the access-model session (2026-11-25, night; Mario by voice with session a032b78b)

Recorded as relayed by that session; to be folded into the docs. All PROPOSED unless marked.

42. Names: no "facts", "rows" or "mine". Source tables: links, members, switches, defaults, **grants** (were rows),
    **parties** (was mine). The single facts table existed only for D1's one query.
43. Workspace ticks match the three questions: **Manage things** (create, link, unlink, switches on things from
    above; was Add things), **Manage people** (invite, groups, switches on people from above; was Invite people),
    **Manage access** (edit ticks). "Set up" goes.
44. Groups are global objects like persons and things, linked into workspaces; made in a workspace = made and linked
    there; who may change members is a manage tick on the group itself (its maker gets it). Replaces "a group is made
    in a workspace and managed by whoever may Invite people there".
45. Gap: linking an existing thing into another workspace needs only Add things on the target today, so someone who
    merely sees a thing could link it into their own workspace and get the kind's default grants (escalation; defeats
    a switch or take-away from above). Proposed: linking also needs Manage on the thing.
46. The Manage people picker offers parties present where the caller is present (never the whole directory); others
    come by an invite link to the place (existing person: linked in; new: created there); member or guest is one
    choice on the invite.
47. Levels (None/Read/Write/Manage): not yet (Mario).
48. Take-aways below the link stay (Mario; "only switches below" rejected).
49. Flattening: one logical "what is present where" for persons, groups and things; physically only the people side
    is worth persisting (S2: 5,646 rows against 74,178 for things).
50. The owner stays a flag on the person row, read live (several persons may have it, it can be handed over),
    checked first in the one admission and in the "visible to this caller" list building block; not in the
    principal (LEAN).
51. Access variant F, an in-memory access index (source tables on disk, per-workspace results computed lazily in the
    things plugin's store object, reactive through Chord's writables), is being measured beside D1, E1, E2; a
    Chord-free prototype runs in /home/badlogic/p3-access-proto (the access session).

## Findings of the access prototype (2026-11-26 night; /home/badlogic/p3-access-proto, the access session)

52. OPEN: a take-away for a person does nothing when the person has the tick through `everyone` or a group: ticks
    add up over parties, a take-away removes from one party's row.
53. OPEN: a share made in a session cannot give its guests anything on a thing from above without writing a grant
    where that thing is linked (nothing below a link adds). Either shares cover only things linked in their own
    workspace (lean in levels.md), or the model needs "a grant below for a new party, capped by everyone's from above".
54. LEAN: the owner: availability (links and thing switches) applies to the owner too; the owner skips presence and
    ticks; the owner's check is then the same lookup as anyone's.
55. LEAN: `unlink` deletes that link's grants, or stale take-aways apply to the same thing coming from above.
56. Lists without a persisted presence table work for "children of one workspace" (3 reads per page), not for
    "everything under Org, newest first".
57. Prototype numbers (one synchronous object, no Chord; S2): 0.6 KiB per watch, cold start of 4,115 watches 9 to
    18 ms (695 SQL reads), a root change 2.2 ms to the last of 100 affected watchers, a new session 0.12 ms.

## Backup as a thing (Mario, 2026-11-26 night)

58. DIRECTION (Mario): backup is a thing (`system.backup`, Small things card 22). Drop a backup thing into a workspace
    and every session workspace below gets its configuration; each session's store turns its outbox on or off as the
    thing reaches it or not (linked, switched off below, removed). Mechanism (PROPOSED): a runtime switch on an open
    store, `store.setOutbox(on, ctx)`, through the commit queue (turning on starts from the current `lastSeq`, off drops
    the pending outbox), persisted in the store's metadata; the backup kind's worker part calls it when the thing's
    presence in the session changes. Replaces p3's backup marker file (7cf1443c1, Cristina's; change with her). OPEN:
    two backup things reaching one session (both targets, or the closest wins); the server's own store (backed up by the
    thing in Pi). BUILT (ERNDL-1269, 2026-12-03) narrower: the Pi is backed up whole or not at all (no per-session
    choice), so the backup is the one thing of its kind in Pi (`backup.backup`, `one`, its Manage tick the owner's
    unless given), its state and methods the owner's overview and choices and its Settings part embeddable anywhere; it
    reaches no session workspace. `store.setOutbox` is built as proposed; a session's worker turns its outbox on once
    the Pi is backed up, never off (off would drop the commits it recorded). A backup folder is one Pi's alone (Mario):
    it is on a machine's own disk, and a Pi restored on a new machine backs up to its own, so the folder target writes
    as the only writer.

## Workspace views (Mario, 2026-11-26 night)

59. DIRECTION (Mario): what was called an "app" is a **workspace view**: a workspace is a thing, so it has views like
    any thing; plugins contribute views for a workspace kind (the coding transcript view, a robot face, a family view
    for session workspaces); "Rendered by" names the default view, "Open with…" picks another; the same ticks apply in
    every view. PROPOSED around it: the sidebar is the **navigator**, a slot of the chrome (a plugin may provide its
    own); clicking a workspace keeps the navigator and shows its view in the main area; a view may declare it takes
    the whole page (the navigator hides, one corner button stays); configuration is the generic Settings pane (the
    workspace's settings, switches, people, who may), opened from the frame's gear or the navigator entry's menu,
    never drawn by a view. OPEN: whether a plain workspace (a project) has a view of its own or only expands in the
    navigator; whether a view may replace the navigator or only hide it.

## Views of every kind (Mario, 2026-11-26)

60. DIRECTION (Mario): **several views per kind**, as for workspaces (59): plugins contribute views for a kind; the
    kind's default plus "Open with…"; every view holds the thing as the person, so the same ticks apply in each.
    A thing whose kind has **no view** opens the generic **Settings pane** (its ticks, i.e. who may do what, plus the
    kind's `Settings` form if it has one). `Create` and `Settings` stay one per kind. OPEN: default view per kind or
    per thing (ties to 26/27, issue 20); whether a plugin may add views for kinds it does not own (LEAN: yes, through
    the kind's exported reference type).

## The add-thing picker (Mario, 2026-11-26)

61. PROPOSED (amended by 184: by interface first, then by plugin) (Mario asked, we agreed it is cheap): the add-thing picker groups by the **plugin** a kind comes from
    (on the page each registry entry carries its contributing plugin, `TableItem.plugin`, so the per-kind entries
    group by it; `makers: "plugin"` is a capability handed to the kind's plugin by `serveThing`, not a stored plugin
    name): per plugin the kinds the caller may make here (makers, Manage things and its kind limit) and its existing
    things the caller may link (Manage on the thing); search across all. Needs a display title and icon per plugin:
    `package.json` has only the package name, so a plugin declares them once (PROPOSED). OPEN: a plugin with one kind gets a heading or a plain row.

## Morning decisions (Mario, 2026-11-26)

62. DECIDED (M1): data model **F**: what people set on disk (things plugin's store), the access index in memory in
    the same store object, built on demand; people's presence persisted for lists (49). First build step: the
    prototype's `Access` inside the things plugin's store object; round 5 on main checks the numbers.

63. PROPOSED (Mario asked, 2026-11-26; decide with M3): **global things**: a thing linked in no workspace, its
    grants written at itself (as M2 point 5 does for a workspace's own grants, and as Pi, linked nowhere, needs
    anyway); admission for it reads only those grants, no availability and no presence (being named is enough).
    Candidates: a person's **preferences** (`people.preferences`, one per person, made with the person by its
    plugin, the person every tick; theme, language, pins, read marks, pane layout as its settings; `/me` shows it
    in the person's own person view); **groups** if M3 makes them a thing kind (their Manage tick is then an
    ordinary grant at the group, no `group_managers` table). Cost: one more rule in the index (a thing that is its
    own place); built today theme and language are Chord's per-principal choices (`ThemeChoice`, `LocaleChoice`)
    and would move into the thing's settings.
    LEAN (Mario, same evening): a person's preferences are no thing: they are only theirs, apply everywhere and
    flow down no tree (a "me" thing that is not the root of the person's workspaces would inherit nothing, which is
    ugly); they stay the person's own data (as built). Global things remain a candidate for groups (M3) and Pi.
    Mario's general lean: what unifies is good.

## A view's own navigator (Mario, 2026-11-26)

64. DECIDED (Mario): a view **may** draw its own navigator. A view that takes the whole page (`area: "page"`,
    PROPOSED name) may draw anything there, its own navigation included (the family view's tiles for the children).
    The chrome guarantees only the corner button: the way back to the usual navigator, plus the gear for the
    Settings view; no view can hide that button. A different navigator for the whole Pi is still a plugin that
    provides the navigator slot. Settles the second OPEN point of 59 ("replace the navigator or only hide it").

65. DECIDED (Mario, 2026-11-26): **everything that reaches the UI is a message** (`defineMessages`, messages as data
    `{ namespace, key, params }`): view titles, layout titles, plugin titles, tick labels, and Chord's **flag labels**.
    Reverses slice 15's (B) "flag labels plain English" (`slice-15.md` §1.1): a Chord change, `flags: { name: label }`
    with `label` a `MessageData` (plain data, so contract files may hold it), fingerprint still without labels.
66. DECIDED (Mario, 2026-11-26): **every view works on phones and desktops**; no per-device field. `area: "main" |
    "page"` stays and only says whether the view takes the whole page (64).

67. DECIDED (Mario, 2026-11-26; M2 point 1): **no implicit Manage tick on every thing.** A kind declares only its own
    ticks (a login "Configure", the group's "Manage members" if groups were things; the canvas Draw, Moderate).
    Renaming, unlinking and deleting a thing follow Manage things where it is linked; a kind's settings are its own
    state with a setter in one of its own ticks (M4 option B). Changing who may do what is always Manage access.
68. DECIDED (Mario, 2026-11-26; M3): **groups are no things**: they enter a workspace as parties (members),
    never as available things, and would need exceptions to every thing rule. Groups and persons are parties (DECIDED); that they are
    stored in the things plugin's store is M3 point 6's recommendation (a), folded in here without Mario's explicit
    word (LEAN, to confirm); the group's own tick is a small table (`things.group_managers`, People §3). **One view
    registry** (`Views`, PROPOSED) for things of a kind, persons and groups, so person and group views work as thing
    views (several, default, "Open with…").
69. DECIDED (Mario, 2026-11-26): flag labels as typed messages: `messages.message("flagExport")` from the plugin's
    `defineMessages` (`MessageData<N, K>`); contract files may import the plugin's `messages.ts` (it imports only the
    API); a Chord change (core builder), plugin-authoring says the import rule.

70. DECIDED (Mario, 2026-11-26): the name **`Target`** (what is displayed: a workspace, or a thing, person or group as
    seen from a workspace) and **`TargetView`** (renders a target in its chosen view), and **one `Views` registry** for
    things of a kind, persons and groups. The transcript view's extension points (`ToolLooks`, `Layouts`,
    `TranscriptParts`; the layout choice a person's preference) go into `views.md`.

71. DECIDED (Mario, 2026-11-26): **p3's APIs are still free to change; no backward compatibility.** `/v1` is not
    frozen (chord-practices.md already says "v1 stays changeable until p3 is done"): rename, reshape or remove
    whatever makes the design cleaner, and port the callers in the same change. Name clashes are settled by the best
    name, not by what exists.

72. DECIDED (Mario, 2026-11-26): the existing `/v1/web` registry of components plugins offer each other (`Views`,
    `ViewEntry`, `defineView`, `useView`: `PaneLayoutView`, `SessionListView`, ...) is renamed **`Components`**
    (`defineComponent`, `useComponent`); the name **`Views`** goes to the registry of target views (70). Part of the
    build (71: no backward compatibility, callers ported in the same change).

73. LEAN (Mario, 2026-11-26; M5, to confirm): **two tools for two questions.** Hiding (a people switch naming a
    person hides them here and below by every route: own entry, groups, everyone; Manage people) answers "is he here
    at all". **A person's own grant on a thing replaces what their groups and everyone give them there** (precedence,
    Mario's idea; below the link a take-away naming the person removes the tick whatever route it came through;
    groups among themselves still add up; Manage access) answers "what may he do with this thing".

## Open list, round 1 (Mario, 2026-11-26)

74. DECIDED: every views recommendation of `views.md`: the default view per kind with a per-thing override (not
    inherited) plus "new sessions open with …" on the session defaults thing; a plain workspace is a kind with 0 to n
    views (none: the Settings view, and it expands); plugins may add views for kinds they do not own; the picker shows
    a plugin with one thing to offer as a plain row; `/me` is plain per-person data with `MeSections`; the routes as
    proposed (`/w/…`, `/t/…`, `/p/…`, `/g/…`, `?view=`, `/settings`, `/me`).
75. DECIDED: a kind says how several of its things reaching one workspace combine: `stacking: "nearest" | "all"`
    (name proposed, default `all`; session defaults `nearest`, instructions `all`).
76. DECIDED: the transcript is no thing: the session workspace kind owns it; Read, Send, Stop are its ticks.
77. DECIDED: slice 15's builder decisions (B) stand as built (static refusals per provider and version, the deny
    message in the error's details, 32 combinations per indexed read, and the rest of `slice-15.md`), except flag
    labels (65, 69).
78. DECIDED: the owner sees everything (the owner flag skips presence and grants; availability still applies).
79. SUPERSEDED by 202: moving a workspace ([ERNDL-1343 p4: moving workspaces](https://linear.app/earendil/issue/ERNDL-1343)).


# Recommendations of 2026-11-26 afternoon (RECOMMENDED, to confirm by Mario; items 80 to 87)

Continues (scratch notes, not kept) (items 1 to 79). Session artifact "Open decisions" lists them with
problem and recommendation.

80. DECIDED (Mario, 2026-11-26). **Split workspace ticks** (replaces 43's Manage things; refines 67). A workspace's own ticks:
    - **Make `<kind>`**, one per registered kind (`make:<kind name>`), plus **Make any kind** (`make:*`, covers kinds added
      later). Making sub-workspaces and sessions is Make of their kinds (`make:things.workspace`, `make:sessions.session`).
      The kind's `makers` is the ceiling: an agent never gets a people-only kind, whatever is ticked.
    - **Link**: link an existing thing here; unlink one here (a thing goes with its last link: that is delete).
    - **Hide**: switches on things from above here, and the things-from-above default.
    - **Configure**: rename the things linked here and change their settings (the kind's state; M4 option B).
    - **Manage people**: invite (member or guest), put groups in and take them out, make groups, switches on people from
      above and the people-from-above default.
    - **Manage access**: grants and take-aways on every thing here, the workspace's own included.
    So 67's "rename, unlink, delete follow Manage things" becomes: rename = Configure, unlink/delete = Link.
81. **Ticks declare whom they are for**: in a kind's `ticks`, each tick has `for: "agents" | "people" | "all"` (default
    `"all"`). `agents` = the agents party and one session's agent; `people` = everyone here, groups, persons. The Settings
    view draws a tick only in matching rows (a kind with only agent ticks shows only agent rows plus "people use these
    through the agent"); writing a grant naming a tick for the wrong party is refused (`invalid`, with a message); the
    index ignores it if stored anyway. Workspace ticks are `"all"` (a setup agent may hold Manage people/access).
82. **Plugin changes and stored ticks**: grants store tick names (text). A tick name no registered kind has (plugin
    removed, tick removed) is **kept in the grant and ignored** by the index; reinstalling restores it. A kind's new
    version may declare **`renamedTicks: { old: "new" }`** (a field of the kind declaration, beside `version`); the
    things plugin rewrites the grants naming `old` in one commit when that version loads. An owner action **"Forget
    <kind>"** deletes a removed kind's things, links and grants in one commit. Labels are messages, so renaming a label
    changes no stored name. A plugin load/reload changes the kinds registry; the index re-expands and admissions update
    live.
83. **The `Workspace` contract** (PROPOSED shape; things plugin's `contract.ts`):
    ```ts
    export const Workspace = remote("things.workspace", {
    	version: 1, params: { workspace: str() }, hostAddress: () => Server(),
    	admission: obj({ makes: arr(str()) }),             // kinds this caller may make here (Make ticks ∩ makers)
    	state: { makes: grantable(arr(str())) },
    	methods: {
    		make: grantable(method(obj({ kind: str(), name: opt(str()), input: opt(unknown()) }), str())),   // Make
    		link: grantable(method(obj({ thing: str() }))),                                                // Link
    		unlink: grantable(method(obj({ thing: str() }))),                                              // Link
    		hide: grantable(method(obj({ item: Item, shown: bool() }))),                                   // Hide (things)
    		configure: grantable(method(obj({ thing: str(), name: opt(str()), settings: opt(unknown()) }))), // Configure
    		// Manage people: invite, putParty, removeParty, makeGroup, hidePerson…; Manage access: setGrant, setTakeAway…
    	},
    });
    ```
    `make` is granted when `makes` is non-empty; it checks `kind ∈ makes`, then one commit (thing entry with `madeBy`,
    link, the kind's default grants, a grant with every tick for the maker), then the kind's `create` hook.
    **The agent's tool** `make_thing({ kind, name? })` (the things plugin's harness part): offered only while the
    session workspace's reference has `make`, `kind` an enum of `makes`; calls `make` as the agent. An agent that makes
    sessions (a coordinator) is put into the plain workspace as a party and given Make sessions there; its tool then
    takes a target workspace.
84. **How the index reaches admissions**: the things plugin's store object contributes a handle (an `answer`/`attach`
    function over its index) to a registry; `Gives { workspace, caller }` objects and `admitThing` read it through
    `self.registry(...)`. No module-level state (it survives a reload and keeps old code alive; the bench used one).
    Every changed answer is a new object; the index never mutates an answer it handed out (Chord decision "Values handed
    to Chord are never changed afterwards", `packages/chord/docs/decisions.md`, commit b2054ce43; p3
    `chord-practices.md` "Values handed to Chord"). The bench's Fd proved the registry route works (RESULTS-F.md).
85. **Agent in its own session (M2.4)**: default grants give the agents party Make for content kinds (canvas, notes,
    checklist, artifact) and nothing else among the workspace ticks.
86. **Settings of a thing**: Configure where it is linked (80); no per-thing settings tick.
87. **The navigator** (PROPOSED, mockups): under the open workspace four groups: **Sessions** (its session workspaces
    and sub-workspaces, status dots), **Here** (things linked here), **From above** (things from above, greyed, "↓ from
    <workspace>"; hidden ones folded into "N hidden"), **People** (persons and groups put in here; from above greyed;
    hidden folded). Other workspaces collapsed. Clicking an entry opens its view (thing, person, group). Built from the
    same list as the Settings view's "What is here" and "Who is here".

88. DECIDED (Mario, 2026-11-26; O1): **a workspace's own ticks do not come down** to the workspaces below. Whoever
    makes a workspace sets up its management, removing people included (hiding people from above). What a workspace
    below cannot widen is what is brought down: things from above (providers, machines, …) get only less there. It may
    add its own things (its own providers, machines) where its ticks allow. The owner still sees everything (78).
    Consequence: the maker of a workspace gets its workspace ticks (R12 for workspaces); to keep a kid from running a
    workspace, don't give them Make workspaces.

89. DECIDED (Mario, 2026-11-26): **limits are postponed.** No `limits` on grants, in admission or in kinds in the
    skeleton; one open issue holds their initial design (server: the grant column, the index's merge, the admitted
    value, `serveThing`'s check; page and worker: the Settings view's limit editor, a harness part reading limits).
    Additive later: a table version bump (before p3's first release a data directory is deleted anyway) and an
    admitted field; kinds that declare none are unaffected. Consequence: logins in the skeleton have no model or
    money limits (slice 9), a machine no folder limit, an MCP server no tool list.

90. DECIDED (Mario, 2026-11-26; R12): **the maker of a thing gets every tick of it**, as an ordinary grant (source:
    the maker) written where it is made. No `makerGrants`. When a session's agent makes a thing, the grant names that
    session's agent (its named party); Manage access there can change it.

91. DECIDED (Mario, 2026-11-26; open list 4 to 6):
    - **Settings of a thing** are changed with **Configure** where it is linked (86); no per-thing settings tick.
    - **Ticks declare whom they are for**: `for: "agents" | "people" | "all"` (81).
    - **Unknown ticks are kept and ignored** (82). **No "Forget <kind>" purge** for now (Mario: may not be needed).
    - **Tick renames follow Chord's migration pattern** instead of `renamedTicks`: a kind's `version` plus an
      optional pure `migrateTicks(ticks, from) => ticks`, as documents' and `json(...)` columns' `migrate(old, from)`
      (design §9, §10): each grant records the kind version its ticks were written at; the index migrates them on
      load (on access), a grant is written back at the new version with its next write; a kind version without a
      `migrate` for an older grant refuses it (the grant counts for nothing and is reported), never guesses.

92. DECIDED (Mario, 2026-11-26; open list 2 and 3): **Make is expressed as tick names per kind**, option (a): a
    workspace's grants hold `make:<kind name>` ticks beside Link, Hide, …; "all kinds, also later ones" is the wildcard
    tick `make:*`. The names are built only by helpers (`makeTick(Kind)`, `MAKE_ANY`), never written by hand. Writing
    a grant checks `make:<kind>` against the registered kinds; a Make tick's `for` comes from the kind's `makers`;
    the Settings view folds them into one Make column (None / All kinds / Only…). They go through the ordinary tick
    machinery (adding up, precedence 73, unknown ticks kept and ignored, migration). Replaces R24's `MakeSet`.
93. DECIDED (Mario, 2026-11-26): **kind default grants** name only `everyone` and `agents`, typed by the kind's tick
    names and checked against each tick's `for`; written at every link as ordinary grants (source: the kind's
    plugin), shown as "kind default" in the Settings view and previewed in plain words in the add-thing dialog, where
    the person linking can untick them before confirming. The maker needs no entry (90). A session's shared/private
    default comes from the session defaults thing, which overrides the session kind's `everyone` default (17).

94. DECIDED (Mario, 2026-11-26): the kid's-session case is accepted: a kid with Make sessions who makes a session
    runs it (90, 88), hiding parents included; the owner still sees everything. Kids' workspace views need not show
    session settings at all.

95. DECIDED (Mario, 2026-11-26): **flags stay declared on the kind and ticks give them** (`gives` names members and
    flags), as in ERNDL-1141 §4. `gives` is type-checked against the kind's members and flags (a const generic in
    `defineThing`; the same check once at declaration for JavaScript callers); a flag no tick gives is refused at
    declaration. A member no tick gives is plain (for everyone admitted); a member or flag may be in several ticks.

96. DECIDED (Mario, 2026-11-26): **a person never sees the name of a workspace they are not present in**: not in the
    navigator (its roots are the topmost workspaces they are present in, with no path above), not in paths, not in
    "from" labels ("↓ from above" instead of "↓ from Family"), the same for people from above. Cost: one presence
    lookup per ancestor, already in the index's memory; no extra reads. Amended by 207: the workspaces on a reader's
    own paths are named.

97. DECIDED (Mario, 2026-11-26; supersedes 95's "flags declared on the kind"): **`defineThing` has no `flags`
    field.** A tick without `gives` is itself a right: it becomes a Chord flag of the same name in the generated
    contract (its label is the tick's message label). A tick's `gives` names members and **flag ticks** ("flags in
    gives", Mario): `moderate: { gives: ["history", "export"] }` with `export: {}` a flag tick. Type-checked as a const
    generic (members and tick names); a member no tick gives is plain; a member or flag tick may be in several ticks.
    The coding tools' Read, Write, Edit, Bash are flag ticks.

98. RECOMMENDED (Mario's idea, 2026-11-26; replaces the exception and the tick tags): **a kind declares `readOnly`**,
    the ticks that are a safe way to use it read-only (terminals `["read"]`, files `["read"]`, session `["read"]`,
    canvas `[]`; coding tools none). A share has one setting: **Read** gives its guest group, on everything in its
    workspace (things from above included), each thing's `readOnly` ticks, capped by what everyone here has; **Read
    and write** gives what everyone here has. One grant row for the share; things added later follow; a kind without
    `readOnly` gives guests nothing under Read. Guests stay the share's outside group (never everyone). Armin's earlier
    objections to levels: not recorded; to check with Mario.

99. DECIDED (Mario, 2026-11-26): **the owner gets every tick meant for people** (ticks with `for: "people"` or
    `"all"`), not agents-only ticks, on every thing available where they are (refines 78; things1's open point 3).
100. RECOMMENDED (Mario's direction, 2026-11-26; replaces 98's `readOnly`): **`defaultTicks.guests`**, beside
    `everyone` and `agents` (all three optional; absent: nothing). `everyone` and `agents` are written as grant rows
    at every link (minus what the linker unticked); later plugin versions do not touch rows already written.
    `guests` is never written per thing: a share writes one row for its guest group with its level (Read: each
    kind's `guests` ticks; Read and write: what everyone here has), applied live by the index to every thing
    available in the share's workspace, capped by what everyone here has; things added later follow; a kind without
    `guests` gives guests nothing under Read. `guests` ticks must change nothing (the author's promise; labelled
    read-only in the Settings view). A plugin-made thing has no maker row; the owner has everything by the flag.

101. DECIDED (Mario, 2026-11-26; open list 20 to 22):
    - **Subagents and skills are things** (`harness.subagents`, `prompt.skills`).
    - **The setup agent:** the owner's setup agent takes messages only from people who hold the workspace ticks
      themselves; a shared one takes anyone's requests, and its changes are proposals someone with the ticks approves.
    - **The access index reaches admissions through a registry contribution** (84).

102. DECIDED (Mario, 2026-11-26): table names **`things.members` → `things.workspaceMembers`** (a party put into a
    workspace) and **`things.memberships` → `things.groupMembers`** (a person in a group, with its source).

103. DECIDED (Mario, 2026-11-26): **a share points at a workspace or at one thing.** `things.share_grants` gets an
    optional `thing`: without it the rule covers every thing available in the share's workspace **and below**, wherever
    its guest group is present (the group comes down like any party; a session below hides it with a people switch or
    a take-away); with it, only that thing (a shared session or workspace covers its contents). Guests are put into the
    share's workspace either way (that is how they are present), so they see its name and what the rule lets them in to.
    Evaluated by the access index, as one more source of ticks when it computes a workspace's result (below).

104. DECIDED (Mario, 2026-11-26; open list 7, M2.2): unlinking and deleting need **Link** where the thing is linked;
    a thing goes with its last link; archiving is a tick of the session kind; the maker has every tick (90).

105. DECIDED (Mario, 2026-11-26; open 27, refines 91): a kind has a separate **`ticksVersion`** (default 1), bumped
    only when tick names change meaning; the contract's `version` no longer affects grants. Grants record the
    `ticksVersion` they were written at. Same `ticksVersion`: read as they are. Bumped: **`migrateTicks(ticks, from)`
    is required** for older grants, exactly like a document's `migrate`; a grant with no migrate path counts for
    nothing and is reported once.
106. DECIDED (Mario, 2026-11-26; open 13, 28, 29; replaces 73's precedence): **no precedence**: ticks add up over
    all parties a caller counts as, everywhere. To keep one person from a tick: a **take-away naming the person**,
    applied by every route (own entry, groups, everyone), where the thing is linked or below. To keep one person
    out of a workspace: a **people switch hiding the person**, by every route. (28 disappears with precedence.)
107. DECIDED (Mario, 2026-11-26; open 30): slice 1 drops what slices 2 and 3 (ERNDL-1143, ERNDL-1144) own and
    nothing in slice 1 reads (the 18 unread named queries, `groupManagers` and `setGroupManagers`, `ensure`'s extras,
    `path`, `pathText`, the `under` index); they come back with their issues.
108. DECIDED (Mario, 2026-11-26; open 31): counted work after a write stays on the store attempt's context for now.

109. DECIDED (Mario, 2026-11-26; open 32 to 34):
    - **one queue**: the store's writes go through the access index's queue; a load never overlaps a commit;
    - **a plugin's throw during a re-read refuses that grant** (counts for nothing, reported once); only a storage
      failure fails the store (and restarts the server);
    - **create: the kind's hook first, then the commit**: the kind writes what it wants under the new id; only if that
      succeeds is the thing written to the things store; if that commit fails, the kind's delete hook removes what it
      wrote. A crash between the two leaves content under an unknown id (harmless, no access).
    Mario on the access index: "it's at the core of everything in p3; if it sucks, p3 will suck": lots of review,
    testing and benching.

110. DECIDED (Mario, 2026-11-26; open 19): confirmed as written: the words **grants, parties, ticks** (42); **groups
    are global**, linked into workspaces (44); **the picker and invite links**, as member or guest (46); **presence
    persisted for people only** (49); **the owner flag read live and checked first** (50, 54); **lists driven by
    presence** and **the plugin split** (40, 41).

111. DECIDED (Mario, 2026-11-26; R28 rejected): **no `plain` list.** A member no tick gives stays plain (for everyone
    let in) without a declaration check; forgetting a tick is a programming error the guide warns about ("with great
    power comes great responsibility"), not something the API guards against. General rule: we don't guard against
    plugin authors' programming errors; the guide says it.

112. DECIDED (Mario, 2026-11-26): **grants are one row per tick**: `things.ticks (workspace, thing, partyKey, party,
    tick, gives: bool, ticksVersion, source, sourceKey)`, key (workspace, thing, partyKey, tick, sourceKey). `gives:
    true` gives the tick; `gives: false` withholds it from that party by every route (106). One checkbox in the
    Settings view is one row: ticking an inherited tick off writes `gives: false`; resetting deletes the row. Replaces
    the `ticks` and `takenAway` list columns.
113. DECIDED (Mario, 2026-11-26; open 8 and 36): **one reserved tick `@open`**: `gives: true` = may open the thing
    with no ticks (grandma looks at the Sketch; a kind's `guests: []`); `gives: false` = may not open it, denied by
    every route ("No access" in the Settings view). Any giving row with a real tick also lets the party in. No
    `EVERYTHING`. Reserved ticks start with `@`, which a kind's tick names cannot; built only by helpers.
114. DECIDED (Mario, 2026-11-26; refines 92): Make ticks are **`@make:<kind>`** and **`@make:*`**. The access index
    interprets them when it computes an answer on a workspace: `@make:` ticks become the admitted `makes` list
    (`*` = every registered kind; a named kind if registered; minus what `makers` forbids for the caller);
    `Workspace.make` checks `kind ∈ makes`. A renamed kind's old Make ticks are kept and ignored (shown greyed as
    "unknown kind"); `@make:*` is unaffected.
115. LEAN (2026-11-26, stated to Mario, not contested): making a workspace also puts its maker in as a member
    (`workspaceMembers`), in the same commit as the maker's grant (90); a private workspace is "people from above:
    hidden" (the default), so people added above later stay out.

## Decided by the main session while Mario was away (2026-11-26 afternoon; reversible, for Mario to confirm)

116. Subagents cannot start subagents. A tick withheld mid-call does not fail the running call: it finishes, and the
    agent's next step no longer has the tool (tiny-things card 6, R11). Instructions default to language "en"
    (superseded by 225: instructions have no language). The checklist has two ticks, Add and Tick (agents Tick only);
    notes gets the `order` setting as the reference for settings. A login is not visible to everyone by default (maker,
    owner, agents). Starting a provider sign-in is the owner's only until slice 2, then by `makes`. A withholding naming
    one session's agent applies by every route (106). `serveThing`'s `one` may seed any kind. Location names the machine
    thing's id (no THIS_DEVICE alias).

117. SUPERSEDED by 184 (interfaces replace families). DECIDED (Mario, 2026-11-26 evening): **thing families.** A kind may be a family: one kind (machine, login) whose
     plugin owns a registry of types other plugins contribute (label and icon, a settings form on the page, the
     implementation on the server: `connect(settings)` for a machine, the provider's auth and models for a login).
     Create picks the type, then its form; the thing stores its type and settings (checked by the type's schema when
     written; secrets sealed, ERNDL-703). Ticks, default grants, views and harness part are the family's, once; a type
     needing its own ticks is its own kind. A removed type's things stay and show unavailable; reinstalling restores
     them. Consumers (files, terminals, harness, session location, model picker) see only the family. Applies to
     machines (this device first, SSH later) and providers (logins; built-in providers, compatible endpoints).
118. DECIDED (main session, Mario: "you do you", 2026-11-26 evening): **models**. (a) A server object
     `SessionModels { session }`, admitted by the session's answer: computed once per session from the logins the
     session's agent may Use, each login's catalog (shipped + newer from pi.dev, cut to the account) and the nearest
     model settings things; members `models` (slim, per login group, for the picker) and `catalog` (pi-ai's full
     definitions, a flag only the session's worker gets). The worker builds its registry from `catalog` and holds
     logins only for `authorize`; the login kind no longer gives `catalog`. Per-login arrays keep identity while that
     login is unchanged. (b) A **model settings** kind (overrides: name, cost, context window, output limit, thinking
     levels, input limits, hidden) layered on all logins, stacking nearest-wins per field, Configure-able by agents;
     logins keep only the endpoint (baseUrl, headers, api, key). (c) The **pi.dev catalog** refreshed on the server
     per provider type (withRemoteCatalog moved from coding-agent into pi-ai; p3 sends the bundled pi-ai version).
     (d) Until the secret kind (open item 40) is decided, agents may Configure model settings, not endpoints.
119. DECIDED (Mario, 2026-11-26 night): the pi.dev catalog code is **copied** into p3's providers plugin (the
     built-in provider type), not moved into pi-ai. The provider type decides when it refreshes (its own loop); p3
     gives it storage and network access; every registered type runs its loop. Logins build their models from the
     stored entry (pure overlay), never from a closure.
120. DECIDED (main session, 2026-11-26 night, on the kind pattern (scratch notes, not kept) reversible):
     (1) a kind's tool calls the held reference directly (as canvas, terminals, skills, base.md); guide 7.3's example
     follows. (2) instructions and skills move into one plugin `prompt` holding both kinds (kind names prompt.instructions,
     prompt.skills stay, decision 101). (3) plain file names (store.ts, <thing>-view.tsx); plugin-authoring's
     `*.<kind>.ts(x)` line means contract files only, the doc is corrected. (4) a seeded thing's name is data (people
     rename it), not a message; the guide says so. (5) the kind names files.browser and terminals.pane stay (decided in
     their issues) and are recorded as the exception; tools: `<plugin>_<verb>` by default, one tool with a tagged action
     where a kind has many actions (terminal, subagent; token cost and p2 familiarity).
     120 addendum: the coding tools keep Durable's tool names read, write, edit, bash (recorded exception); in a plugin
     with several kinds, tools are named after the kind's noun (`skills_read`), not the plugin's.
     120 addendum 2: a store's contract moves from store.ts to contract.server.ts as soon as another plugin or the API
     (/v1/server re-exports; since 245, the plugin's own entry point `/v1/server/<plugin>`) reads it (providers: LoginStore, SignIns, CatalogStore), to keep the base graph free of
     the plugin's server implementation.
121. DECIDED (main session, 2026-11-26 night, slice 3 push A round 1; reversible, for Mario to confirm): the picker
     offers parties by the caller's effective presence (inheritance and hides, the owner skipping presence); `Group`
     is held by anyone it is present for (1141 §7), changing members stays the group's own tick; an invite link naming
     a people-managed group needs that group's tick; the owner and server code skip the picker in `addMember`; the
     owner bridge adopts once, durably, only the people plugin's seed, deletes only the empty placeholder, never undoes
     a handover (handover through the old people plugin refused until push B); expired invites swept (bounded,
     indexed); `persons.by_name` dropped. Details: (scratch notes, not kept)
122. DECIDED (main session, 2026-11-26 night, slice 5 push 3 round 1; reversible, for Mario to confirm): a new
     session's defaults are the nearest `sessions.defaults` available in the parent (one `Gives` read as the server,
     switches applied), not "what the maker sees"; a private session writes no `everyone` row; route and worker
     admission require the session kind; archive and restore are one commit each and do no cleanup (kinds keep an
     archived session's resources until it is unlinked or deleted; an "archived" hook is carry-over); `SessionRow`
     loses `parent` and `title` (the name is the thing's, rename = Configure); `/v1` exports an explicit list, no
     `export *` of plugin internals; `setModel` is metadata until SessionModels. Details: (scratch notes, not kept)
123. DECIDED (main session, 2026-11-26 night, the page's round 1; reversible, for Mario to confirm): the add dialog
     sends only the ticks the person removed, applied by the store to what the kind or its create hook offers (a
     server-answered preview is carry-over); "Open with…" is carry-over, `?view=` kept through internal moves; who may
     shows each tick's source, "kind default" and withholdings now; a kind has a title (`ThingPartsEntry.title`, a
     message); `Views` and `ThingParts` take lists; `ThingParts.Settings` takes `ThingSettingsProps`; one screen id per
     page for the open workspace's lists. Details: (scratch notes, not kept)
124. DECIDED (main session, 2026-11-27 night, model settings; reversible, for Mario to confirm): `ModelChoice` is
     `{ login (the login thing's id), model, thinking }`, no joined `<provider>~<login>` key; the model settings kind
     (`providers.models`) has its own tick `edit` (for all) giving a grantable `set({ overrides })` through the same
     store method as `configure`, default grants `{ agents: ["use", "edit"], everyone: ["edit"] }`, because Configure
     is a workspace tick and would also let an agent configure logins (118d); logins stay Configure-only. No picker UI
     in this push (open decision 42).
125. DECIDED (main session, 2026-11-27 night; reversible): from p3-base's redeploy on 7093618af on, stored data must
     survive updates: table changes bump their version with a migration (evolveTable), never in place. A conversation's
     location: a new top-level conversation starts at the session's default; a subagent's follows its owner conversation's
     location until it is moved itself (revised the same night, harness2/sessions6: matches ERNDL-1171 and p2). The person's move form in the Settings view is carry-over (ERNDL-704).
126. DECIDED (main session, 2026-11-27 night, env round 5; reversible, for Mario to confirm): until folder limits
     (ERNDL-1151), Files and Terminals give nothing to everyone and to guests by default (Files: no default grants;
     Terminals: agents Use only); people get Browse/Edit, Watch/Use through Who may; decision 100's guests line for
     these two kinds is withdrawn (Opus: a Read share's guest could download ~/.ssh). `refusalText` leaves /v1/web
     (things' useErrorText). Choosing another machine in the views is carry-over.
127. DECIDED (main session, 2026-11-27 morning, push 4 round 1; reversible): a session's moved conversations are a
     keyed document per session, not a table (amends 125's wording); a move can be undone (`location: null`; a
     subagent's entry dropped when it ends); moves use the environments plugin's `checkMachine` (forbidden, its
     messages); making a session follows R41: a given location needs the maker's own answer on the machine in the
     parent, and the default (this device's machine) applies only if the maker is let in on it, else the session
     starts without a location.
128. DECIDED (main session, 2026-11-27 morning, env round 6; reversible): the one-time move of old sessions' managed
     folders is an atomic rename only; if the rename fails (another file system or any error), the folder stays where
     it is and the row keeps pointing at it (no copy-and-delete: Astra showed a partial delete then picking the
     incomplete folder).
129. DECIDED (main session, 2026-11-27 morning; reversible): a harness part may ask to be given again
     (`HarnessContribution.again?: (refresh) => () => void`): it watches what it read and the harness re-gives only
     that kind, so a part's tools can follow state that isn't a regrant (the terminals part's `opens`). Subagents: a
     hide or unlink takes the tool away without withdrawing messages already sent; only withholding Use withdraws them
     (decision 116's spirit). Subagent model names: the shortest unique form (model id; provider/model id; login thing
     id/model id), the full registry form always selects its model.
130. DECIDED (Mario, 2026-11-27 09:00): list design D1-D6 yes; Sol not added (three reviewers stay); ERNDL-1190 narrow
     rule confirmed; security: Files/Terminals nothing by default (126) confirmed, agents' bash reaching the data dir
     and ~/.ssh accepted until folder limits (ERNDL-1151), the model settings kind's agents default becomes `use` only.
131. DECIDED (main session, 2026-11-27 morning, ERNDL-1191 plan item 4; reversible): in `self.follow`'s `over` form, a
     `failed` end of a source still given fails the member (follow_failed, backoff retry), not the object: the source
     changes under the follower, so one source's failure is the member's, as the transcript's followAcross retries today.
132. DECIDED (Mario, 2026-11-27 ~09:45 CET): build ERNDL-1193 as proposed: `HarnessSession.conversations`
     (start/send/stop/watch/tools/models) for every harness part; subagents move to plugins/subagents written only
     against /v1 as the first consumer; parts get always-installed tasks and a grant-change hook (hack review harness
     item 1); the harness core keeps no kind-specific code; a test plugin from another root proves a third party can
     write its own subagent tool.
133. DECIDED (Mario, 2026-11-27 ~09:50 CET: "this device pty, implement it"; the recommended pair): this device's
     terminals run on the pi-env daemon (packages/env, prebuilt binaries, own process, the SSH type's path later) and
     the page draws them with libghostty-vt (WebAssembly) as p2 does (Mario, 09:55 CET: "ghostty like in p2", replacing
     xterm.js), lazy-loaded with the terminal. No headless emulator on the server in front of
     forwarding; PTY output off the main thread; binary WS per viewer (RESULTS-env-latency.md).
134. DECIDED (main session, 2026-11-27 morning, PTY plan; reversible): `HarnessContribution.again` (decision 129) is
     removed with the terminals' `opens` chain, its only user; it comes back only with a second real user.
135. DECIDED (main session, 2026-11-27 morning, ERNDL-1193 plan (comment c2ae1a28); reversible): no HarnessConversations
     wrapper: Durable's tool API exported by /v1/worker already gives a part conversations (createConversation owned by
     a task, ConversationHandle submit/abort/waitForIdle, Submission.wait, api.agent().tools, api.models); the core's
     special cases become a generic `HarnessPlugins` registry (extension always installed, opened before resume, held
     on every HeldThings value unfolded with its published grant, givable). /v1/worker exports the things plugin's
     worker contract (base file, so third-party plugins can give the agent tools; since 247 the harness's own
     contract, `/v1/worker/harness`). Stored names move to `subagents.*`
     with migrations (kind, doc, task names; decision 125; collapsed at release, ERNDL-1192), no harness.* deviation;
     if Durable cannot migrate a stored task's name cleanly, harness2 reports before keeping the old task names.
136. DECIDED (main session, 2026-11-27 morning, amends 135's names; reversible): harness2's option (a). New names:
     kind `subagents.subagents`, doc `subagents.roster`, tasks `subagents.anchor/.reporter/.stopper`; the roster doc is
     copied once and the old one retired (Durable's path); the three old task definitions stay registered under their
     old names in one clearly named file so stored tasks finish, removed at the release collapse (ERNDL-1192). The kind
     rename is a generic things-store migration (a kind's rows, its `one` thing, `@make:<kind>` ticks), written so any
     plugin can rename a kind, after push B lands, agreed with things2. No Durable `formerNames` change.
137. DECIDED (main session, 2026-11-27 morning, after Mario questioned 134; reversible): 134 withdrawn.
     `HarnessContribution.again` stays as a general harness-part capability (a part's tools following live state
     that is not a regrant; third-party parts need it as much as terminals did). With the terminals' `opens` chain
     gone, its test moves to a fixture part; harness2 folds it into the HarnessPlugins registry if that fits.
138. DECIDED (Mario, 2026-11-27 ~10:30 CET; refines D3/D4): a Chord schema `listOf(Row)` gives a list member's shape
     ({ rows, moreAfter }) and implies followed: a self.list may back only a listOf member; the explicit `followed(...)`
     stays only for non-list members that are costly to keep live. Members derived from a followed list (notes' `order`)
     read their own sources while it is unwatched, or are followed too. Documented in Chord's design.md + decisions.md
     and in p3's Chord best practices (apps/p3/docs, chord-practices).
139. DECIDED (Mario, 2026-11-27 ~10:45 CET: "b seems nicer because nobody has to think about it"): option B for the
     /v1 skew. Page: an apply that changed the page base's inputs rebuilds the base (Chord: SurfaceBuild rebuilds; Chord
     change approved) and open pages reload on the new hash; every built-in web facet imports promised contracts through
     /v1/web like a third party; the 26 "never through /v1/web" comments and the mistakes-table rule go. Workers and
     server: facets import through /v1, /v1/worker, /v1/server too (one shared copy of the things layer per process, not
     one per kind bundle: ~0.22 MiB per kind per worker); an apply touching their inputs restarts the session workers
     (runner) automatically; the server reports "restart needed" for its own base inputs (rare) until a later step.
     **The rebuild is reversed** (Mario, 2026-11-29, D129: "if the server needs a restart in that case anyways, machinery
     to restart the pages and workers is kinda pointless, no? the workers don't survive a server restart and pages simply
     reload"): an apply rebuilds no base and restarts nothing live. Any base change (page, terminal, worker, server) makes
     the apply answer "restart needed" with the changed files (Chord's `Plugins.changedBase`, ERNDL-1294); the server's
     restart applies it: workers resume through Durable, pages reload on the new base. A `/v1` change touches all three
     bases and needs the restart anyway; a page-only or worker-only base change happens only in a source checkout. What
     stands: every facet imports promised contracts through `/v1`, `/v1/web`, `/v1/worker`, `/v1/server`.
140. DECIDED (main session, 2026-11-27, ERNDL-1191 round 1; reversible): the `over` form lives in its own file as an
     attach maker (Fable's split); with it a `failed` call on a plain follow fails the member (Durable never sends one).
141. DECIDED (Mario, 2026-11-27): the marker is named `whileFollowed(schema)` (not `followed`); `listOf(Row)` implies it.
142. DECIDED (Mario, 2026-11-27): every harness part is called on every change with what the agent holds, possibly
     nothing, and checks for itself (no `held`/`always` variants, no guard in the helper). The eight kinds' parts get
     their own empty check (harness2 adds it in this change).
143. DECIDED (main session, 2026-11-27, ws1's forms round 1; reversible): the settings read uses a `settingsOf` hook on
     the kind (ERNDL-1141 §4) reading the kind's store directly, never building the thing's object; behind the existing
     Configure/link gate. Kinds with settings implement it (notes is the reference, with a real form).

## API rework (Mario, 2026-11-27 afternoon; the target API: (scratch notes, not kept))

144. DECIDED (Mario): until Monday 2026-11-30 stored data may be wiped; this rework writes no migrations (suspends 125
     until then). No backwards compatibility in the APIs.
145. DECIDED (Mario): no settings concept. A kind is state, methods and ticks; former settings are methods behind the
     kind's own ticks (notes `setOrder` under Write; instructions, skills, session defaults: an `edit` tick with no
     default grant). Withdraws 86 and 143: `settings`, the `configure` hook, `settingsOf`, `ThingSettingValues`,
     `Workspace.configure`'s settings go. A kind's Settings part is a view on its reference.
146. DECIDED (Mario): no `@open`/Access. A party with at least one tick is let in; members no tick gives are for everyone
     let in. A kind that wants read-only declares a Read tick. Shutting a person out of a thing: ✕ on every tick in their
     row; out of a workspace: the people switch (item 106). Withdraws 113.
147. DECIDED (Mario): a permission cell is none, given or withheld; a click cycles none → given → withheld → none (below
     the link: none ↔ withheld). None draws greyed ✓ when another route gives it, else empty. No context menus.
148. DECIDED (Mario, option b): workspace ticks are Make, Link, Hide, Rename (was Configure: rename and default view of
     things here), Manage people, Manage permissions (was Manage access; proposed name, not contested).
149. Its per-kind tools and their names are superseded by 230. DECIDED (Mario): per-kind agent tools, create included
     (`<kind>_list/_read/_create/_write`); the harness gives a part `session.makes` and `session.make`. Kind tools
     behind code mode by default (Durable's `deferred` + `callers: ["tools"]`); `direct: true` for read, write, edit,
     bash, subagent. Supersedes the generic thing_create.
150. DECIDED (Mario): a kind is an interface (contract + ticks); types implement it, registered by any plugin; every
     thing stores its kind and type. Families (logins, machines, MCP) and workspaces are kinds with types. Listing is the
     same on every host: types of a kind, things of a kind here.
151. DECIDED (Mario): one workspace kind with the shared `Workspace` contract and ticks; workspace types differ by data
     (leaf, create input, view, what they make). `leaf` stays (no `holds`).
152. Its kind's name, plugin and data are amended by 196.
     DECIDED (Mario): the session's conversation part is the agent thing (`harness.agent`): one per session, made by the
     session type, holding the session's agents (main and subagents); ticks Read, Send, Stop, Model & location, Archive.
     Reverses decision 76. The session's worker is the agent thing's host. (The Archive tick goes: archived is a
     workspace's, 183. Model & location is Configure, `configure`, and Send and Stop include Read: 190, 191.)
153. Its seed things and `made` are superseded by 195 (`fixed` stays, made in the workspace's own commit).
     DECIDED (Mario): a workspace type makes its seed things in code after its commit (`made`, retried until done);
     `fixed: true` on that create makes a thing that can't be unlinked and goes with its workspace; one fixed thing per
     kind per workspace. No declarative seeds, no `parts`, no `bound`.
154. DECIDED (Mario): apps show flat settings screens per level (app, project, session) mapped onto things: reading the
     nearest, writing at the screen's level ("Override here", "Use inherited"); generic by default (embedded Settings
     parts, Context switches), kind-specific controls only where an app wants them.
155. DECIDED (Mario): the coding app: a coding workspace (logins, MCP servers, base instructions, coding tools, subagents,
     defaults), project workspaces below (folder, model, project instructions), sessions below those (the agent thing).
156. DECIDED (Mario): a kind keeps its own store object as on main; no generated store, no `persisted`/`persistedList`
     (recorded in apps/p3/docs/decisions.md on branch docs-api-link). The target doc lists only what we build.
157. DECIDED (Mario): review answers: workspaces let in everyone present; agent-only kinds get a people `read` tick;
     session defaults are one whole thing (fully specified or not saved; Override here prefills); ✕ on the Agents row
     vetoes every agent route; the agent carries the session id; "Leo off" lapsing on new ticks accepted, documented
     as a footgun in thing-practices.md (renamed from kind-pattern.md); code mode installed in the harness in step 1.
158. Its family parts are superseded by 184 and 185; its nearest-vault part is superseded by 213. DECIDED (Mario):
     names `defineThing`, `defineThingFamily` (members
     contribute to the family's registry), `thingServer`, `thingPage`, `thingHarness`. Export/import: hooks in
     thingServer, both or neither, archive over HTTP; to be decided in the first version. Vault: nearest; per-person
     vaults: design by Caren. Preferences: no worker part for now (later: a person-id parameter and a persons list
     tool).
159. Its approval gates are superseded by 199. DECIDED (Mario): requests go through the things plugin to the inbox
     (ERNDL-707), not the transcript; the tool answers at once, the result comes as a message (ReplyTo). Claims A/B for
     Armin. Permissions park at beforeTool gates; code mode's idle gap was #12026 item 1, closed since: a script waiting
     only on parked calls parks too (target §6, "Code mode").
160. Its approvals part is superseded by 199; its selected-vault part by 213. DECIDED (main session, 2026-11-28
     night; reversible, for Mario): for v3.2:
     the people tick on agent-only kinds is `see` (coding tools' agent flag `read` collides; supersedes the word in
     157); machines `everyone: ["see"]`; the agent thing stays on the session worker (152) with authoritative config on
     the server and a server rail projection; approvals and requests derive their reply address from execution (never
     caller-chosen), requests complete request-bound in one commit; secrets: vault bound at put, only the file member
     now, raw machines get no bindings; the owner's Manage permissions can't be withheld; subtraction-only defaults
     restored on make/link; rework step 5 = inbox, vault, preferences; members no step builds removed from the doc.
161. Its `SessionRows` part is superseded by 194, its session workspace owning the session row and worker folder by 196,
     and its removable-vault part by 213.
     DECIDED (main session, 2026-11-28 night, review rounds 3-4; reversible, for Mario): the agent kind's worker
     placement is a built-in exception (no placement option for third parties); the worker passes the admitted caller
     and the server rechecks its ticks at the write; SessionRows has flat params and applies admission on A before
     any filter/count/paging (shells listed apart); an agent's Manage people/permissions writes go through
     `people_manage`/`permissions_set` with a single-use approval proof for exactly that operation; requests need the
     asking agent present in the target workspace; session create keeps main's R41 cases and rechecks the exact
     machine and model at commit; the session workspace owns the session row and worker folder (A only uses them);
     vault removal refuses with "vault in use" and respects reservations; members declare `agent: true` to get their
     named agent party. Final: v3.2 confirmed by both reviewers (Opus: no blocking; Astra: ready for implementation).
162. Its family parts are superseded by 184 and 185. DECIDED (Mario, 2026-11-28 morning): no generic `see`: each kind
     gives people the tick that means something (machine: people `use`, default everyone present; login: people `manage`
     for maker and owner); kinds with no people tick (coding tools, subagents) appear to Manage permissions holders in
     the workspace's permission form. The agent thing is served on the server like every kind (supersedes 152's
     placement and 161's worker exception); the worker's transcript/conversation objects check ticks on it. A group a
     workspace manages may be put in and given ticks only inside that workspace's subtree; Manage people holders there
     may change its members; provider groups stay provider-managed. Views: a view registers for the workspace family
     (every workspace) or for one family member; the admin view registers family-wide; a "View" menu switches, last
     choice remembered per person and workspace. Wording: "member" (of a family) becomes "family member" /
     `familyMember`. `madeIn` is a plain list of the kinds of workspace one may be made in. Export/import: ERNDL-1238.
     Per-person vaults: ERNDL-1092 (Caren).
163. DECIDED (Mario, 2026-11-28): keep "tick". A tick gives a party something: either a permission (may see, may
     change: notes Write, Send, Make, Manage people) or a contribution (something the party gets: instructions in the
     agent's prompt, a tool in its hands, defaults that apply). The workspace tick Manage access/permissions is named
     **Manage ticks** (gives `setTick`); the agent tool `ticks_set`; the component `ShareAndTicks`; the table "Who
     may", the modal "Share". Setup agents: agents may hold Manage people and Manage ticks (decision 81) and their calls
     go straight through, no approval gate (withdraws that part of 160/161); documented footgun: Send on a session whose
     agent holds management ticks gives those rights through the agent; Who may warns when giving such Send to others.
164. Its family parts are superseded by 184 and 185; its steer method is the Configure tick's, `configure`: 191.
     DECIDED (main session, 2026-11-28, review round 5; reversible): a management-only listing gives Hide/Link/Manage
     ticks holders bare rows of everything here (kinds with no people tick become manageable); Manage people and Manage
     ticks go only to a named session's agent, never the Agents row; one server projection resolves a session's fixed
     agent thing for the route, the worker and SessionModels; explicit model changes (also at spawn) go through the
     agent thing's steer method; group membership changes and invites share one manager check (Manage people in the
     managing workspace for workspace-managed groups); a login's Manage is "sign in again", removal is Link; one view
     precedence (?view=, personal choice, setView, inherited app, first family-member view, Settings).
165. CURRENT CHOICE (Mario, 2026-11-28: "fine for now", no timers; revisited in ERNDL-1240's pass): deletion uses option R as an internal mechanism of the things layer (the API doesn't
     change; improvable later): the pending row stays while calls on the thing run; `thingServer` counts running calls
     per thing; the `deleted` hook runs again when the last ends (no timers); a row left at start gets one final run;
     the server's admission denies a thing whose row is gone; kinds' gone tables go; rules: await what you start,
     background work only updates existing rows. Linear issue under area:services records it with T/H/C as
     alternatives. (Since T1's polish the pending row is a persisted job, `things.retire`: item 181.)
166. DECIDED (Mario, 2026-11-28): subagents: for now queued messages are still delivered whatever happens to the
     subagents thing; deliver vs dequeue is decided once the subagents plugin is done (ERNDL-1193 comment); losing Use
     only stops offering the tool. `HeldChange`/`changes` and the
     server-side change log are removed (withdraws 129's withdrawal rule). API removals (Mario: "looks ok"):
     session.call, session.familyMembers, session.makeIn (returns with coordinator agents), RequestAnswers (server
     request callback), answeredBy tick, `as` on group additions, PreferenceValues server reads, server lists thingsOf/
     linkableOf/managedThingsOf/childrenOf, ManageDialog people/settings parts; server people writes become internal.
     Kept: again (MCP tool lists, skills folders), effect, showsThings, setView, provider-managed groups, ticksVersion,
     preference migrate, defineRegistry for apps, ManageDialog share/things, session.things, nearestOf.
167. Its `HarnessSession` (`session.make`, `session.hold`) is superseded by 230. Its marking-read and pins parts are
     superseded by 194, its `things.seeds` table by 195, its `things.approvals`
     table and the coding tools' gate rule by 199, its `nearestOf` by 201; its wire bound of 10,000 ids for a page's id
     set lost its last user with 206 (`keep` gone).
     DECIDED (main session, 2026-11-28, closing the tutorial's gaps; reversible; its family parts superseded by 184 and
     185): the target API (`target-api.md`)
     declares what the tutorial found missing, following main and Chord:
     - **Events:** a kind declares `events: { name: Schema }`; a tick gives an event like any member, one no tick gives
       reaches everyone let in. Served as main's canvas motion: a shared `local` per thing declares `event(Schema)`, its
       object makes `self.events<T>()` and calls `.emit(value)` (after the write committed); each caller's object hands
       out that reference's member. Page: `useEvents(member, listener)` (Chord's); worker: `member.on(listener, ctx)`.
     - **Icons:** a kind's or family member's `Icon` takes any React component; `/v1/web` adds `ComputerIcon`,
       `CloudIcon`, `KeyIcon`, `HowToVoteIcon`.
     - **Tool cards (Mario):** `CardCall` (so `ToolCall` and `NestedCall`) carries only `session`, the session
       workspace's id, so a card holds a live thing with `useThing(Kind, call.session, id)` without the tool repeating it
       in `details`; no conversation field (a card renders inside one conversation's transcript).
     - **`useThing` and `useWorkspace`** answer `{ kind: "loading" } | { kind: "denied" } | { kind: "ready", ref }`,
       like the lists (since ERNDL-1789: `unavailable { why }` and `failed { error }` in place of `denied`, the lists
       alike).
     - **Marking read from page code:** `useSessionRows`' ready answer carries `markRead(session, conversation,
       through, ctx)`, calling the held `SessionRows`' `markRead` with the rail's checks, so a third-party sidebar marks
       read as the coding rail does.
     - **Pins (Mario, option A):** pins are each app's own preference: the coding app's `coding.sidebar` gets
       `pinned: string[]` beside order and collapsed groups; a third-party sidebar keeps its own. `SessionRows` loses
       `pin`, the `pinned` list and `SessionRow.pinned` (and the sessions store its pins). Since Chord's params are flat,
       a new `SessionRowsOf { workspace, view }` holds the ids the page sets with `show({ sessions })` (no cap; the wire
       input bounded at 10,000), without `archived`/`since` filters, as paged `listOf` lists with `more`, in
       `SessionRows`' order and admission (`list` admitted by `lastActivity`, `shells` the rest by name; ids outside the
       subtree or without presence left out silently); `useSessionRowsOf(workspace, sessions)` calls `show` when the
       set changes (Mario: no 100 cap).
     - **Request answer type:** `RequestOutcome` (`/v1`), `{ kind: "made"; request; thing } | { kind: "declined";
       request; why? }`.
     - **Conversation keys:** `ConversationKey` (main's `str({ max: 20, pattern: "^[1-9][0-9]*$" })`) is Durable's
       `ConversationId` as decimal text; `conversationKey(id)` in `/v1` is the one helper; the main conversation is
       the agent thing's `main`, not a key (item 241).
     - **Target tables:** `things.things` gains `familyMember`, `version`, `config`; new `things.pending-makes`,
       `things.seeds`, `things.requests`, `things.approvals`, `things.secrets` (a vault reservation is a row with
       `reserved: true`), `things.preferences`; deletion keeps `things.pending` (since T1's polish a persisted job,
       `things.retire`, item 181).
     - **Following live state:** `againWhen(watchables, decides)` in `/v1/worker` builds a part's `again`: it calls
       `refresh` when one of the `decides` results changes (`===`), and answers the stop; no part writes its own.
     - **Session-scoped objects:** `HarnessSession.hold(Contract, params, ctx)` holds an object as the session's
       worker for the worker's life, once per contract and params, shared by parts (the login part's `SessionModels`);
       `WorkerRuntime` and `self.open` stay out of the parts' API. (Item 180 changes the lifetime: a plain reference
       for as long as `ctx` lasts.)
     - **`session.make`** answers `{ thing, held }` once the thing is in the published held list; tools never wait for
       the held list themselves. A make the agent couldn't hold is refused as an ordinary error (decision 168), so
       there is no `notHeld` answer.
     - **Agent author names:** `useNames().agent(session)` is the session's name for readers present in that session,
       else "an agent" (decision 96; was "an agent from another session"; `useAgentName(session)` since T1's polish,
       item 178; `useTargetNames` over the authors' sessions since ERNDL-1789).
     - **Reference items:** what no tutorial chapter teaches is marked *(reference)* in the doc's tables, nothing else
       changes.
     - **Still open, linked:** a remote machine's worker part ([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731)),
       family-wide view props (`FamilyMemberViewProps`, a design note for
       [ERNDL-1254 Workspace views and the View menu](https://linear.app/earendil/issue/ERNDL-1254)), the coding tools'
       gate rule ([ERNDL-1281 Approvals: gates before a tool runs](https://linear.app/earendil/issue/ERNDL-1281)),
       export and import ([ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238)),
       request claims and approval items ([ERNDL-1280 Inbox: requests (thing_request), agent questions and notices](https://linear.app/earendil/issue/ERNDL-1280)),
       per-person vaults ([ERNDL-1092 Settings: secrets](https://linear.app/earendil/issue/ERNDL-1092)).
168. DECIDED (Mario, 2026-11-28): **an agent may make only kinds that give agents at least one tick** (`for: "agents"`
     or `"all"`), part of the Make ceiling beside `makers`: reflected in `makes` (an agent's never lists such a kind)
     and checked at the make. So `session.make` always answers the held thing (`{ thing, held }`) or fails for an
     ordinary reason (Make lost meanwhile, the parent gone); decision 167's `notHeld`/`why` answer is withdrawn.
     (Amended by 170: no extra check that the agent would be let in on the new thing.)
169. Its family parts are superseded by 184 and 185, its session lists' end flags by 194.
     DECIDED (main session, 2026-11-28, tutorial review round 2;
     reversible):
     - **One end flag per session list:** `useSessionRows` and `useSessionRowsOf` answer
       `moreAfter: { list: boolean; shells: boolean }` instead of one `moreAfter`; a list's "more" button shows only when
       its own flag is set. Why: both hooks page two lists (`list`, `shells`), and one flag can't tell which has more, so
       a sidebar draws a dead "more names" button under the list that has none.
     - **A login's provider from its attempt:** the providers plugin's `adopt({ attempt, thing })` is bound to the person
       who started the attempt, usable once, and answers `{ provider, credential }`; each provider's login family member
       registers its server part with a `created` closing over its provider (`loginCreated("openai")`) that refuses an
       attempt whose provider differs. No `provider` field on `LoginServer`, no `familyMember.provider`. Why: a login
       needs its provider, and `FamilyMemberPart` can't pass a data field (it passes the family's functions and the
       config only).
     - **Reference marks and exports:** `useNames` loses *(reference)* (the tutorial teaches it); `/v1/worker` names
       `lazyStream`, which main already exports there (`apps/p3/src/api/v1/worker.ts`).
170. Its (c) is superseded by 195 (no seeds: people make a project's defaults). Its (b) is amended by 225 for
     instructions: one Read tick for people and agents alike, no Use, no `language`; skills' ticks stay as (b) says.
     DECIDED (Mario, 2026-11-28, approving the main session's recommendations):
     - **(a) No extra make check:** the check added to 168 (in the commit, that the agent would be let in on the new
       thing, else `forbidden`) is dropped, and 168 amended. Why: a thing just made has no grant rows, so no ✕ can apply
       to it; the ceiling (only kinds that give agents a tick) already guarantees `held`. A make stays refusable for
       ordinary reasons (Make lost meanwhile, the parent gone).
     - **(b) People read instructions and skills:** `InstructionsKind` and `SkillsKind` get a people tick `read` giving
       their members (instructions `text`, `language`; skills `skills`, `folder`), default grant Everyone here. Use (agents)
       gives the same members (instructions' Use is no longer a flag; skills' Use also gives the method `readSkill`), Edit
       gives them with `set` / `setFolder`. Why: with Edit only, people other than the maker and the owner weren't let in
       on the instructions that shape their agents. Skills' method `read` (main's name) is renamed `readSkill`; the tool
       stays `skills_read`. Why: with a people tick `read` that doesn't give a method `read`, the one name meant two
       things: the old member check and `granted.has("read")` asked for the method, the Who may column "Read" for
       the tick.
     - **(c) Project defaults:** projects keep seeding their own session defaults, prefilled from Coding's; a later change
       of Coding's model doesn't reach existing projects (as target §8 and §20 already say).
     - **(d) AffrescoUI's ideas** (generated `<kind>_<method>` tools, tool results as state diffs) are not part of this
       rework; parked under
       [ERNDL-1175 Map every Pi next feature onto the target API](https://linear.app/earendil/issue/ERNDL-1175).

## Kinds as Chord contracts (Mario and the main session, 2026-11-29)

172. Its family parts are superseded by 184 and 185, its `resolved` by 195.
     DECIDED (Mario, 2026-11-29, recorded in the main session's decision log, with the main session's answers): **a
     kind's ticks are part of its Chord contract.**
     - **Ticks in Chord:** Chord's remote contracts declare `ticks` (each a `label` and what it `gives`: members and
       other ticks), replacing Chord's grantable members and flags
       ([ERNDL-1304 Chord: ticks in remote contracts](https://linear.app/earendil/issue/ERNDL-1304)). A member some tick gives exists for a caller only
       if a granted tick gives it; a tick may give ticks (Chord takes the closure, cycles refused); a tick that gives
       nothing is granted by its own name. An admission grants ticks; `granted` is the ticks granted, their closure
       and the members they give, one set. 97's rule ("a tick without `gives` is a right of its own; ticks in
       `gives`") is now Chord's, and 95's flags declared on the kind are moot.
     - **One version:** a kind holds its Chord contract (`Kind.contract`; kind APIs take the kind, Chord APIs the
       contract), fingerprinted and versioned by its one `version`. `ticksVersion` and `migrateTicks` go (105
       superseded). A kind's next version is `Kind.evolve(editor, data?)`, the editor taking Chord's `evolve` edits,
       tick edits included (`addTick`, `removeTick`, `renameTick`, `changeTick`, `splitTick`); `data` overrides the
       things layer's own data. Grant rows record the version they were written at (112's `ticksVersion` column
       becomes `version`) and are read through Chord's `tickMapping(Kind.contract, version)`: renamed ticks under
       their new name, a split tick as each target, removed ones as nothing, a version the history lacks counted for
       nothing and reported. Whether a member is given is fixed over a history: a plain member becoming given starts
       a new history base, and rows written before it count for nothing (documented as is, D161 Q5: decide what each
       tick gives in version 1). The things layer reads ticks, labels and gives from the contract (`ticksOf`); `for`,
       default grants, makers, workspaces, stacking, input and `one` are its own data, read live from the registered
       kind.
     - **Files and sharing:** a kind lives in its plugin's `contract.ts` (main session, reversible), per-host pieces in
       `contract.<host>.ts(x)`. `/v1` promises every built-in kind (Mario: "all of them, we can remove later"), so other
       plugins import built-in kinds only from there; a third-party kind is a dependency of its importer, pinned to a
       version (`@acme/p3-polls/contract`), served at older versions through `accepts`: the provider computes an older
       version's granted set from the current grant (its ticks read back through the history), and the consumer expands
       nothing (D153 Q1). Chord's shared entries go ([ERNDL-1292 Chord: `<package>/kind` resolves to the loaded plugin
       across roots](https://linear.app/earendil/issue/ERNDL-1292) reversed in part by [ERNDL-1305 Chord: remove shared
       entries](https://linear.app/earendil/issue/ERNDL-1305)). Cost: a built-in kind re-exported by `/v1` is a base
       input, so editing its `contract.ts` needs a restart. (Built-in kinds through `/v1` and this cost are superseded
       by 245: a built-in's contract is its own entry point, bundled as a copy, and an edit of it is a reload.)
     - **Make naming:** `input` and `resolved` (was `create.input`, `create.resolved`), the hook `making` (was
       `created`), `makeThing` (was `createThing`), the page part `Make` with `MakeProps` and `FamilyMemberMake`,
       `Things.make`, the pending make's phase `making`; agent tools keep `<kind>_create` (149, model-facing English).
173. DECIDED (main session, 2026-11-29, D153 Q5, D161, D163; reversible): **a name is one member or one tick, never
     both, over a contract's whole history**, because one `granted` set holds both. Methods that collided are renamed
     and the ticks keep their names, as 170 did for skills' `readSkill`: the `Workspace` methods `linkThing`,
     `unlinkThing`, `hideThing`, `renameThing` (ticks Link, Hide, Rename) and `makeThing`, `requestThing` (given by the
     contract's internal ticks `make`, granted while `makes` is not empty, and `request`, everyone present but guests;
     neither is stored or shown in Who may, whose Make column stands for the `@make:` rows); polls' method
     `castVote` (tick Vote). The page's `makeIn` and the server's `makeThing(things, Kind, ...)` keep their names.
174. DECIDED (Mario, 2026-11-29, D129 in the p4 decision log, built in [ERNDL-1294 Chord: a base change answers restart
     needed with the files](https://linear.app/earendil/issue/ERNDL-1294); reverses 139's rebuild, 139's imports through
     `/v1` stand): **a base change answers "restart needed"; nothing is rebuilt or restarted live.** Any change of what
     a base read (the page's, the terminal's, the session workers', the server's own: the API's modules with every
     built-in kind's `contract.ts` they re-export (since 245: the API's modules and the things layer, no plugin's
     contract), the base files, Chord) makes the apply answer "restart needed" with
     the changed files (Chord's `Plugins.changedBase`; the kit's `restartNeeded`), every save completed before the apply
     counted; the server's restart applies it: workers resume through Durable, pages reload on the new base. Why
     (Mario): "if the server needs a restart in that case anyways, machinery to restart the pages and workers is kinda
     pointless". With it (ERNDL-1294): each apply runs discovery again over the plugin roots, so a plugin added to or
     removed from a root is loaded or dropped by that apply (main session, D191); a root is installed only when the app
     marks it (`installed`: a release's shipped plugins), and an installed root is never watched or read by an apply,
     changing only with an upgrade, which restarts (Mario, D210).

## The UI item: Super Admin, views, routes and the pane grid (Mario and the designer, 2026-11-29 and 30)

175. Its family parts are superseded by 184 and 185, its one home view by 189, the lists' `archived` filter by 206 (the
     archived fold its own list, `useArchived`), "no launcher; Super Admin is home" by 217 (home is the home app's
     launcher), and Super Admin itself by 232 (removed). DECIDED (Mario, 2026-11-29 and 30, his
     answers on the design; the designer's answers to the design's questions taken for him; the issues approved by three
     reviewers; the main session's on the archived lists):
     - **No launcher; Super Admin is home and Pi's view** (Mario: "don't think we need the launcher, just the super
       admin view. full tree on the left, whatever is selected on the right, itself a panel grid"): `/` shows the base's
       home view (`homeView`, Super Admin) over the person's topmost workspaces, for everyone; `things.pi` names the
       family-wide `things.admin` as its own view. Super Admin's right side is a pane grid of tabs, one per target,
       closed only by hand; it is also the developer's view (the owner's Plugins node, tab and chip over
       `control.plugins`, Mario).
     - **Nested grids** (Mario): an app view in a tab runs as it is, its own grid nested; no full-page button; the tree
       collapses. `PaneLayout` chooses its form by its own width (superseded by 188: by the viewport) and scopes drops
       to its own layout; each grid's layout is the person's, per device and host (Mario).
     - **Each view owns its piece of the address through its host** (Mario; hosting by piece, the designer): the base
       owns the front and `?view=`; `ViewRoute`, `RouteShape` (`opens` names the View menu's owner), `HostedView`,
       `useHostedRoute`, `useViewHost().openTarget` (named apart from Chord React's `useHost`). Addresses pin their
       view; closing a tab is no Back step (Mario); sheets are the one Back step without an address, owned by
       `useSheet`.
     - **The view order with named steps** (the designer): the address's view, the remembered choice (preferences),
       Opens with, the inherited app (only if the app shows this family member and every one between), its own view,
       Settings. Only Super Admin tabs resolve by it; an app's main area shows its registry entry's `Pane`; a
       `nests: false` view never runs inside a host.
     - **An app view is declared as data** (the reviewers): `app: "<viewId>"` on the family member;
       `Workspace.info.app` (`view`, `familyMember`, `workspace`, `highest`, `between`) from the index, the workspace
       itself included; an app decides which workspaces it shows through its own registry (Mario; its entries extend
       `AppEntry`), an `AppRegistry` its page facet serves with `composeAppEntries`, and its rail follows it; an app
       view's first segment is the base's, and the base checks it. The coding app's start is an empty state, its
       new-session form a sheet. App links name the app's own workspace for every reader (Mario: the hidden-names rule
       hides names, not ids).
     - **The things layer's reads and writes the UI needs:** `moveThing` in one commit (Mario), `unlinkThing`'s
       optional `expect` and its `removed`/`deleted` answer, `onlyHere` (Mario), `fixed` on every thing row,
       `useWorkspacePeople` (the reviewers), `useLocate`, the lists' `archived` filter without counts and one tagged
       `archived` shape (the main session; the archived property itself is [ERNDL-1246 p4: The workspace family and its
       members things.pi, things.plain, sessions.session](https://linear.app/earendil/issue/ERNDL-1246)'s item). A
       Super Admin tab is keyed by its target, its face and pieces its state. No counts anywhere a reader could learn of
       what they may not open; a denied target's name never reaches the DOM.
     - **Start in applies only to a page load at `/`** (the reviewers); the remembered choice and Start in are built
       with the preferences.
     - **Agent tools for showing things are not designed now** (Mario: "agent tools for opening shit is a separate
       issue not to be designed now"; [ERNDL-1314 p4: agent tools for showing things to people (design
       later)](https://linear.app/earendil/issue/ERNDL-1314)): grids are the person's only.
     The issues: [ERNDL-1254 p4: Workspace views, the View menu, routes and the pane
     grid](https://linear.app/earendil/issue/ERNDL-1254), [ERNDL-1271 p4: chrome reimplemented (shell, breadcrumb,
     switcher, View menu)](https://linear.app/earendil/issue/ERNDL-1271), [ERNDL-1274 p4: Super Admin: the tree and the
     pane grid](https://linear.app/earendil/issue/ERNDL-1274), [ERNDL-1311 p4: the generic Settings view and the things
     layer's page components](https://linear.app/earendil/issue/ERNDL-1311), [ERNDL-1312 p4: control.plugins: the
     owner's live view of plugins and Apply](https://linear.app/earendil/issue/ERNDL-1312), [ERNDL-1273 p4: people pages
     reimplemented (person and group views)](https://linear.app/earendil/issue/ERNDL-1273), [ERNDL-1275 p4: Coding app:
     the coding and project family members and the app view](https://linear.app/earendil/issue/ERNDL-1275) §1.3-1.5; the
     design page
     https://radius.earendil.com/artifact/01m8mankstfk3txxsta8x0175c.

## The things layer's core (ERNDL-1244, 2026-11-30)

171. SUPERSEDED by 184. DECIDED (main session for Mario, 2026-11-30): **families' registries are three shared registries, one per
     host** (`things.family-members.server`, `.worker`, `.page`), served by the things plugin, each a map by family, then
     family member name. A facet contributes a member's part with its host's helper
     (`thingFamilyMemberServer`, `thingFamilyMemberHarness`, `thingFamilyMemberPage`, each `(self, Member, part)`),
     through the setup-scoped collector, once per shared registry, and may bring members of several families (an ssh
     plugin: a machine and a login). No `.value` on a token (a registry has a value
     per host); a held thing carries its family member's worker part as `HeldThing.familyMemberPart`, and server code
     reads a family's members through `familyMembersOf(self, Kind)` (ERNDL-1245). Rejected: a registry per family
     served by the family's plugin (`serveFamily` in every family facet); the view as the shared token typed per family
     (a facet with two families refused).
176. Its family parts are superseded by 184 and 185. DECIDED (main session for Mario, 2026-11-30; built in ERNDL-1244):
     **the access index never patches access, and patches facts that decide no access by key.** Links, grants, switches,
     members and workspace lines are read again whole for a touched workspace. A thing's name and family member (with
     the member's declaration) live in the index's facts map, one entry per thing a loaded workspace links, shared by
     every workspace linking it and dropped with the last; a commit names the things whose facts changed, each is read
     once by key (not when a re-read of a workspace linking it brought them), and the watchers at or below a workspace
     linking it are asked. A link count is no answer's: `things.things.linkCount` is kept by the store in the same
     commit as every link, unlink and workspace clear for ERNDL-1248's lists, and neither read nor told by the index
     (T1's polish dropped it from the facts map). Why: `name` on every reference made a rename re-read every workspace
     showing the thing (6 reads, 114 ms to 1,000 holders); now one keyed read.
177. DECIDED (main session, 2026-11-30; amends 112 and the version rule of 172): **a tick row at a version the history
     lacks fails closed.** A given row counts for nothing; a withheld row withholds every tick of the kind from its
     party there; both are reported once per row. Rejected: both count for nothing (a code downgrade or a new history
     base would lift a ✕).
178. DECIDED (main session, 2026-11-30, with b1244's builder decisions; reversible): `linkThing` checks Link in a
     workspace above where the thing is linked (one keyed read of the link per workspace above) and that it is available
     here (not main's "Link wherever it is linked"); the owner's answers are made per thing (each carries its name);
     `Workspace.makeGroup` makes a workspace-managed group, a `people`-managed group is changed by owners only until
     manager edits are designed; the owner's picker reads every person and group; sign-ins are read by key for each
     request, in the transaction that writes what the check makes due (its last use at most once a minute, or its end:
     concurrent uses write once; first kept in memory by id: T1's polish dropped the mirror); the owner provider's route
     sits under `/_p4/sign-in/owner/`; an agent is named by `useAgentName(session)`, a plain hold of the session's
     `Workspace` (first a page cache of holds behind `useNames().agent`; since ERNDL-1789 by `useTargetNames` over the
     authors' sessions, one hold for a view); an admission builds its decision as it is,
     with no cache per answer (Chord reads an equal decision as equal and rebuilds nothing; the cost, measured in
     performance.md, is a new decision per holder on a rare event such as a member's uninstall); main's list probes,
     `@open`, settings and `ticksVersion` are not carried; `Group.members` lists one row per source that put a person
     in; a group's presence is a view of the access index widened to `Group`'s whole admission (`GroupAccess`: change,
     see or nothing), which looks for the group's presence only where its lines and the caller's meet (the picker
     check's rule: keyed reads of the lines, never the caller's whole region); `Group.info` is the group's row as its
     admission read it (a group's name and manager never change; amended by 260: the name changes, read live), so a
     group removed while held denies and fails nothing; the sign-in plugin's link check judges a link by the token it carries (a token of its own shape whose
     sign-in is gone closes it; another authenticator's, a test server's, are left alone), so a reload between a link's
     authentication and its open changes nothing; `SignIns.urlToken({ signIn, path })` is asked by the server code
     serving the person, which names its caller's sign-in (`SignIns` is a local contract: a call to it has no signed-in
     caller); `SignInFlow.identify` maps an identity to a person the provider already knows (the owner link's: the
     machine owner's identity must exist before `complete({ makes: "none" })`; rejected: `complete` taking a known
     person, a second path through it), at the cost of one identity row written per owner sign-in; `complete` takes the
     sign-in's `label` and `kind` (browser or device), which the provider knows and `/me` lists; the sign-in plugin's
     idle routine ends sign-ins unused for 400 days, following the earliest with a live query, also those already due
     when the plugin starts (their links closed: a reload keeps the base's).

## Families' consumers (ERNDL-1245, 2026-11-30)

179. SUPERSEDED by 184 and 185. DECIDED (main session for Mario, 2026-11-30; the rows' plugin and default ticks with Mario's answers for the add
     dialog; reversible): **what uses a family's members.**
     - **Make per family member** (`@make:<kind>/<member>`, a member's `makers` capping it, an uninstalled member never
       offered) is built with `makes` (ERNDL-1246), not here: there is no `makes` to cap before it.
     - **A removed member's things** keep `implement` running for their holders with `familyMember: undefined` (the
       family shows a status); none of the member's code runs: its make is refused, a deleted thing's `deleted` hooks
       (the member's and the family's) wait whole until a member that reads the thing's declaration registers (its
       delete's run waits: a downgrade's older code, or another plugin's declaration, never clears what this one
       made). Rejected: denying the holders while it is out. A family's `one` thing waits, unreported, for its member;
       its make's failure is reported once per registration of the kind (its hooks' contribution, made anew whenever a
       facet registers the kind: its declaration alone stays the same across a reload of its facet) and of the member,
       and an attempt failing while either changed is made again with the new ones (rejected: one report per kind's
       declaration, which an absent member, or a reload with the same declaration, used up). Its `workspaceGone` follows
       the rule for kinds (the hooks registered when a workspace goes run); remembering gone workspaces for every member
       ever seen would grow without bound.
     - **Config** is a reserved field of a member's make input: its schema is the member's `config` itself, required,
       in an input that is an object schema (a union could carry a `config` the rule can't pin, so the declaration
       refuses it); without it a thing starts with `{}`, which the member's schema must accept (else the server reports
       the member and doesn't install it); a present `null` is stored as `null`. The first config is checked against
       the schema before any `making`. `writeConfig` is checked in the store's write against the member registered
       then (installed, the stored config one its code reads, the schema accepting it): a check made before the write
       could pass for code that changed while the write queued, and a downgrade's write would overwrite a newer config.
       Rejected: config passed beside the input.
     - **One plugin serves a member name**, as one serves a kind: `thingFamilyMemberServer(host, Member, part)` serves
       an object of its own per member (`<family>.<member>.member`), so a second plugin serving a member of a name
       another serves fails to load, its error naming the member and the plugin serving it, and the first keeps
       working. Rejected: the registries' "first by plugin name wins" for members (a plugin loaded later with an earlier
       name would take another plugin's members and their things).
     - **A member's identity is its name, version and declaration:** the declaration's fingerprint (Chord's normal-form
       hash of its config schema) is recorded with each thing beside its version, as Chord matches a contract by name,
       version and fingerprint. Declarations of a name at one version with other config schemas are two members (one
       plugin's code edited in place, or another plugin installing the name once the first is gone): a thing written
       under the other declaration counts as not installed (as a newer version does), its config never handed to code
       that reads it otherwise; `get(Member)` finds only a member of the token's declaration; an equal declaration from
       another plugin is the same member. So a config schema changes
       only with the member's version: changed in place it fails closed. Options were also: recording the declaring
       plugin with the thing (breaks a plugin renamed or moved with the same code), and requiring every plugin reusing a
       name to keep one schema and migration contract, unchecked (breaks silently); both rejected. The fingerprint
       covers the config schema alone, not the make input: with the input, an optional make field added at the same
       version made every existing thing unavailable, and members without a config (workspace members) were checked
       for nothing; they and `defineThing` kinds record none. A stale make input is refused by the server's own check
       of it. Workers and pages match it too: a host uses a member's part only of the server's declaration (the same
       version and fingerprint), so in a rollout across hosts the code before gives no part, not a stale one.
     - **A config across versions:** a member declares `migrate(old, from)` with its config's first change of meaning
       (as a preference does); an older config reads through it, a newer one (a downgrade), or one of its version under
       another declaration, fails closed: the thing counts as not installed, reported where a holder's admission finds
       it, once per thing and declaration across holders, forgotten at the thing's deletion. Rejected: reporting from
       the workspace reads (a downgrade under a holder reads no workspace) and a new member name per schema change. A
       worker's or page's part follows it per thing: the holding passes the thing's answer (its member's version and
       fingerprint), and a thing the installed member can't read has no part.
     - **Server code outside `implement`** binds a thing's member through `familyMembersOf`'s rows (`part(thing)`, each
       call reading the thing's config by key); `get(Member)`, by the member's token, finds only that member of the
       family with the token's declaration. No row hands out a member's part unbound: an unbound `server` part with the
       config passed by the caller was planned for a login's sign-in start, and dropped once each credential flow
       carries its own provider (nothing else called it). `get` and `all` read the registry at each call (their rows
       hold functions, which no Chord derive carries; a part is read at each use, as Chord's registry entries are, so a
       same-version reload of a member needs no notice); `installed` is the JSON derive of the same registry value, rows
       without parts, which a consumer follows to start and stop its work per member (a login's catalog loop). Rejected:
       a native change source firing on every part replacement (the read-at-use rule covers it). Rows carry the member's
       plugin and own default ticks (the add dialog groups by the first and previews the second); server rows carry no
       `installed` field (every one is), page rows do.
     - **Installedness is the admission's:** a family's thing is admitted with its member installed or not, read from
       the server's registry beside the caller's answer (which carries the thing's family member and the member's
       declaration its config was written under); an unchanged installedness is an equal decision. So only an install or
       an uninstall re-admits a member's holders; the member's own reload re-admits nobody, its bound part calling the
       code registered at each call. Rejected: the access index computing it (every loaded workspace read again on any
       registry change).
     - **Pages and workers follow the server:** their registries keep every plugin's part of a member, and a host uses
       the part of the plugin the server installed the member from (`ThingKindsView` carries the server's members),
       so a host's own first-by-plugin choice never differs from the server's.
     - **A family's server functions** answer a promise and take a context last, with nothing after it (checked in
       `defineThingFamily`'s types): the binding reads the thing's config with that context. It binds them by name
       wherever the part defines them (its own properties, a class's method, or a getter answering one, read only at a
       call), the part as `this`.


## The harness core (ERNDL-1265, 2026-11-30)

180. Its `HarnessSession` (`session.make`, `session.things`, `session.hold`) is superseded by 230. DECIDED (Mario and
     the main session, 2026-11-30; built in ERNDL-1265): **the harness on a session's worker.**
     - **Its inputs are registries it declares:** `HeldThings` (what the agent holds) and `SessionSettings` (what the
       session's people and agents chose), both base-internal and contributed by the sessions plugin, so the harness
       core lands before the agent thing and never reads `SessionFacts`; tests give both as fixtures. The worker's
       reporter (run states, conversations, newest answers, the earliest sleep) is the sessions plugin's. The worker
       counts busy while a task can run and while its current deadline publication is not acknowledged by the server
       (an acknowledgement counts for its own publication only), so an idle stop never strands a sleep. Amended by 196
       (with ERNDL-1250): the worker counts busy while a task can run or a sleep is armed, its own timer waking the
       sleep; the server's acknowledgement no longer counts.
     - **One Durable registry, kept in place:** the harness's own extensions and the always-installed ones
       (`HarnessPlugins`) installed at open, each kind's extension under the kind's name, replaced in place, a new kind
       appended, never reordered; one owner per name, departures before arrivals; a refused install leaves its kind
       out, reported. A part's effect runs once per part function, after its extension is installed and before work
       resumes; its new tasks wait for it. Amended by 210 (with ERNDL-1360): image fitting moves back to the end
       whenever an extension is appended, and a kind's part gives hooks while a thing of the kind is held.
     - **Readiness:** a resume and a submit wait, within one bound of 10 s, for the holding's first value applied,
       every give's `ready` and running effect, and the settings applied; past the bound they go on, reported. A
       give's `ready` is called once, in a context that ends with the give, and every caller's wait is its own (a
       caller that leaves keeps nothing waiting).
     - **Settings:** the row is the desired state and Durable's agents the applied one. Each follow (on a change of
       the settings or of the composed models, one at a time) makes the agents match in one commit: it reads each
       walked conversation's record and agent, configures an own model only once the composed models offer it, an own
       compaction as given (`null` clears, absent leaves an inherited one), the session's model into a root without
       one; a new top-level conversation is made with the session's model as it is then (one the models lack waits in
       memory). The commit ends by checking that the settings and models it started from are still the latest, else it
       is discarded and the next follow reconciles from what Durable holds. Durable doesn't wait for a model it doesn't
       know (a run ends `no_model`), which is why nothing is configured before it is offered. Rejected: resolving the
       model at each submit (Mario: settings are decoupled from submit), stored start intents, a diff against the last
       row followed (a pass stopped part-way left it untrue).
     - **`session.hold`** is a plain reference held as the session's worker while the context it is given lasts (a
       give's `ready` context, or an `effect` context), and until the harness closes; Chord shares one wire hold among
       a host's references to one object, so the harness keeps no cache. A tool's one-call objects go through
       `chord(fn, context)`. This changes the API rework's "held once per contract and params for the worker's life".
     - **Run settings:** `HarnessSettings`, each top-level field from the first contribution by plugin name that sets
       it, a second reported, an object field never merged across plugins; read at each use.
     - **Images:** the worker has one image processor (`WorkerRuntime.images`), and the harness fits every tool
       result's image to the conversation model's limits before it is stored (Durable's `fit-images`, after the
       always-installed extensions).
     - **Testing a part in the real harness:** `test/harness-world.ts` for the built-in plugins (stand-ins);
       a plugin's part with an agent: `testHarness` in `/v1/testing`
       ([ERNDL-1331 p4: testHarness in /v1/testing for third-party plugins' harness parts](https://linear.app/earendil/issue/ERNDL-1331)).

## T1's polish (ERNDL-1244, 2026-12-01)

181. Its family parts are superseded by 184 and 185. DECIDED (main session, 2026-12-01, T1's polish; the dup sweep, the
     restart rule with Mario): **what is due after a commit is a persisted Chord job of the things store, not a table of
     its own.** A removed thing's delete (`things.retire`), a cut workspace's removal (`things.remove`), the telling of
     a cleared workspace's kinds (`things.gone`) and a removed person's sign-outs (`things.sign-out`) are started in the
     commit that makes them due (`tx.start`; the first three keyed by the thing or the workspace, one run each; a
     sign-out unkeyed, one run per commit that removed persons), persisted with `resume: "rerun"` (the work is safe to
     repeat). A run waits for what it needs with `until` (a plugin serving the kind with a member that reads the thing's
     declaration; some plugin's step in `PersonsRemoved`), looks each hook up as it calls it (a plugin reloaded during the one
     before is called on its new code, one gone is skipped), retries what throws with backoff (1 s doubling to 60 s,
     without end, its attempts and last error in the run's state), and is never given up: Chord ends a run cut off by
     five crashes in a row (`restart_limit`, across process starts, since a crash kills the process), and its finish
     starts it again carrying the incarnation of the process the finish ran in; in that process the run waits for new
     code (another registration of the kind's hooks or family member, or of the cleanup of an owner holding a record of
     the thing, for a retirement; of any hooks for a telling; another `PersonsRemoved` contributor or step; each
     compared by value;
     the removal, the store's own code, for the next process), and a later process start retries it at once (possibly
     new code), so a hook still broken crashes at most five times per process start, each reported. A kind's
     registration is compared by its contribution's value: a registry composes new entries for every kind when one
     plugin changes, which is no new code for the others; a telling's wait (any kind's hooks) compares every name and
     value, since a registry also composes a new table for a contributor that shows nothing new (a family member it
     refuses, the same hook object again). A run let through records it in its state (`passed`), so its rerun after a
     reload of the things plugin doesn't wait again. The shared pieces are `jobs.ts`'s (`chainOnRestartLimit`, the
     finish of every job; `passCrashGate`; `retrying`; `untilRegistrationChange`, `untilAnyRegistrationChange`,
     `untilRegistered`), and the pending makes use them too: a make's `made` is the job `things.made` (`rerun`, started
     in the make's commit, waiting for hooks that read the thing's declaration and for code that reads its stored input,
     aborted by the thing's removal), and a make between its first write and its commit is `things.making` (`abandon`:
     its finish starts `things.retire` in its own transaction for every part with a `making` hook unless the thing
     committed); the table `things.pending-makes` goes. Rejected: hand-made runners (a table, a map of what runs, a
     backoff loop and a re-read at every start and hooks change), whose routine kept a store attempt serving through a
     reload; restarting a chained run at once (a crash loop); a persisted identity of code (no object can read one);
     comparing a kind's registry entry (another kind's reload would release its crashed run).
182. DECIDED (Mario, 2026-12-01, by voice; built in T1's polish): **a person's or an agent's acts by hand are no one's
     to take back, and a source's persons stay only for what others gave them.** `Source` gains `{ kind: "manual" }`: a
     put-in, a member added or a group made by a person or a session's agent records it (as ERNDL-1247's cells set by
     hand), so removing a person removes only what names them (their memberships, tick rows given to or withheld from
     them, switches about them, their sign-ins) and what they did for others stays; a setup agent manages people for the
     workspace's people, so deleting its session takes no one out. `madeBy` keeps the person or agent, as history. A
     cleanup (`deleteEverythingFrom`) takes only an automated source (a thing, a sign-in provider, a plugin), by its
     type. A person such a source made survives its removal only if someone else gave them something: put in somewhere,
     a membership in another group, a tick row naming them. The rows about them they wrote themselves (a maker's own
     rows, sourced as them) keep no one and go with them; the things they made stay, with `madeBy`. A row by hand counts
     as given, whoever did it: `manual` records no doer, and a person a source made can give themselves something only
     with Manage people, which someone else gave them, so they would stay anyway (a doer is ERNDL-706's to add if person
     removal needs it). Why: a share's guest who wrote one note became a permanent person with a live sign-in; and
     removing Mario's wife must not drop the kids she put into Family. Rejected: the acting person as the rows' source
     (their own removal or a cleanup by it would take back what they did for others).
183. Its family parts are superseded by 184 and 185, its `resolved` by 195, its `session.make` over `makeAsAgent` by 230
     (`makeAsAgents`). Amended on ERNDL-1379's branch: archived
     means unreadable until restored, through `archiveWorkspace` (with `removeWorkspace`, a workspace's own methods).
     DECIDED (main session with Mario's direction on archiving,
     2026-11-30 to 2026-12-01; built in ERNDL-1246): **the workspace family's makes, moving and archiving.**
     - **`makes` is computed in the access index,** on the caller's own answer for a workspace, from the Make rows and
       one make catalog per generation of the kinds and family members (installed in the index's queue like kinds; the
       views are asked again only when what the catalog says changed, field by field). `familyMembers` is `"all"` when
       every installed member of the kind is offered (a `defineThing` kind always), else the sorted list. The internal
       tick `make` (giving `makeThing`) is granted while `makes` offers anything. The agents' ceiling of 168 lives there
       too. Rejected: the answer carrying raw Make rows for the admission and the object each to derive `makes` (two
       computations per change).
     - **A make is checked twice:** for a caller over the wire, `makes` offers the pair before anything is written or
       prepared, and again in the commit; for every caller, the commit checks the kind's hooks and the family member's
       registration are the ones the make started with (a reload, uninstall or reinstall of their plugin refuses it;
       another plugin's reload doesn't: compared by the contributions), the parent and every workspace above it stand,
       and the tree's structural rules (a leaf holds no workspaces, `madeIn`, `things.pi` never made, one `stacking:
       "nearest"` thing per workspace). `makers` and Make ticks bind wire callers only; the structural rules bind server
       code too.
     - **Cleanup after `making`:** a throw or a refused commit runs the `deleted` of the parts whose `making` started
       (as before); a crash or a stop of the store during `making` runs the `deleted` of every part with a `making`
       hook, which is safe to repeat. Rejected: a write per part before each `making`, on every make. The two phases are
       the jobs `things.making` and `things.made` (181), each started only when a part has the hook, so a plain
       workspace starts none.
     - **A pending make's stored input meets new code as stored:** `made` runs only on code whose `resolved` (else
       `input`) accepts it; otherwise it waits, reported, for code that can. No input adapter: an upgrade keeps
       `resolved` accepting what pending makes stored. A member that declares `resolved` and gets no input from `making`
       is refused unless the input fits it.
     - **Archived is a workspace property** (amending 152's tick list: the agent thing's Archive tick goes), set by
       `archiveWorkspace` on the parent behind Link (a workspace's own methods: `removeWorkspace`, `archiveWorkspace`,
       `renameWorkspace`, `setWorkspaceView`, the last two for a live workspace only; `linkThing`, `unlinkThing`,
       `moveThing`, `renameThing` and `setView` take things only: a workspace is no thing, and moving a workspace is its
       own method, 202). Amended with ERNDL-1379 (Mario, 2026-12-02: "unreadable until restored sounds fine"):
       **archived means unreadable until restored.** Archiving is one commit that sets one value, unique per archive, on
       every live row of the subtree (lines, links, members, switches, ticks, the rows naming its sessions' agents
       elsewhere, the things no live link keeps, the marks on all of these); the World's caches keep only live rows, so
       the archive takes them out of memory and every holder at or below is denied, a new hold refused as for no
       workspace. Restore, through the nearest live workspace above, brings back exactly what that archive took, and
       each archived workspace between with what is at it (not their other children); one commit each, no job and no
       half state. The archived children and roots lists read the store: a source of the visible archived children,
       recomputed by three statements and judged by the same access rules, while the fold is open, read again only after
       an archive, a restore or the removal of an archived workspace that changes it (the only writes of archived rows a
       caller makes, so the caches never need to tell one) and when who is present above it changes. A row's stamp is
       the archive that holds it out: a row about a session's agent sits in a workspace too, and restoring one of the
       two while the other stays archived gives it the other's value. Marks follow their row, also a thing's archived
       with its last live links. `Things.archivedOf` answers a boolean by two keyed reads and has no bound of its own
       (server code only; a wire caller is bounded at its own method). Rejected: archived readable as before through a
       second access path over archived rows (a second residency, ERNDL-1355's, rejected before); the earlier mark that
       decided no access (it kept every archived row in memory for good); a tick on the workspace itself; a per-row mark
       from the session family member.
     - **`moveThing`** is one commit on the destination's `Workspace`: Link at both ends, the caller let in on the thing
       at `from`, the thing not hidden on the way when `from` is above (a sideways move has no way down to hide it on),
       not linked here already, the nearest-stacking rule; a workspace is moved by its own method (202). Rejected:
       refusing sideways moves.
     - **`session.make`** is `makeAsAgent` over the session's `Workspace` held as its worker, answering once the
       published held list has the new thing; `HarnessSession.makes` and `make`, and notes' `notes_create` built on
       them, come after the holding (ERNDL-1250), with ERNDL-1419 (planned).

## Interfaces replace families; workspaces leave the things table (ERNDL-1346, 2026-12-01)

184. DECIDED (Mario, 2026-12-01, with the main session and the builders; supersedes 117's thing families, 171, 179 and
     167's family parts; amends 61): **interfaces replace families.** A family put one kind's contract over members that
     other plugins contributed as data plus parts per host, with their config stored by the things layer: a member had
     no contract, store, ticks or versions of its own, and every family feature (config, `migrate`, member versions and
     fingerprints, three shared registries, `familyMembersOf`) rebuilt what a kind already has. Now:
     - **An interface** (`defineInterface`) is a contract many kinds implement: members, ticks with labels and
       audiences, default ticks; data, never served. Its owner registers it (`thingInterface`, one plugin, its object
       `<name>.kind`); its identity is name, version and a fingerprint of the members and ticks with each tick's
       audience. Copies (each importer bundles one) are compared by identity.
     - **A kind implements one interface, merged** (`defineThing(name, { implements, ... })`): the interface's members
       and ticks join the kind's contract; inherited names are reserved; two tick rules only (a plain interface member
       stays plain; a kind adds no members of its own to an interface tick); a kind's own edits never touch the
       interface's part. Everything else is an ordinary kind: its own store (its data, which its Settings view shows
       some or all of), views, part, Make and ticks. Rejected: a facade object over the kinds (a second admission and
       forwarding), and a strict split where kind ticks give only kind members (it forbade Edit including Use).
     - **Holding through the interface** (`thingAs`; the worker's holding; the page's hook went with ERNDL-1789,
       unused) takes the kind from an authority, selects the newest version the server binds that implements exactly the requested identity,
       and holds the real object at that version: no cast, no waiting on a mismatch, a `PluginError` naming the party
       to update (`not_on_this_host`, `uninstalled`, `interface_version`, `interface_mismatch`).
     - **Versioning is the kinds' own:** each interface step (`evolveInterface`) carries Chord `accepts` mappings for
       the step, composed into each implementing kind's `accepts` per older version; a kind moves to the next interface
       version in its `evolve`. Only removing an interface method is interface-specific: a step may supply a shared
       replacement itself; where it leaves the method unmapped, each implementing kind supplies the replacement for
       older holders, checked when the kind's plugin loads. A shared replacement gets the object's current members and
       nothing maps them down, so it reads only members later versions keep unchanged for as long as it is served.
       `"refuse"`, version stability and old-version holds are general versioning, as for every kind. Interface ticks
       are chosen carefully before publishing: a later rename or split means kind ticks including the tick are updated
       by their authors (or callers use the new name with `withTicks`).
     - **Interface-wide consumers:** one worker part over every implementing kind's things, per plugin and interface,
       all applied; the add dialog's group heading from the owner only; interface-wide views from any plugin; native
       server code through the owner's domain registry keyed by kind (`MachineHosts`). Lists and their filters take one
       field, `of`, holding a kind or an interface (kinds and interfaces are tagged declarations).
     - **Make:** `@make:<interface>` covers every kind implementing it, kinds installed later included (intended;
       rejected: exact kinds only, a grant per kind again for every new machine plugin).
     - **What a kind implements is its current declaration** (the kinds registry), never stored per thing or link; no
       check defends against a kind changing its interface beyond the hold-time identity check (no real plugin does).
       "Things implementing X here" filters by the kinds implementing X over the kind index.
     - **An uninstalled kind's things** drop out of interface lists (they can't be used) and stay as unavailable rows
       in plain lists. Their answers stay exact: the store records each kind's ticks with their audiences (and what
       each gives, the guests' defaults, the stacking, and the tick history: what each older version's ticks became,
       so a row of an older version reads in today's names and one of an unrecorded version fails closed, as 177 reads
       such rows) beside its summary's form at every registration and answers an uninstalled kind's things by the last
       record (rejected: counting every stored given row whatever its tick, which
       hands agents a people-only tick through Everyone; dropping such things from plain lists, which reverses this
       decision).
     - 61 amended: the add dialog groups kinds by interface (the owner's heading), then by plugin.

185. Its `resolved?` is superseded by 195.
     DECIDED (Mario, 2026-12-01: "why did we put workspaces on the things table?"): **workspaces leave
     `things.things`; workspace kinds.** Workspaces are no things in the object model, and decision 59's reuse (views,
     Settings, rename, ticks) comes from `Target` dispatch, not from sharing a row. A workspace's line in
     `things.workspaces` holds its workspace kind, name, view and maker; `defineWorkspace(name, { leaf, agent?, makers,
     madeIn?, input, resolved?, defaultTicks?, showsPeople?, showsThings?, app? })` declares a workspace kind (no
     version: nothing versions its data), `workspaceServer` its hooks, `workspacePage` its look and make step. One
     contract, `Workspace`, for every workspace; verbs `makeThing` (thing kinds) and `makeWorkspace` (workspace kinds).
     A workspace kind's custom state lives in fixed things inside it, like the session's agent thing (members on the
     workspace object itself stay possible later). Thing kinds, workspace kinds and interfaces share one name space
     (each serves `<name>.kind`, refused twice at load), one Make name space and `makes` list, and one hooks registry
     (`KindHooks`, `things.kind-hooks`); otherwise they are separate. Rejected: a workspace row in `things.things` with
     a variant field, either in `kind` (bending it) or beside it (a second axis); `Workspace` as an interface with a
     contract per workspace kind (every holder would resolve a kind first).

186. DECIDED (main session, 2026-12-01; plan of the presence, people and tick rules item, Mario's 147, 163 and 182
     applied; its review round 1): **one cell is its manual row; invites and the Guests group.** Its Guests group part
     ("never rows of its own", the store refusing a row naming it) and its redemption refusals are amended by 220 and
     221.
     - **A cell write sets the manual source's row only** (`Workspace.setTick`): the cell's rows of other sources (the
       maker's, a kind's defaults, a share's later) stay and count as routes, so a ✕ beside a maker's ✓ withholds and
       clearing it gives again. Who clicked is not stored (`manual`, item 182); no cleanup takes the row back. Rejected:
       a write replacing every source's rows of the cell (main's; its "none" erased a kind's default for good).
     - **The store refuses, in the write:** a management tick given to the Agents row (withholding it there stays: a
       veto); an owner's Manage ticks withheld; any row naming a workspace's Guests group; a workspace-managed group put
       in or named by a row outside its subtree (162).
     - **Guests are a workspace's own Guests group** (an outside group the workspace manages, made at its first guest),
       its ticks each kind's `guests` ticks capped per tick by Everyone here, never rows of its own; shares and their
       levels (98, 100, 103) come later with their own item.
     - **An invite redeems first, then signs in:** the redemption makes the new person and puts them in in one commit
       (checked again: the maker's Manage people, the group's manager and subtree, expiry), then the sign-in plugin's
       `invite` provider issues the sign-in, then the link is spent; a one-use link stays marked with its new person
       until then, so a failed sign-in spends nothing, and of two completions racing only the one that spends the link
       keeps its sign-in (the other's is revoked, as is one whose spend fails). Rejected: making the person through the
       sign-in flow first (a redemption refused afterwards left a person in no workspace). A person's or an agent's
       invite writes by hand (182); an automated source's writes are its own, taken back by its cleanup with the links
       it made; a removed person's links go with them.
     - **A redemption does all the link says or nothing:** a guest link is refused while the Guests group is taken out
       of its workspace (its manager took every guest out; putting it back would bring them all back); a link whose
       group is gone is refused, and a group's removal takes the links naming it. Rejected: putting the Guests group
       back on the next redemption; a link quietly losing its group.
     - **Accepted residuals (documented, not built):** a several-use link marks no one, so a redemption whose sign-in
       failed leaves its person without one and a retry is a new person (several uses make distinct people by design); a
       several-use link can't be revoked before it expires (at most 90 days); a browser signed in as a person and lured
       to a link is put in as themself (a link always comes from someone with Manage people there).
187. DECIDED (Mario, 2026-11-30, with the code-mode item, ERNDL-1252): **a tool behind code mode declares what
     scripts get back.** A kind part's tool that is not `direct` must declare `structuredOutputSchema` and return
     `structuredOutput`, and `HarnessTool`'s type refuses one without; a script always gets a value, never JSON text to
     parse. A tool with no real output schema (an MCP server's tool, a skill's text) declares `str()` and returns its
     text as `structuredOutput` on success; an error result leaves it out, so the script's call rejects with the
     result's text. A direct tool may leave it out (the model reads its `output`). Rejected: a guide's rule only, which
     a part could forget.

## The page's forms by the viewport (ERNDL-1311, ERNDL-1254, 2026-12-02)

188. DECIDED (Mario, 2026-12-02: "why do we need any measuring code at all"; supersedes the nested-grids item's "by
     its own width" and target §18's "below 48rem of its own container"): **the page's phone and desktop forms are the
     viewport's, nothing is measured.** Problem: the Settings view, Who may and the pane grid took their form from their
     own container's width, which needs measuring; until a `ResizeObserver` reported they guessed, so a phone's
     Settings view opened every section for a moment and their effects held their lists, and the pane grid mounted its
     splits before its chips. Each fix of the guess (a measure as the element attaches, before the first paint; no
     layout box under a hidden host; a reveal into a box of no size) found another edge in review. Options: keep
     measuring with those cases handled (and the next ones), or the viewport, as the chrome and the sheets already did.
     Taken: the viewport, `useNarrowViewport()` of `/v1/web` (`matchMedia("(width < 48rem)")`, known before the first
     render), for the chrome, the sheets, the things layer's components and the pane grid alike. The cost: a narrow
     pane on a desktop (a Settings view in a 300 px tab) shows the desktop form; where only a look should follow its
     pane, a CSS container query reflows it, each pane's body being the query container of the view in it. While its
     owner stays mounted, an open sheet follows the viewport as drawer or modal until it closes, so its history entry
     is never hidden; an owner the new form replaces (Who may's cards turning into the table) unmounts and takes its
     sheet and entry with it.

## Home's views (ERNDL-1254's polish, 2026-12-02)

189. DECIDED (Mario, 2026-12-02: "how can i have a different default, like i can for workspaces?"; his example, Max's
     app switcher as a home view; amends 175's "Super Admin is home"): **home takes several views, chosen as a
     workspace's are.** `homeView(self, { view, title, View, route? })` registers any number, one per id (a second of an
     id is reported, the first by plugin name keeps it); Super Admin is one. `/` shows the first match of home's order:
     a valid `?view=`, the person's remembered choice (with preferences), the install's default, the first home view by
     plugin name; an id no home view has is skipped; with none registered, "nothing to show yet". It is decided by the
     same order code as a workspace's (`useViewOrder` with the owner `{ kind: "home" }`), and home addresses pin their
     view as every address does (`/` becomes `/?view=things.admin`), so a copied home link opens the same view for a
     reader whose default is another. The install's default is an owner's setting for everyone: one row of the things
     store (`things.home`), read by every person through `HomeDefault` (`/v1`), its `setView` given by the tick `set` to
     owners only; an owner sets it from home's View menu ("Use as home for everyone"). Home's View menu lists the home
     views (no Settings: home has none), once home shows one. A link made for one home view names it (Super Admin's tab
     keys and its Plugins address carry `?view=things.admin`): under another default the other view would parse the
     piece. On a phone a View sheet asked for closes when the page's view changes in place (a home view uninstalled
     while it shows), open or still opening: what it offered was that view's. Rejected: one home view plus Start in;
     leaving home addresses unpinned (a copied piece would reach another reader's view, which parses it as its own); the
     default as a column on every workspace line (used on Pi's only, and people not present in Pi never hold its
     `Workspace`); setting it in Pi's Settings or on `/me` (home's View menu is where home views are chosen); closing
     only a View sheet left empty (whether a view fills its This tab is known only a commit or more after it shows: a
     newly mounted component token renders nothing until its registry read answers).

## An editing tick gives the reading one (2026-12-02)

190. DECIDED (Mario, 2026-12-02: "read/write ticks, bit weird that i can have write without read ... shouldn't [write
     give read]?"): **an editing tick gives the reading one.** A kind with a reading and an editing tick lists the
     reading tick in the editing one's `gives`, so nobody changes what they can't see: notes'
     `write: { gives: ["read", "add", "edit", "remove", "setOrder"] }`; instructions', skills' and session defaults'
     Edit give their Read; the agent thing's Send and Stop give Read. Writing without reading (a drop box) is a tick of
     its own (`drop: { gives: ["add"] }`), never Write with Read withheld: a ✕ withholds a tick on its own row only, so
     with Write given, ✕ on Read leaves Read in effect ("given by Write"). Defaults keep the reading tick beside the
     editing one where withholding the editing tick should leave a reader. Ticks that change plain state or manage (the
     agent thing's Configure and Archive) are not editing ticks of what Read shows and give no Read: the agents' default
     Configure must not open every session's transcripts to them (amended by 209: Configure gives Read, as at a session
     the Agents party is its own agents only). Rejected: listing Read's members again under Write
     (two lists that drift); leaving Write without Read possible (a writer adding notes they can't see).

191. DECIDED (Mario, 2026-12-02, with item 190): **the agent thing's Model & location tick is Configure,
     `configure`; every message is Send.** `configure` (label "Configure", a verb as every tick's; "Settings" would
     read as the Settings view; for people and agents) gives the methods that choose the session's settings
     (`setModel`, `moveLocation`), never Read; the agents keep it by default. A turn, a steering message during a run
     and a queued follow-up all need Send, which includes Read (item 190). Renames `steer` and its label "Model &
     location" (item 152's list of the agent thing's ticks).

## The picker read when asked (ERNDL-1379, 2026-12-02)

192. Its people and invite groups' picker read at each search is superseded by 206 (whole and live, filtered on the
     page); the agents' pages stand. DECIDED (Mario, 2026-12-02: "can it be configurable to return person/groups or
     agents?" ... "k"; refines 46 and
     the picker's list of the presence, people and tick rules): **the picker reads its rows when it is held and at each
     search; it follows nothing.** Problem: a live picker list per caller kept its offer current commit by commit,
     counting where each party is present across the caller's region; at a team of 50 that offer is tens of thousands
     of parties (a session's agent for every session the caller sees people in), and the counts kept growing holes
     across moves and restores. Options: keep the counts, recompute the offer on every commit touching people (too
     costly at that size), or read the rows when asked. Taken: read when asked, one list object per open picker
     (`PickerList { workspace, view, purpose }`, `search(query)` a call, so typing makes no objects; the query the
     list source's input, Chord's ordered member over a changing input, each search a first page), `purpose`
     `"people"` (the persons and groups: a few hundred at most) or `"inviteGroup"`; a pick no longer offered is refused
     by its put-in, whose check is the same rule read by key. The agents are never a list (never the whole offer):
     `PickerList.agents({ query, after })` reads one page now of the session lines, the workspace kinds that put in
     their named agent, newest first or by name from what is searched, each line checked by key, nothing held between
     pages (a line moved across the cursor between pages may show twice or not at all; the page drops a repeated key).
     Rejected for the agents: a list read on demand (a demand mode of Chord's ordered member, dropped: a `more` racing
     the first read showed one page only), building every offered agent per search (25 to 60 ms a keystroke at team
     50). Every list taking a typed query takes it the same way (`LinkableList` too, which stays live of the words
     searched last). The owner's offer: every person and group, and the agents as anyone else gets them.

## Answers carry what their ticks give (ERNDL-1379, 2026-12-02)

193. DECIDED (Mario, 2026-12-02: "isn't that 'a tick gives another tick' functionality general ... so granted gives
     the set of actually granted state/events/methods/flags?"): **every answer the things layer hands out lists the
     ticks given and every tick they give.** Problem: Chord's `granted` is already that closure, but an answer read as
     data (`things.answerOf`, `givesTo`, `Gives`, `SessionAccess`) listed only the ticks given directly, so a worker
     checking `answer.ticks.includes("read")` refused a notes Write holder, whom Write gives Read (item 190). Options:
     close only the answers some reader needs (the Agents party's, then `SessionAccess`'s: one list per reader that
     drifts), or close every answer once in the rules (the kind's tick graph, computed once per kind). Taken: every
     answer closed where it is made, the owner's, a guest's and the agents' alike; admission is unchanged (Chord closing
     a closed set changes nothing). A guest's ticks are the kind's `guests` defaults capped by what Everyone has in
     effect there, the closure included: with Everyone's Read withheld and Write given, the guests keep Read. Code
     checks access through a reference's `granted`; an answer read as data is already complete.

## Decided ahead of their code (2026-12-02)

Each item below is decided and written into `target-api.md` now, marked "(ERNDL-NNNN, planned)"; the item it names
builds it.

194. Its World views are 206's Selections (`defineSelection`, `useSelection`), without `keep`. DECIDED (Mario,
     2026-12-02: "useSessionRows no, we have too many of these helpers i hate them", and on who sees a
     session's activity: presence, option (a); built with [ERNDL-1276 Sessions in lists: read marks, unread and
     status marks over Selections](https://linear.app/earendil/issue/ERNDL-1276)): **a sidebar reads sessions as World
     rows; presence shows a session's activity.** Supersedes 161's `SessionRows` part, 167's marking-read and pins parts
     and 169's session lists' end flags. Amended by 211 (as built: the rise decided at the write's turn, `markBelow`,
     the status over `RowStatus`, a list taking the mark's component once).
     - **No session list of the sessions plugin's own:** `SessionRows`, `SessionRowsOf`, `SessionRow`, `ShellRow`,
       `useSessionRows` and `useSessionRowsOf` go, with no replacement hook. A session is a workspace row of the World
       with its row facts (`touchedAt`, `attention`) and its kind's summary (`SessionSummary`), which its agent thing
       publishes after its own commits (196); a sidebar registers Selections by name on the server and reads them with
       the one generic list hook (`useSelection`), and a level's sessions with `Workspace.children`, as every list does.
       No new per-feature helper hook where a generic list or hold serves.
     - **Presence shows a session's activity:** a person present in a session sees its row with its activity (working,
       failed, its last activity, unread), whether or not they are let in on its agent thing; the classification by
       admission on the agent thing before any filter, order or count, and the shell rows listed apart, go. What the
       agent thing's ticks guard (the transcript, sending, stopping) stays guarded, and the summary carries no
       transcript text and no failure's detail. A session that must hide its activity is made private (`shared: false`:
       people from above hidden), which takes its row away from them entirely. Rejected: a workspace kind gating its row
       facts behind a tick on its fixed thing, a viewer without it getting the row with default facts (a second
       admission rule on every view's path, for a case the private session covers).
     - **Read marks and pins are marks:** unread is the person's `sessions.read-at` mark (`ReadAt`: the newest answer's
       time they saw, per session) before the summary's `answeredAt`, written in a Selection with the things layer's
       helper, `unread(ReadAt, SessionSummary.field("answeredAt"))` (no ready-made condition of the sessions plugin's),
       and a session never marked is not unread. It only rises (`defineMark`'s `rises`: a set below the stored value is
       refused at the write's turn, with the message key `markBelow`), so a stale device can't unread a session. No mark
       is written when a session is made; only what shows a session marks it read, as it shows it (in the coding app
       its session frame, from the transcript's `onShown`, whichever transcript renders). Pins stay each app's own, now
       a mark of the app's plugin (`coding.pinned`), read by the app's own Selections, instead of a `pinned: string[]`
       preference read through `SessionRowsOf`.
     - **One status rule for every sidebar:** `markOf(row)` (failed, then working, then unread, else idle; unread
       came before working until 2026-12-09, when a session told to sleep showed unread mid-run: a run under way now
       shows working, and the summary's `answeredAt` is the newest final answer, no step of a run) and
       `reasonOf(row)` (a failed row's reason), page functions of the sessions plugin's web contract over any row's facts,
       summary and marks (a Selection's row, or a level's child's presence), drawn by `<SessionMark status reason? />`;
       every row carries every mark its viewer has stored, so drawing unread needs no filter. A session sets no "needs you" (no producer: approvals are a plugin's harness
       part).
195. DECIDED (Mario, 2026-12-02: "drop seeds", then "drop" for what only seeds used; the main session for Coding's fixed
     coding tools and subagents and for leaving the first-login ask and a project's start folder open; built with
     [ERNDL-1249 p4: fixed things, private creation and requires](https://linear.app/earendil/issue/ERNDL-1249)): **no
     seeds; fixed things come with their workspace's own make; workspace kinds lose `resolved`, `making`'s `input`
     answer and `made`.**
     Supersedes 153's seeds and `made`, and `resolved` in 172, 183 and 185. Amended by 205: `fixed` becomes `things`
     (fixed or starter things) and workspace kinds get `made` back. Its open point answered by 215. Amended by 225:
     a project's Project rules are a starter thing, not made by people in Settings.
     - **Seeds go from the design** (none were built): the table `things.seeds` and its keys, `makeThing`'s `seed` and
       its answers, waiting seeds, `info.seeds` and `ChildRow.seeds`, and the reserved key `@one` (a kind's `one` thing
       is found as the one thing of its kind its plugin made). Coding's `making` answers its coding tools and subagents
       as fixed things, so a Coding workspace always has them (built with [ERNDL-1275 p4: Coding app: the coding and
       project workspace kinds and the app view](https://linear.app/earendil/issue/ERNDL-1275) on these fixed things);
       people make the defaults, instructions and skills (a project's Defaults and Project rules too) in Settings; other
       starter things of other plugins' kinds come back as their own design (ERNDL-1408, below). Rejected:
       keeping seeds for the agent thing alone (a retried `made`, a seed key and seed states to make one thing that can
       be made in the same commit).
     - **Fixed things:** a workspace kind's `making` names its fixed things
       (`fixed: [{ kind, name, input, without? }]`); each kind's `making` runs before the commit, and one commit writes
       the workspace, its maker's rows and every fixed thing (marked `fixed`, linked there only, its kind's default
       ticks but its `without`). It is the only way a fixed thing exists; Link elsewhere, unlink and move are refused
       for every caller; it goes with the workspace. A session's agent thing is one; Coding's coding tools and
       subagents are two more. Rejected:
       `makeThing(..., { fixed: true })` after the commit (a session without its agent thing between two commits, and a
       retry that must find it again: what seeds solved).
     - **Workspace kinds have one `input` schema and no `made`:** `making` resolves inside itself and answers
       `showsPeople`, `showsThings`, `view`, `without`, `requires` and `fixed`, never `input`; the make stores no
       pending input. Thing kinds keep their hooks, a fixed thing's kind's `made` included. Rejected: keeping an
       after-commit path, retried until done, that no workspace kind uses. Starter things that aren't fixed, and work
       after a workspace's make, come back as their own design ([ERNDL-1408 p4: starter things an app's workspace comes
       with (not fixed), and work after a workspace's make](https://linear.app/earendil/issue/ERNDL-1408)). Where the
       coding app asks for its first login, and what reads a project's start folder (its make input), both of which
       `made` did: answered by 215.
     - Private creation and `requires` stay: the workspace, its switches, its maker's rows and its fixed things in one
       commit, the requirements rechecked in it.
196. DECIDED (Mario, 2026-12-02: "stuff on agent seems fine"; the main session's answers on the plan; built with
     [ERNDL-1250 p4: The agent thing and SessionAgent](https://linear.app/earendil/issue/ERNDL-1250)): **the agent thing
     owns the session's data.** Amends 152's kind name and placement and 161's "the session workspace owns the session
     row and worker folder". Amended by 209 (as built: a pass per change of the runner or its wraps, the fence's
     `behind`, the holding per part and binding).
     - **One plugin owns the session:** the agent kind is `sessions.agent`, declared and served by the sessions plugin
       beside the session workspace kind, the session defaults, the store, the facts, the start pass and the sweep; it
       also serves the base's `SessionAccess`. Rejected: `harness.agent` with a server facet in the harness plugin
       writing another plugin's kind's facts.
     - **Its own store:** the kind's tables, keyed by thing with the session as an indexed column, hold what people and
       agents chose (model, location, per-conversation settings), what the worker reported (run states, conversations,
       newest message and answer, next wake), the report fence and each person's recent folders per machine (the
       folder picker's Recent, ERNDL-1598); SQL only, nothing cached. A's `making` writes its row (a folder of its own
       per session, once made there, went with ERNDL-1598: a session starts in This device's home unless a folder is
       asked or preset); the session workspace kind writes nothing of its own and has no `made` or `deleted` (A's
       `made` records a person's make in their recent folders). `SessionConfig` and the separate sessions store go.
       Rejected: a sessions store behind `SessionConfig` read by the agent thing (two owners of one session's data, a
       contract only between them).
     - **Reports through `OwnAgent`** (the name `SessionFacts` goes: facts are the World's rows), fenced in the report's
       transaction: a stale incarnation is refused against the base's record of the session's current worker (Chord's
       incarnation is an identity and can't order two workers), a new one starts with a whole report, then changes in
       `seq` order. Rejected: "another incarnation is newer" (silently wrong under a wrap that delivers late).
     - **Facts after the commit:** a report whose facts differ publishes the session's row facts and summary after A's
       commit; at the plugin's start one pass compares A's rows with the World's and publishes only the stale ones.
       Rejected: a persisted job per publication (a record and a finish commit on the hot path); a published counter on
       A's row (a second commit per report).
     - **No waker** (Mario, 2026-12-02, p2's model): a session's worker stays up while a run is active or a Durable
       sleep is armed (the harness's `WorkerBusy`), its own timer waking the sleep, and stops after its idle time once
       neither holds; one start pass when a runner appears runs the sweep, then starts each session whose A row reports
       work or a pending wake, once, skipping archived ones. Cost: a session sleeping until a far time keeps its worker
       up until then. Rejected for now: a waker on the server following every session's next wake (a cursor, a queue,
       the deadline acknowledgment as a liveness input); the server taking over sleeping sessions' wakes, so a sleeping
       worker can stop, is a polish issue ([ERNDL-1414 The waker: sleeping workers stop, the server wakes
       them (takes over Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).
     - **Archived:** an archived session's worker learns its work ended from the session no longer held
       (`SessionSettings.ended`), aborts, refuses sends and ends by the idle stop.
197. DECIDED (Mario, 2026-12-02: "yes"; built with [ERNDL-1404 p4: kinds declare no view ids; the page's registration is
     the one list](https://linear.app/earendil/issue/ERNDL-1404)): **kinds declare no view ids.** `defineThing`'s and
     `defineWorkspace`'s `views` repeated what `thingPage` and `workspacePage` register; nothing on the server read it,
     and its only uses were a load check and typing `ThingPart`'s `part`. Taken: the page's registration is the one list
     (the first its default); `app` stays as data, `workspacePage` refusing a kind whose `app` it doesn't register;
     `ThingPart`'s `part` is `"Settings" | string`, an unregistered id rendering nothing. Rejected: keeping the declared
     list for a type check on cross-plugin embeds (a second copy of every kind's views).

## The page's history: one entry per stack of sheets, one owner of navigation (ERNDL-1271, 2026-12-02)

198. DECIDED (Mario, 2026-12-02, on the main session's recommendation, after review rounds kept finding holes in one
     entry per sheet and then in recovering moves that did not happen; the direction rule: main session, after a
     reviewer's case): **the open sheets are one history entry, only the history owner touches navigation, and a dead
     sheets' entry is passed in the direction travelled.**
     - **One entry per stack.** The open sheets, a modal stack, are one history entry with the page's address and a
       marker: the first sheet pushes it and shows once that push was made, a sheet above pushes nothing, an inner
       sheet's close closes only it and moves nothing, the last one's goes back to the entry under the stack, and a
       navigation with sheets open replaces the stack's entry with its page. Back closes the whole stack: with a dialog
       open inside another (Share's party picker, Add over What is here), Back closes both, the inner one's own close
       only it. Rejected: one entry per sheet (every inner close a traversal, every landing on a marker classified, a
       navigation choosing a path by depth, a refused write compensated; each a place where a waiting move and the
       sheets' state parted).
     - **Only the history owner touches navigation.** Page code moves the history only through `navigate`, `redirect`,
       a view's route and `useSheet`, never through the History or Navigation API itself, and never cancels or
       intercepts a navigation (no `navigate` listener with `preventDefault()` or `intercept()`), so every traversal
       the owner starts commits unless the person's own Back or Forward overtakes it. A write the browser refuses (it
       throws: a rate limit, a state's size) is reported, nothing more; one it silently ignores is outside the
       contract, like a veto. Rejected: a rule per way a move can fail to happen (a guard cancelling the owner's push
       or close, a push past the browser's rate limit, a refused first keying), each with its own bookkeeping; none is
       a case p4 or a real plugin makes.
     - **A dead stack entry is passed in the direction travelled.** A stack's entry with no stack open on it (Forward
       onto it, a reload, a restored tab) never reopens a sheet: reached forward (the destination's index past the
       entry left, any forward jump) with an entry after it, the page goes on to that entry; otherwise (Back, a
       backward jump, a reload, the last entry) to the entry under the stack. A page loaded on one reads the direction
       from `navigation.activation` (Chrome 123; earlier, the entry under the stack, as after a reload). The page sees
       only its own origin's entries, so Forward past a dead entry reaches only p4's own pages; another site's page
       after it is reached through the browser's history menu. Example: Home, the account sheet open, `/me` typed in
       the address bar: Back lands on the dead entry and goes to Home, Forward lands on it and goes on to `/me`.
       Rejected: always going to the entry under the stack (Forward could never pass a dead entry with a page after
       it); `history.forward()` where the page sees no next entry (a dead entry that is truly the last would stay).

## No approvals machinery (2026-12-02)

199. DECIDED (Mario, 2026-12-02: "no, a harness part just implements these things via hooks, and done."): **approvals
     and policies are a plugin's hooks; the base has none of their machinery.** Amends 159's and 160's approvals and
     withdraws the planned approvals design (`gates` on a part, one dispatcher `beforeTool` hook in every
     conversation, approval records in `things.approvals`, the answer signal and its delivery through
     `SessionInbox`, re-checks on wake, "waiting for approval" in a session's run state).
     - **A plugin's harness part does it:** a `beforeTool` hook passes, blocks or parks a call (Durable's `sleep` on a
       signal, asked again on every wake); how the question reaches a person, who may answer and how the answer
       reaches the parked task are the plugin's. The hook comes from an always-installed extension (`HarnessPlugins`) or
       from a kind's part, applied only while a thing of the kind is held (210). Policies (once their own design) are
       hooks the same way.
     - **No waiting state:** nothing in the base tells a person's yes apart from any other sleep, so `RunState` has no
       `waiting`, a session's summary no `waiting` run, its status marks no "waiting for approval", and a session sets
       the World's attention `"needs-you"` nowhere; the World keeps the value until a design gives it a producer.
     - **Request claims** stay open with the inbox ([ERNDL-1280 Inbox: requests (thing_request), agent questions and
       notices](https://linear.app/earendil/issue/ERNDL-1280)); requests and their replies through `SessionInbox` are
       unchanged.

## Fixed things built (ERNDL-1249, 2026-12-02)

200. DECIDED (the main session, reversible; built with [ERNDL-1249 p4: fixed things, private creation and
     requires](https://linear.app/earendil/issue/ERNDL-1249), item 195's design): **how a workspace make with fixed
     things runs, and how the page says a thing is fixed.**
     - **A making job per part:** the workspace and each fixed thing with a `making` hook get their own `things.making`
       job, started right before that part's `making`, so a crash at any point runs the `deleted` of every part that may
       have prepared something, and a refused commit runs exactly those whose `making` started. A fixed thing's kind
       with a `made` gets its `things.made` job in the workspace's commit. Rejected: one job for the whole make (its
       finish would have to name parts it never started).
     - **Refused before any fixed thing's `making` starts:** a kind no plugin registers, two of one kind, an input its
       kind's schema refuses (`invalid`); the workspace kind's `making` has run, so its `deleted` runs. Each part's
       registration (its kind's data and hooks) is read in one step with its input's check, the requested kind's before
       its offer is asked and every fixed kind's before the first `making`, and checked again right before that part's
       `making` and at the commit: a reload of any part's plugin, the workspace kind's or a fixed kind's, refuses the
       make, and a part whose `making` never started runs no `deleted`.
     - **Requirements after the permission:** checked in the commit's check after the caller's permission and the
       tree's rules, for every caller (they are the workspace kind's own); `"agents"` asks the access rules for the
       Agents party's answer, the one Who may's Agents line shows; `tick` is looked up in the answer's closure.
     - **Both `without`s subtract:** the request's and `making`'s are joined per party (`"all"` wins).
     - **The fixed mark is the thing's own:** link and move refuse in their checks from the cached row, before anything
       that needs the kind served (a fixed thing whose plugin is away is still refused `fixedHereOnly`); an unlink reads
       the thing's own row in its write, where it reads the link, since an archive takes the thing out of the caches
       with its mark, and refuses before the last-link rule, so a fixed thing is refused `fixedStays` whatever `expect`
       says, archived or not. While archived, link and move see no live thing at all (a move answers `notLinkedHere`, a
       link that there is no such thing): nothing makes archived rows visible just to give another refusal. The Link
       list (`useLinkable`) leaves fixed things out: it offers only what can be linked.
     - **The page:** a lock (named "Part of its workspace") on a fixed thing's row in What is here and the management
       listing (Super Admin's tree takes it from the same `fixed`, ERNDL-1274), and one line under its name in its
       Settings: `workspacePage`'s `fixedLine`, a message the workspace kind words ("Part of this session: ..."), else
       the things layer's "Part of this workspace: it can't be removed, moved or linked elsewhere.". Rejected: one
       generic line only (it can't say what the thing is part of); the kind's title put into a sentence (its case and
       grammar differ by language).

## The nearest and the one here from the things list (2026-12-02)

201. DECIDED (Mario, 2026-12-02: "cancel the two issues we just talked about", then "guess we have a useThingsNearest?
     or something? or an option on useThings?", then: no option, the rows always come nearest first, and then: nearest
     last everywhere, one direction with the held things): **no nearest or here helpers; the things list comes nearest
     last.** `useNearest`, `nearestOf`, `useHere` and `hereOf` go
     ([ERNDL-1248](https://linear.app/earendil/issue/ERNDL-1248) canceled). `useThings(workspace, { of: Kind })` and the
     list object server code holds (`ThingsList`) always give their rows nearest last, ordered by the World: from the
     top of the path down, the things linked here last, ties by key, the same direction as the harness's held things and
     the prompt's sections (general first, specific last); a page sorts them by name for display. The last row is the
     nearest; it is the one here when its `from` is `null` (ERNDL-1410's row shape). Rejected: a helper hook per
     question (item 194's rule), an `order` option, nearest first (two directions for one idea), and the page walking
     its path rows to sort them. Known limit: a nearer thing the reader isn't let in on doesn't show, so "set nearer by
     someone else" can't be shown; the server's own resolution is unaffected.

## Moving a workspace (ERNDL-1343, 2026-12-02)

202. DECIDED (Mario, 2026-12-02: "we need to be able to move workspaces", with the answers to the plan's questions;
     built with [ERNDL-1343 p4: moving workspaces](https://linear.app/earendil/issue/ERNDL-1343); supersedes 79): **a
     workspace moves, with its subtree, in one commit.** `moveWorkspace({ workspace, to })` on the parent's `Workspace`,
     given by Link there and checked at `to` too, sets the line's parent and rewrites the path text of its line and
     every line below it, archived ones included, by one statement; the line's `path` column goes (the path is read from
     its path text), and a removal's run finds what is left below a cut workspace by parent, so no other row stores a
     path. The commit's check decides every race (`to` neither it nor below it, holding workspaces, `madeIn`; anything
     archived or removed first refuses it as for none). The uses of groups managed by a workspace it leaves (put-ins,
     tick rows, invites below it) are removed in the same commit and counted. Stored choices naming a thing that no
     longer comes down are left as they are and read as unavailable until re-picked; a pre-move report (`moveReport`,
     under the same check, compared at the workspace itself: what it hides from above is no loss) says what the move
     takes: the lost things (named where the caller is let in on them; a thing of a kind stacking `nearest` the
     destination replaces with another of its kind is not lost), who loses the workspace (named where the caller sees
     people), the group uses, and the stored choices naming a lost thing in its live sessions and the things linked
     there (a Defaults), counted by each plugin's own index (`ThingReferences`); archived sessions are left out of the
     counts and the report says so. On the page, `MoveDialog` and a kind's options (`moveOption`, data with an
     `offer`); the drop rule (`useMoveDrop`, a move at once with an Undo) and the drag helper (`useWorkspaceDrag`) it
     added went with the page API's narrowing (ERNDL-1789: one recipe used them; a row's Move to opens the dialog); a
     page that showed a
     target at a path follows its new path in place (`?app=` kept only while its root kind is on the new path or the app
     is global), Back too, for the document's life; cold links to an old path stay not available. The views a move
     reaches are only those at, above or below its old and new places, and a paged window it leaves with no row asks its
     next page itself. Measured on the proof's largest project (10,188 sessions): about 0.4 s for the commit. Rejected:
     keeping the refusal (remaking a subtree changes every id, transcript and tick); deriving paths by walking parents
     (the cost moves to every subtree read); a move in background commits (a half-moved tree the index must answer by
     parent); export and import (nothing keeps its id); refusing moves that strand a choice or restricting where a
     workspace may go (every useful move strands one); refusing a move over managed groups' uses (the person would clean
     up by hand what the move can do); rewriting old links (no address is rewritten by id, as decided for apps by the
     address).

## The model providers built (ERNDL-1260, 2026-12-02)

203. DECIDED (the main session and Mario, reversible; built with [ERNDL-1260 p4: providers
     reimplemented](https://linear.app/earendil/issue/ERNDL-1260)): **how a model provider signs in, which models
     reach a session, and how the worker gets them.**
     - **An interface, one kind per pi-ai built-in provider** (`providers.model-provider`, `providers.<id>`): the
       built-in list is a constant of ids and names pinned to pi-ai by a test, so the page and the worker declare the
       kinds without loading pi-ai's providers; a kind adds no members or ticks of its own.
     - **A provider loaded at its first use, on the server too:** the list also holds each provider's sign-in method
       labels, so the flows are listed without a provider; a provider is loaded (`loadProvider`, `/v1/server` as on the
       worker) at a sign-in, a request's auth or its account's models, once per load of the plugin; an account goes live
       only once its provider is loaded, so no holder reads a model provider without its models. Rejected:
       `builtinProviders()` at the facet's start (every provider in the server, about 4.5 MiB of it, whether used or
       not).
     - **Sign-ins generic by flow:** a server registry of flows (`CredentialFlows`, one per model provider kind, named
       as the kind; MCP and Radius add theirs later), one attempt per person (`CredentialSignIns { person }`, in memory:
       a flow 10 minutes, a finished credential 15, the object outliving its person's last page by 15), the page's
       `CredentialSignIn` for any person (Make is checked at the make). A finished attempt is adopted once, by its own
       person, into the thing whose kind's flow it ran: a thing learns its provider from its kind, never from data. A
       cancel ends a flow without waiting for it (a flow that ignores its abort holds up no later sign-in).
     - **The models split per provider:** `ModelProviderModels { provider }`, one object per model provider shared by
       every holder, admitted to every signed-in principal (its rows name the provider, never the thing); a small
       `SessionModels { session }` (the providers the agent may Use, nearest last, complete only once each one's rows
       are in) and `NewSessionModels { workspace }` (the Agents party's). The worker gets one model's full definition on
       demand (`definition`, through `ModelDefinitions` by kind), never the catalog.
     - **The worker's models in use as one reconciliation:** the models the session's settings name (read from the
       harness's `SessionSettings`), kept for the worker's life; each listed provider's rows followed while it is listed
       and named; a definition is for the rows it was fetched against: changed rows fetch it again, the old one kept
       meanwhile, a model not offered dropped at once, a late answer fenced; only the server's not-offered refusal (its
       own code) marks a model refused, any other failure is tried again. `SessionModels` is held in the part's effect
       context, since `ready` is asked only when something waits. Rejected: dropping a provider's definitions on a
       changed list (a running conversation's next request lost its model).
     - **Definition before configure, and readiness for the current settings:** a fetched definition gives the part
       again, so its providers compose a new `Models` and the harness configures the model only then; the harness's
       readiness takes a settings getter, asks a part's `ready` again for changed settings, and goes round after every
       wait whose settings changed meanwhile, so a submit never runs on a model chosen before. Rejected: readiness
       taking the settings value (two waiters holding values read at different times re-asked each other endlessly).
     - **The `model` requirement** checked as the server just before a make's commit, not in it: the models a new
       session's agents are offered come from the providers plugin's objects, which no commit reads. (Since 250 a
       generic `check` requirement the sessions plugin supplies; the timing stands.)
     - **A test kind for other plugins' tests** (`testModelProvider`, `/v1/testing`): its own store and its own
       `ModelDefinitions` and `ModelProviderCode` entries, shipped as source with the API so an installed release finds
       it.

## Machines as an interface (ERNDL-1261, 2026-12-03)

204. DECIDED (the main session on the plan of [ERNDL-1261 p4: environments
     reimplemented](https://linear.app/earendil/issue/ERNDL-1261), applying 162, 184 and Mario's interfaces): **This
     device is a kind with no data and no tick of its own; native environments come through a registry keyed by kind;
     the machine picker is whole over `givesTo`; a location's folder is a full path.**
     - **This device has no tick of its own:** the interface `environments.machine` gives people Use and the agents
       Work, both giving no member, with Everyone's Use and the Agents' Work as default ticks and nothing for a share's
       guests (126); This device implements it with no data and no tick of its own, `makers: "plugin"`, its `one`
       thing made in Pi (fixed there since 212; made again when its last link goes until then), so the owner gets Use
       by the owner route. Rejected: an Edit tick on This device (nothing to edit).
     - **The machine rule asks Use of a person, not any answer** (`machineTick`, `machineAvailable`, `checkMachine`):
       a person let in only by a kind's own tick (an SSH host's Edit) sees the machine and edits it, but may not start
       sessions on it; an agent needs Work; server code always may. Rejected: p3's rule (any answer for a person),
       which counted an Edit holder as a user.
     - **Native code per kind on the worker:** `MachineEnvs` (`environments.envs`), the owner's registry of each machine
       kind's execution environment, keyed by kind (the first by plugin name keeps a kind, the second is reported); the
       owner's one interface-wide part gives `env` and the line saying where tools run, never naming a kind: a held
       machine whose kind has no entry on the worker gives no environment. The published grant offers an environment,
       the machine's reference decides at the call (live, with Work); the line names the machine and folder of the
       request's own environment, which Durable resolves before the prompt (never the location read again), and says
       commands cannot run when there is none, also with no machine held. Rejected: the part checking a type by name
       (p3's), which a second machine plugin would have to edit.
     - **The picker is whole, over `givesTo`:** `Machines { workspace }` derives its rows from what the workspace gives
       the caller and the Agents party, keeping the things whose kind implements the interface (an uninstalled kind
       implements nothing, so its things drop out); no query of its own, the rows in id order and `useMachines`
       sorting them by name (`compareNames`, 206). Rejected: a paged picker over an interface-filtered
       source (`thingsSourceOf`, built by nobody; a workspace has a few machines).
     - **A location's folder is a full path:** `Location`'s schema (the harness's shared name) refuses an empty machine
       and a folder not starting with `/`, so every writer (a move, a session's input, session defaults) gets the rule
       from the wire check. POSIX paths only, as the base.

## Starter things and work after a workspace's make (ERNDL-1408, 2026-12-02)

205. DECIDED (Mario, 2026-12-02: "approved fixed -> things, impl that", and on work after a make: "any simple impl for
     that? sounds trivial to me?"; built with [ERNDL-1408 p4: starter things an app's workspace comes with (not fixed),
     and work after a workspace's make](https://linear.app/earendil/issue/ERNDL-1408)): **a workspace kind's `making`
     names the things the workspace is made with, fixed or not, and workspace kinds get `made` back.** Amends 195 (its
     `fixed` answer and "workspace kinds lose `made`") and 200's first bullet.
     - **One list, `things: [{ kind, name, input, without?, fixed }]`:** every entry is made in the workspace's own
       commit with the checks and per-part `things.making` job of 195 and 200; `fixed: true` is a fixed thing as there
       (never unlinked, moved or linked elsewhere), `fixed: false` a starter thing, an ordinary linked thing from then
       on (a new project's Project rules, Coding's base instructions, as an app chooses). Rejected: a second answer
       field for starter things beside `fixed` (two lists of the same things with one flag between them).
     - **A workspace kind's `made`,** run as a thing kind's: a `things.made` job started in the workspace's commit,
       retried with backoff until it succeeds, rerun after a crash, waiting while the kind's plugin is away, ended by
       the workspace's removal; an archive of its subtree waits for it. It gets `{ workspace, parent, by }` and no
       input: the make stores none, and `made` reads what it needs from the kind's own store. What a workspace must have
       from its first commit comes in `things`, never from `made`. Rejected: keeping the workspace's `things.making` job
       alive past the commit (it is abandoned on a crash and its finish retires the parts: another job's meaning).

## The World's lists reshaped (ERNDL-1410, 2026-12-03)

206. DECIDED (Mario, 2026-12-01 and 02, on [ERNDL-1410 p4: the World's lists
     reshaped](https://linear.app/earendil/issue/ERNDL-1410)'s plan, with the main session's answers to its open
     points): **a level is a `Workspace` hold; small lists come whole; one row shape; inert ancestors; Selections.**
     Supersedes 175's lists' `archived` filter, 192's people picker read at each search, 194's World views' names and
     `keep`.
     - **A level is a hold:** `Workspace` gains `children` (the workspaces right below the caller is present in or on
       their way through, `ChildRow`s, whole and live, followed only while watched: watching it is expanding the node,
       and which nodes are open is page state), and `info` becomes tagged by `present`, a present one with its row's
       facts (amended by 269: the facts are `activity`, apart from `info`). `useChildren`, `useRoots`, `ChildrenList`
       and `RootsList` go: the caller's topmost places are Pi's children, `useWorkspace()` holding Pi (`""` on the wire,
       whatever Pi's id: Chord's params take no optional field). Rejected: a tree object with a toggle, a per-node hook.
     - **Small lists come whole:** a workspace's things, its management listing, its linkable things, its people, the
       people and groups picker and a level are each one Chord list read whole over the World's ordered source, one
       object per question and caller, no screen id, no window; the page sorts and filters them (`compareNames`,
       `matchesWords`). Their sizes are what makes them whole (tens of things and children in a workspace, a few hundred
       persons and groups in a team), and chord-practices' list rule names them as its exception. Paged stay what can
       grow without bound: a Selection, the archived fold (`useArchived`, its own list now), the agents (one page read
       now). The things lists come nearest last by a declared `level` (the depth of the workspace a row comes from), so
       Chord's own order keeps them so (201).
     - **One row shape:** every row has its `id` and `name`; where it comes from or sits is a workspace id the page
       names through its own hold (`FromLabel { from }`); `Origin` goes.
     - **Inert ancestors (Mario's answer (a)):** a workspace on a path from Pi to where the reader is present, where
       they aren't, is held inert: `info` without facts, `children` toward their presence, no `makes`, no method; the
       names of the workspaces on a reader's own paths show everywhere (crumbs, inert levels, a thing's "from"), agents'
       session names keep hiding. Agents' paths are their sessions'. The World keeps each reader's paths, O(memberships
       × depth), live through the commit's apply. An inert target opens nothing; an inert ancestor still anchors an app.
     - **Selections:** World views renamed (`defineSelection`, `serveSelections`, `useSelection(Selection, { under,
       since })`, `SelectionRow`, `SelectionList`, the registry `Selections`), written with kind tokens and helpers
       (`touchedSince`, `attention`, `unread`, `marked`, `anyOf`, `allOf`; a summary field through `Summary.field`);
       `keep` goes (a screen merges what it has open itself), and with it its 10,000-id bound. A row carries the marks
       its viewer has stored. Amended by 222: `useSelection(Selection, { workspace })`, `touchedWithin` for the
       screen's `since`, the server a viewer.

## Apps chosen by the address (ERNDL-1409, 2026-12-02)

207. DECIDED (Mario, 2026-12-02, with api-guide's write-up; anchoring an app to a workspace kind (`root`), the
     switcher's reach of anchored roots and a move's root-kind rule superseded by 231; supersedes 175's and 189's home
     views, the inherited app of 175 and its App addresses; amends 96): **apps are chosen by the address, and each app
     owns its presentation.**
     - **Apps.** `appView(self, { app, title, Icon, View, root?, route? })` registers an app, a component drawing the
       whole main area for a path and a focus; `root: Coding` anchors it to a workspace kind, without it it is global
       (Super Admin). Which kind roots which app is the page's data: `app` leaves `defineWorkspace`, `info.app` goes,
       and with them the app registry the base read (`AppRegistry`, `shows`, `Pane`, the `open` segment).
     - **The address** names the full path of workspace ids from Pi: `/w/<pi>/<…>/<ws>[/t/<thing>][/settings][/-/
       <piece>]` with `?app=` or `?view=`; the piece follows a `-` segment (Mario: "a"), home is `/[-/<piece>]`. A path
       that isn't the target's real path for the reader is not available: no rewriting, no old links (Mario: "no old
       link support, no backward compat"); code holding only ids resolves the path when it navigates.
     - **What draws:** `?app=` ?? `?view=` (which means no app) ?? the path's nearest anchored app ?? the target's view
       by the order (its inherited step gone everywhere); a Super Admin tab never applies an app. Home is an app with no
       focus (Mario: yes): `?app=`, the install's default app (`DefaultApp`), the first global app.
     - **What an app gets:** `{ root, path, focus, route }`, its path rows `{ id, kind, name, present }` from Pi.
     - **Names on a reader's own path are shown** (Mario: yes, amending 96): the workspaces on the path from Pi to one
       the reader is present in are named in `Locate`'s path, the breadcrumb and an app's path rows, inert ones too; a
       thing's "from …" names a workspace on the reader's own paths too (206); an agent's name for a
       session the reader isn't in keeps hiding.
     - **The chrome:** the switcher lists every app the reader can reach, those on the current path first (Mario), an
       anchored app once per root the reader reaches (on their own paths, inert ancestors included, or below their
       roots where present); a pick sets `?app=` keeping the path. The breadcrumb is the path rows, inert ones not
       clickable. A move inside an app keeps it where the app draws the target (a global app everywhere, an anchored one
       at or below a workspace of its root kind): the same rule for a crumb, `openTarget` and a followed move; above
       it the move names no choice. The View menu lists the target's views and Settings and writes `?view=`.
     Rejected: the inherited app (a second order step, a registry the base read, canonicalized app links: a third of
     the page host for one app); an app named by the workspace kind (the server read page data); rewriting stale or
     id-only addresses (old-link support Mario ruled out).
     207 addendum (Mario, 2026-12-03): the switcher lists Pi itself first, right under Home, for a reader present at Pi
     (an owner, anyone put in there), a link to Pi's own address naming no app or view (the page host resolves what
     draws there), the same on the phone's places sheet; a reader present only below gets none. Why: on a fresh Pi, with
     no app to reach yet, the switcher offered an owner only Home and no way to Pi. Rejected: a "Workspaces" group with
     Pi's children (the switcher lists apps).
     207 addendum ([ERNDL-1507](https://linear.app/earendil/issue/ERNDL-1507), Mario, 2026-12-03): an anchored app
     reaching exactly one workspace of its root kind is one entry under Apps, named by the app, opening that workspace;
     with two or more it keeps its group, an entry per workspace by name. Apps lists those on the current path first,
     then the global apps, then the rest. Why: a fresh Pi's coding app read twice, a group "Coding" holding "Coding".
     Rejected: always grouping by app and naming the places only when there are several (one-entry groups stay). And
     the Pi entry above becomes "Pi settings" at the menu's bottom, beside "Use as home for everyone", opening Pi's
     Settings face: right under Home, "Pi" read as a second home; the Settings face is what the name says.

## The people pages (ERNDL-1273, 2026-12-03)

208. DECIDED (the main session on [ERNDL-1273 People pages (person and group
     views)](https://linear.app/earendil/issue/ERNDL-1273)'s plan, api-guide reviewing; Mario: "go" on the route
     through a group): **persons and groups have pages; a person renames themself; a name is a label; a member here
     through a group is found through it.**
     - **The pages:** the things plugin registers `things.person` and `things.group` (`personView`, `groupView`), so a
       person's and a group's address and Super Admin's tabs open them; Who is here's names open them through the view
       host. A person's details (`PersonDetails`, `/v1/web`) show on their page and on `/me`.
     - **`Person { person }`** is the person themself's and the owners' (`info`, their groups whole, `renamePerson`
       behind the tick `rename`, the person themself's only). Owners see another person's owner flag and groups, not
       their sign-ins, and rename no one: that goes with removing a person ([ERNDL-706 Sign-in and
       identity](https://linear.app/earendil/issue/ERNDL-706)). Rejected: an owner-only sign-ins object and an owner
       rename here (API the target didn't have). Groups have no rename (a group's name never changes, section 10;
       amended by 260: its manager renames it).
     - **A name decides nobody's access:** a persons change that keeps the owner flag is only the person's label, which
       the World patches by key in every list and `Locate` showing them; nothing is asked again. Rejected: asking the
       person's lists, every picker and every shown agent again for a name.
     - **Whole:** `Group.members` and a person's groups come whole in the one row shape (206), a group being at most an
       organization's size. Rejected: members a page at a time (a list ordered by person id can be shown neither by
       name nor one row per person).
     - **Through a group (Mario: "go"):** `Locate { workspace, person }` with no row of the person's own there answers
       a member of a group present there, `through` that group, `from` where it was put in (the nearest such group,
       then by key), for a reader who may see that group's members, so a group's page opens its members' pages. One
       judgement decides who may see a group's members for `Group`'s admission and for this route, for every
       principal (`AccessRules.groupAccess`: the server and the manager change, a person present where they meet sees,
       an agent only where it manages). Rejected: members' names as plain text; a person tab not addressed through a
       workspace. (Amended by 261: a group with no people row is located at its home as itself.)

## The agent thing built (ERNDL-1250, 2026-12-03)

209. DECIDED (the main session, reversible; built with [ERNDL-1250 p4: The agent thing and
     SessionAccess](https://linear.app/earendil/issue/ERNDL-1250), item 196's design): **how the session's work is kept
     going without a waker, how reports stay ordered, and how the worker holds what its agent is given.**
     - **A start pass per change of the runner the route uses:** a runner appearing (the server's start, a reload of
       the runner plugin) or a wrap over it changing runs one pass: the sweep, then every session whose agent thing's
       row has work or a wake (`pending`, an index column), each once, archived ones skipped, at most four starts at
       once. One pass at a time; a change abandons the pass under way, and every runner call takes the pass's context
       (`WorkerRunner.stored(context)`, `remove(id, context)`: an abort lets the caller go while the work goes on, and
       nothing is deleted after it), so a pass never waits on a replaced runner. A failed pass runs again after its
       routine's backoff. Rejected: one pass at the runner's appearance only (sessions a wrap added later runs
       elsewhere were neither swept nor started); a runner call that ignores its caller's abort (a replaced runner held
       up the next pass).
     - **No order between starts and sweeps:** the sweep deletes a session's data only when it has no agent thing's
       row, and every start (a pass's, or the route's for a caller) is of a session with one, written by its `making`
       before the commit that made the session. So a start the route retries on a new runner before that runner's sweep
       loses nothing, and a start of a page read before a removal leaves rowless data, which the next sweep deletes.
       Rejected: a barrier between a runner's sweep and every start on it (turns, a cursor, a per-turn cancel), which
       guarded an order nothing required.
     - **The fence's `seq` is the server's:** the current worker's report at or below the row's `seq` is answered
       `behind` with it, and the reporter goes on after it with a whole report; a report whose answer didn't arrive
       (applied or not: unknown) makes the next report whole. That covers a reporter restarted on the same worker (a
       reload of the sessions facet counts from 1 again) and a lost answer, with no state beyond the row's fence; an
       old reporter's report still under way then arrives behind. Rejected: undoing the count after a lost answer (the
       server may have applied it).
     - **One facts publisher** (`FactsPublisher`, a `local` of the host's life): a session's publications run one at a
       time, each reading the agent thing's row and the World's facts at its own turn and writing only when they
       differ, so a start pass that compared an older row can't write its facts over a report's, and a failed
       publication is made by the next. Rejected: the pass writing the facts it compared.
     - **The base records each session's current worker** (`ServerRuntime.currentWorker`, set at the route's open,
       cleared at that link's close), which the fence compares a report's incarnation with, and gives the runner the
       route uses (`ServerRuntime.runner`, the wraps composed over it) for the agent thing's removal and the sweep.
     - **Archived freezes the work:** `OwnAgent` admits a session's worker while the session is a workspace of the
       World (the server's `Gives` answer at it), so an archive or a removal denies it and the worker's settings say
       `ended`; the harness then closes Durable (no invocation runs once that resolved; stopped tasks back to pending,
       no outcome; queued inputs kept) and stops the worker, and a worker after a restore reopens and resumes where the
       work was. The end is the worker's, irreversible, called by whoever sees it first (`WorkerRuntime.end`: from the
       call the worker takes no reload, a restore erases nothing, the harness starts nothing; the steps registered with
       `atEnd`, the harness's close, run under the worker's own context, then the worker stops). Sends are refused from
       the end on. Rejected: aborting the top-level conversations (Durable's
       conversation abort enables scheduling first, so a harness not resumed yet started work at the end; and it
       left background work running), aborting with background work too (the same, and it ends background subagents),
       aborting each live task (holds only while scheduling is paused), and closing with abort marks resumed at the
       restore (it repeats Durable's selection, and the session would come back idle).
     - **Configure includes Read:** the agent thing's `configure` gives `read` as an editing tick gives the reading one
       (amends 190); the agents' default stays, since at a session, a leaf, the Agents party is its own agents only.
     - **The reporter follows the session's settings:** a move changes only them, and the next report reads each
       conversation's location again.
     - **The holding per part and binding:** one reference per held thing and selected binding; a kind's part and
       every interface-wide part selecting the same binding share it, and a part built against an older interface copy
       gets its own. Each part reads its list at its slot (the kind's name; `<interface>@<plugin>` for an
       interface-wide part, its install name), and the harness gives an interface-wide part that list. A thing whose
       reference goes back to loading after it settled (its link lost) is taken away until it is live again. Rejected:
       the harness listing every held thing implementing the interface at its kind's binding (a part built against an
       older copy saw newer data under its older type, and each thing came twice).
     - **The list of what the worker reported is `conversations`** (`ConversationInfo`): the main conversation and the
       subagents, keyed by conversation.
     - **The conversations and their choices are whole lists:** the agent thing's `conversations` and `settings`, read
       with `self.list` without options; `OwnAgent` gives the session's model and location (`settings`) and the
       choices (`choices`, a whole list the worker follows), so a change of the defaults alone keeps the worker's map
       of choices and the harness applies no conversation's entry again. Rejected: a huge `first` standing for "no
       end", and a stated bound (nothing in the design limits a session's conversations).
     - **The session defaults' form numbers each edit:** a save sends the person's changes over the live value, and its
       answer clears a field only while its edit is the one that save sent, so an edit made meanwhile stays, also one
       back to the sent value. Rejected: clearing by value.
     - **The nearest defaults from the things list:** the session's `making` reads the server's `ThingsList` of the
       defaults kind at the parent, its last row not hidden there the nearest (201).

## A kind's hooks (ERNDL-1360, 2026-12-03)

210. DECIDED (Mario, 2026-12-03: "build hooks now"; the main session on the plan of [ERNDL-1360 A kind's worker part
     gives Durable hooks](https://linear.app/earendil/issue/ERNDL-1360)): **a kind's harness part gives Durable hooks,
     applied only while a thing of the kind is held.** Amends 180's "never reordered".
     - **Only while held:** `HarnessPart.hooks` goes into the kind's own extension while the part's held list is not
       empty; a part called with none installs none (the kind's extension stays for its namespace and tasks). An
       interface-wide part the same over its held list. Why: the rule is the reason hooks belong in a part, kept in one
       place; a part that forgot the check would gate every session.
     - **Compared by identity** like the part's tools and tasks: the same hook objects given again install nothing; a
       let go, a reload and a removed part replace or uninstall the extension as for every other field.
     - **What Durable gives:** each task phase resolves its hooks once, from its registry snapshot, so a give applies
       from the next phase; every install or removal wakes the calls parked at their gates, so a call parked by a kind's
       gate is checked again without it once the kind's last thing is let go (it runs if its tool is still offered and
       the other gates pass). A throwing `beforeTool` blocks its call (Durable reports nothing); any other throwing
       hook is reported naming its extension.
     - **Order:** install order: code mode, the `HarnessPlugins` extensions present at open, then every extension added
       later in the order added (each kind's, a `HarnessPlugins` extension contributed after open, a kind whose part
       went and came back); one given again keeps its place; image fitting last: the harness moves `fit-images` back to
       the end in the same step whenever another extension is appended behind it (it has no tools or sections, so the
       prompt doesn't change), so it fits what every other `afterTool` hook returns. Nothing else reorders extensions,
       so a gate can't rely on its place: a kind's argument rewrite runs after an always-installed gate present at open
       saw the arguments, a late plugin's rewrite after a kind's gate.
     Rejected: each part checking for its own held things (as for tools); leaving image fitting before extensions
     appended later (a kind's or a late plugin's `afterTool` image stored unfitted); reordering kinds before the
     always-installed extensions.

## Sessions in lists built (ERNDL-1276, 2026-12-03)

211. DECIDED (the main session, reversible; built with [ERNDL-1276 Sessions in lists: read marks, unread and status
     marks over Selections](https://linear.app/earendil/issue/ERNDL-1276), item 194's design): **how a mark only rises,
     how its refusal is told apart, and how a list draws a session's status.**
     - **The rise is decided at the write's turn:** a rising mark's set is checked in its write's step check against
       the stored value as the step reads it (its group's earlier steps included), so of two sets racing, the lower
       never lands after the higher. A set of the stored value stages nothing, for a rising mark only: a write's body
       reads the cache as adopted, without its group's earlier steps, so skipping another mark's equal set could lose
       an earlier step's change (a pin removed and set again in one group). Rejected: skipping every mark's equal set.
     - **`rises` only on number schemas** (`int()`, `num()`), a throw at the declaration otherwise: what is compared is
       a number.
     - **The refusal has its own message key, `markBelow`** (`invalid`, reason `args`), read on the page with
       `messageOf`, so whatever marks read takes it as done (another device read further) and leaves every other
       refusal to the action. Rejected: a new Chord reason (Chord's reasons are a closed set); matching the text.
     - **The status over `RowStatus`:** `markOf` takes a row's `attention`, `summary` and `marks` (a `SelectionRow` as
       it is, a level's child by its `presence` when present), in a module of plain data (`status.ts`) that `/v1/web`
       re-exports beside the mark's component token.
     - **A list takes the mark's component once** (`useComponent(SessionMark)`, before any early return) and draws it
       per row: the token reads the components' registry where it mounts, so a list of tokens would read it per row.
       Nothing in the mark is interactive (a row may be one button with the mark inside); a failure's reason is its
       accessible name and a tooltip on hover, so a phone reads it in the session itself.

## A kind's one thing is fixed in Pi (ERNDL-1269, 2026-12-03)

212. DECIDED (Mario, on backup's shape: option (b), the kind with its one thing in Pi; amends 204's "made again when
     its last link goes"): **every kind's `one` thing is a fixed thing of Pi.** The things layer makes it in Pi when its
     kind is registered while none of its plugin's exists, with the row's `fixed` mark (section 8's fixed things): no
     caller, server code included, removes, deletes, moves or links it elsewhere (`fixedStays`, `fixedHereOnly`), and
     the page shows its lock and no Remove or Delete. The re-seed after a delete goes: nothing deletes it. So a kind
     that is the Pi's own setting (the backup, Pi's session Defaults, This device, the file vault) has its ticks say who
     may use or edit it, and invites no grant, link or move that makes no sense for it. Rejected: the backup as
     owner-only objects without a thing (an app's settings screen could not embed it as a thing's Settings part), and a
     `one` thing made again after a delete (a deleted Defaults or vault came back empty, its links and ticks lost).

## One fixed file vault for the MVP (ERNDL-1282, 2026-12-03)

213. DECIDED (Mario, 2026-12-03): **the MVP has one fixed `secrets.file` vault in Pi.** Supersedes 158's
     nearest-vault direction, 160's selection of a vault when a secret is put, and 161's removable-vault lifecycle.
     `FileVaultKind` keeps its one declaration, so the things layer creates its one thing fixed in Pi under 212: nobody,
     server code included, removes, deletes, moves or links it elsewhere. Every secret uses that vault; the MVP has no
     nearest-vault choice, per-workspace or per-person vault, override, reservation against vault removal, or
     "vault in use" refusal.
     - `VaultV1` marks the built-in key-custodian role; it is not a public extension mechanism. Secrets resolves the
       fixed file vault and its active file custodian directly. There is no backend registry, and another implementing kind is not
       eligible for writes.
     - The file vault keeps one immutable encryption key. Secrets owns vault identity, key fingerprints and
       authenticated ciphertext in its private Chord store; Things owns the ordinary Thing, token and committed flag.
     - `put` reserves an uncommitted Things row, writes provisional ciphertext, then commits that row while its
       ordinary Thing remains eligible. Before going live, Secrets settles pending writes and
       removes encrypted rows with no committed Things record.
     - Future custody is a single active-vault migration problem, not workspace routing. Key transfer, re-encryption,
       recovery and retirement are deferred to [ERNDL-1521 Pluggable secret vaults: one active vault, key transfer and
       migration](https://linear.app/earendil/issue/ERNDL-1521).


## The transcript built (ERNDL-1267, 2026-12-03)

214. DECIDED (the main session on the plan of [ERNDL-1267 Transcript](https://linear.app/earendil/issue/ERNDL-1267),
     Mario's ask that the transcript perform, taking p2's and Max roam's lessons): **what the transcript's rows, live
     state and list promise.**
     - **The worker serves a conversation once:** `AgentConversation { session, conversation }` is admitted by the
       caller's answer on the agent thing (`admitBySessionAccess`; its ticks named like A's: `read`, `send`, `stop`,
       giving `view`, `entries`, `image`; `submit`; `abort`, since a tick is never a member's name); one local object
       per conversation follows Durable's view across the harnesses (Chord's follow over a changing source) for every
       reader, and maps it once to images as references (an unchanged entry stays the same object). Rejected: an HTTP
       route for image bytes (a second access path to check).
     - **Committed rows only per commit:** the page merges every view into Durable's `ConversationTranscript` (a value
       adding no entry keeps the items array) and builds rows only when the items change; each row comes from an
       identity cache (its inputs compared by identity), so an unchanged row is the same object and its memoized
       component never renders. A turn's consecutive calls are one activity row; opened, its calls are rows of their
       own, virtualized like any. Rejected: rebuilding every row per update (Max roam's).
     - **Live state by key, once per frame:** `pi.live` and `pi.inbox` are cut into slices (the streaming answer, the
       run, each call's slot, queued inputs, a failure, compactions); a value marks only the slices whose object
       changed, and listeners hear once per animation frame. A token re-renders the streaming row alone.
     - **Markdown by block:** settled blocks are lexed once and drawn once (memoized by their source); only the open
       blocks are lexed again as text arrives: the last, and the one before it while the last one's first line is
       incomplete (`#` alone is a heading, `#12959` continues the paragraph above). A reference link whose definition
       comes later resolves once the answer is committed.
     - **Only rows near the viewport** (superseded 2026-12-20, Mario: a plain list, no estimates; `sessions.md`, "The
       list"): those within 1.5 viewports each way, between two spacers; a row's height
       measured in the commit that draws it, before the rows are placed again (a row far taller than its estimate
       drawn above the viewport moves the scroll position by the difference, the browser's anchoring: placed against
       the estimate, the range dropped the row and took it back within one commit until React gave up), its changes
       by one `ResizeObserver` per list (a row leaving the DOM unobserved; a hidden list observing nothing), kept per
       conversation for the 8 shown last by the plugin's page facet (no module-level map), estimated per row kind
       before that. Following the end only until the reader's own input scrolls away (the browser's anchoring as rows
       grow is not the reader's, and the list's own scroll ending, a pin's, doesn't end the reader's move: a wheel's
       scroll may come after it); the end holds its room while the agent writes (what measured rows gave back, never
       an estimate's change: the rows above, never drawn, are estimated anew as the estimator learns; its height
       written outside React, by the commit and the observer alone); content above keeps the first
       visible row in place (`overflow-anchor`, or by hand where the browser lacks it); a range change back to the one
       before keeps the last (no oscillation at an edge); earlier pages load within 3 viewports of the loaded start,
       or while following with less than a viewport above.
     - **Stand-ins until Elanor has the parts:** Markdown (Marked's lexer onto Elanor's parts), Marker, Ticker and
       Notice live in `transcript/stand-ins/`, each naming the Elanor component that replaces it; the answer is its
       Markdown in an article of its own with the transcript's own foot, never a `Message` (Max's Message spec: a
       Message is what was said to the model). Elanor's Markdown must take one block at a time with the same memo.

## The coding app built (ERNDL-1275, ERNDL-1277, ERNDL-1278, 2026-12-03)

215. DECIDED (the main session on the plans of [ERNDL-1275 The coding and project workspace kinds and the app
     view](https://linear.app/earendil/issue/ERNDL-1275), [ERNDL-1277 The
     rail](https://linear.app/earendil/issue/ERNDL-1277) and [ERNDL-1278 The session pane and tool
     cards](https://linear.app/earendil/issue/ERNDL-1278); Mario for the app holding its chrome and the Active section):
     **what the coding app promises.** Answers 195's open point.
     - **A project's start folder is its fixed Defaults:** the project's make input (a full path, the machine, the
       model) becomes one `sessions.defaults` thing, fixed in the project, made in its own commit; fields left out come
       from the nearest defaults above, read as the server; the maker must be able to use the machine at the make and
       in its commit. Rejected: no make input (each project needs a Defaults made in Settings before its sessions start
       in its folder); starter things people may remove (a project without its own defaults has no folder).
     - **The first-login ask is the page's:** where a session is about to be made (the app's start, a project's screen,
       the new-session sheet) and no model reaches a new session there, a notice with Sign in (the add dialog over
       `ModelProviderV2`). Rejected: work after Coding's make (a request nobody asked for; a login needs a sign-in no
       commit can do).
     - **An app holds what its persistent chrome shows, at its root, for the app's whole life:** the coding app's frame
       holds the rail's levels, their expansion and its Selection (on the app's own screen); the rail, sidebar or phone
       drawer, only renders from it, so a drawer reopened sends nothing. Built from the page's hooks, passed by context;
       no cache of its own. Rejected: the rail holding its own lists (every reopening fetches its tree again).
     - **The rail:** the levels are whole lists (a level's `children`: every workspace below Coding the reader sees, no
       registry of kinds), sessions by `touchedAt`, levels by name, inert levels as text; an Active section over a
       Selection (working, failed or unread, below Coding). Rows are links to their full path with the app kept (no
       `Locate`); a Selection's row, naming only its parent, opens through the view host.
     - **The coding app's own registry for session parts** (`CodingSessionParts`, in `/v1/web`): which transcript and
       composer a coding session uses, the first entry by plugin name, else the transcript plugin's; every header item
       in plugin order. The base's `Components` is not involved; no per-person choice (a plugin's preference contributes
       its entry only while on).
       Superseded by ERNDL-1556.
     - **The frame writes the read mark** from the transcript's `onShown`, whichever transcript the registry picked; a
       value below the stored one (another device read further, `markBelow`) is done.
     - **Coding's fixed coding tools and subagents come with their kinds**: a fixed thing whose kind isn't registered
       refuses the make, so each entry lands with its kind's item; the coding tools are the tools plugin's
       (ERNDL-1268), the subagents come with ERNDL-1266.
     - **A Pi comes with a Coding** (Mario): the coding plugin's server makes one in Pi once, as the plugin (Coding's
       default ticks), when its starter pass finds no record of having decided and no Coding anywhere, live or archived,
       not removed (one below a removed workspace counts as removed: `Things.hasWorkspaceOfKind`, the kind's lines by
       its index and their ancestors by key); the record is written in every case, so a Pi that has a Coding gets none,
       and a Coding removed or archived once the record is written never comes back. A failed record write after the
       make makes no second while that Coding stands, archived or not; one removed before the next pass leaves no Coding
       and no record, so it is made again. Rejected: ERNDL-1408's starter things (they ride a workspace's own make, and
       Pi is never made); a kind's `one` (made again whenever deleted); "no workspace below Pi" as the test of a fresh
       Pi (it would depend on what other plugins made first); a receipt of the make that outlives a removal (machinery
       for a removal racing the record's write).
     - **The page keeps the app it showed while the next address loads**, and an app's target that turns unreadable at
       the address the app drew it at (target, path, app and piece) stays in the app, which shows it unavailable itself:
       an app's frame (its rail) survives every move inside it. A pending open of the view host is dropped at the first
       departure from the entry it was asked from (Back from a sheet included; a return doesn't revive it).

## The flat settings screens built (ERNDL-1279, 2026-12-03)

216. DECIDED (the main session on the plan of [ERNDL-1279 Coding app: flat settings
     screens](https://linear.app/earendil/issue/ERNDL-1279)): **how a level's settings screen reads and writes.** Builds
     154 and 157 on today's API.
     - **The app's own piece, not the Settings face:** every gear inside the coding app opens the settings screen of the
       level the main area shows, at `-/~settings` (a history entry; Back returns), also above the phone's rail at the
       app's start; "All settings" opens the level's base Settings face. A thing the app hosts has no level screen: its
       gear opens its own Settings face. `~settings` on a thing's address falls back to the main area in place.
     - **Generic:** the screen imports no kind. What applies is, per kind that stacks `nearest` (`ThingKindsView`, now
       in `/v1`), the last row of `useThings(level)` not hidden there; a kind the reader may make there with none
       applying is listed too, with Override here. Here lists the other things linked there with their Settings parts;
       Model providers the providers reaching it; From above the management listing with Hide switches; People
       `WhoIsHere`.
     - **Writing only at the level:** a thing from above shows its values read-only (`ThingPart`'s `readOnly`, handed to
       the kind's Settings part as `ThingSettingsProps`); rejected: its part as is (an Edit holder would change Coding's
       defaults from a session's screen). Override here is `AddThing` narrowed to the kind, its own make step, which
       for session defaults starts from the nearest defaults above; rejected: an `initial` on `MakeProps` (an API
       change) and a defaults row of the app's own (the screen would import the kind). Use inherited unlinks the one
       there (Link, not fixed).
     - **The model picker with nothing to pick** (no providers, or providers whose accounts offer no model) shows the
       no-models line, or a chosen model marked not available; its model trigger, and the sheet it owns, go.
     - **Known consequences:** a project's Defaults are fixed, so its screen never offers Use inherited; a session is a
       leaf, so its own defaults change nothing below it; hiding the defaults that apply where a nearer thing of the
       kind dropped the farther ones (decision 75) leaves none applying there.

## Home is a launcher (ERNDL-1493, 2026-12-03)

217. DECIDED (Mario, 2026-12-03: "we need that home screen app, simple version, now, people try p4 and can't find
     coding"; the main session on the build and its review; supersedes 175's "no launcher; Super Admin is home"):
     - **Home is the home plugin's launcher:** a built-in plugin `home` registers the global app `home.app`, which
       draws every app the reader can reach as tiles (the chrome's `AppTiles`: the app switcher's own groups, so the
       same apps, order and links, new apps showing up by themselves), with a first-login card above them while no model
       provider reaches a new session in Pi (an owner signs in there; anyone else present in Pi reads that the owner
       does) and a card on why a Pi connects to Radius (copy only for now). Super Admin (`admin.app`, ERNDL-1274) is
       one of the tiles and draws at home by `/?app=admin.app` or an owner's "Use as home for everyone"; ERNDL-1274's
       "no launcher" is superseded with 175's.
     - **A fresh Pi's default is the home app:** the things layer's `Things.offerDefaultApp({ app })` (server code)
       sets the install's default in one write only while none is set; the home plugin calls it at its start. A default
       once set never goes back to none, so an owner's choice is never replaced and the conditional write is the record
       (no store of the plugin's own). Rejected: a record table as the coding starter keeps (nothing for it to add).
     - **The switcher lists no second Home:** at home its Apps group leaves out the global app home resolves to (the
       install's default, else the first global app), whose entry would open Home's own address; on a workspace it
       stays, opening that workspace with the app (another screen: Super Admin's tree starting there). The tiles follow
       it, and leave out the app drawing the page.
     - **The card reads Pi's providers list, never the catalogs:** `NewSessionModels` at Pi, complete and listing none;
       the picker's hooks, which follow every provider's models, are not for a yes-or-no question.
     - **The tiles are the chrome's component** (`AppTiles { page }`, `/v1/web`), not the switcher's module imported by
       another plugin: the switcher's reach is page state of the chrome's bundle, which a second copy wouldn't see.
     - Next, each its own item when taken: the app and plugin builder, tiles for providers, people and groups, a Radius
       connection on first start, a tour of the tiles.

## Who sent an input built (ERNDL-1485, 2026-12-04)

218. DECIDED (Mario, "a custom user message entry with structured data e.g. kind + id", and "anyone who can see a
     transcript surely can see the names of others in the transcript"; the main session on the plan of [ERNDL-1485 Who
     sent an input: recorded in the entry and told to the model](https://linear.app/earendil/issue/ERNDL-1485)): **every
     input records who sent it, and the model is told.**
     - **The entry:** Durable's input entry `harness.input` with data `{ author }` (`InputAuthor`: a person by id and
       name, another session's agent by its session and name, a subagent's report by its conversation, name and
       outcome); later fields come beside `author`, optional (the mentions of [ERNDL-1496 Structured inputs: mentions
       that expand](https://linear.app/earendil/issue/ERNDL-1496)). Rejected: a `Caller` (no names, and a `server` no
       input has); p3's text frame around a subagent's report (the data and the block carry its name and outcome).
     - **The model:** a sender block the harness writes as the user message's first part (`<sender kind="person"
       id="…" name="Anna"/>`, every value escaped, attributes in a fixed order per kind), and the harness's own
       `senders` section, fixed text, right after code mode's: inputs from people and agents carry the block, Durable's
       own user messages (a summary, a handoff, a hook's continuation) none, and the model infers no sender for them.
       Readers never parse it: the author from the entry, the said text from the parts after the block, by position.
     - **Names at send time:** a person's as the sign-in that sends recorded it (`principal.name` of the call's own
       caller, not of the person's shared feed object): a rename reaches the model's blocks from their next sign-in,
       accepted; rejected: `SessionAccess` carrying the current name (a base change) and
       the worker following the people list (a whole list per worker). The page draws the stored name at once and
       refines a person's live by id from the session's people list, held once per page; no visibility check on a line.
     - **Who writes:** the transcript's Send its admitted person, the request id that person's own; the session's own
       worker and the server are refused there (Send is the people's tick) and submit through `SessionHarness`. A
       subagent's report and the main agent's message to its subagent are [ERNDL-1266
       Subagents](https://linear.app/earendil/issue/ERNDL-1266)'s; a coordinator's agent waits for a route between
       sessions. A `pi.user` entry is Durable's own (a hook's continuation): drawn as "Agent", not as the reader's.
     - **The page:** the reader's own message at the end side named "You" with the status room; anyone else's at the
       start side under `SenderLine`; one "Queued" note per run of one sender queued the same way.

## The owners in the people lists (ERNDL-1524, 2026-12-04)

219. DECIDED (Mario: "members should see who the owners are", "owners need to be listed for everyone"; the main
     session on the plan of [ERNDL-1524 Members see who the owners are: the owners in People
     lists](https://linear.app/earendil/issue/ERNDL-1524)):
     **every people list shows every owner, marked.** An owner is no party (target §3: their access is a route of its
     own), so no member row named them and a member could not read who owns the Pi: `Person` is the person's and the
     owners' only.
     - **A field, not a party kind:** `PartyRow.owner`, true on a person row whose person has the owner flag. An owner
       also put in somewhere stays one row per key; a party kind would be a party no grant can name.
     - **From Pi, never hidden, for every reader:** the owner route is Pi-wide, so the row comes from Pi (`from: null`
       in Pi's own list) whatever member rows or switches name them, and a guest, who sees no other member, sees the
       owners too. The page offers no Take out or switch on it; an owner's own member row is no longer taken out from
       Who is here (it gives nothing while they are an owner).
     - **Cost:** the owners come from the persons cache's owner index (a few), added after the present keys; an owner
       made, gone or turned is patched by key into every people list, as a session made or gone is. `Locate` reuses the
       rule, so an owner's name opens their page for every reader of the list.
     - **No move loss:** a move's report never lists an owner as losing presence, and keeps its party row without
       `owner` (its wire is `Workspace`'s and the store's, whose versions stay).
     - **Wire versions:** `PeopleList`, `Locate` and their sources moved to version 2 (rows carry `owner`); nothing
       stored changed (the owners' index is the persons cache's, over the table's own `by_owner`).
     - **The Owner mark is the pages' headers'** (the person page from the row, `/me` from `Me`), no longer
       `PersonDetails`' chip, so no page says Owner twice.

## The newcomer names themself (ERNDL-1502, 2026-12-04)

220. DECIDED (Mario, 2026-12-03, agreed: "the invitee picks their name"; the main session on the build of [ERNDL-1502
     Invites and guests](https://linear.app/earendil/issue/ERNDL-1502)): **an invite carries the inviter's note; the
     newcomer types their own name.** Amends 186's redemption.
     - **The note:** `Workspace.invite({ note? })`, optional, 1 to 200 characters ("for Leo"), stored on the link; the
       dialog labels the made link with it. It names no one: no list of open links shows it yet (a list with revoke is
       its own item). Rejected: the inviter naming the person (whoever joins is named as the inviter guessed, and
       renames themself only later).
     - **The redemption asks first:** `redeemInvite` without a person and without a name answers `asks` with the note,
       after the same checks as a redemption (the maker's Manage people, the group's manager and subtree, the Guests
       group put in, expiry), writing nothing, so a link that can't work says so before anyone types. With a name, the
       person is made with it. A one-use link already marked with its new person answers that person again, asked or
       named (the retry after a failed sign-in), so a second name never makes a second person. A signed-in browser is
       never asked: it joins as the person it is.
     - **The trust boundary is the invite route:** the posted name must be a text, 1 to 200 characters once trimmed,
       else 400 and nothing written; the store's schema bounds it again.
     - **The link page stays plain HTML** (it runs before any sign-in, without the page's bundle; the CSP allows
       stylesheets from the origin only): its name form links the page's own stylesheets (Niphra Sans, the brand's tokens)
       and a stylesheet the sign-in plugin serves beside each provider's page (`link.css`), setting it in Elanor's
       tokens as Elanor's Field, Input and primary Button do. Rejected: drawing the link page through the React page
       (a base change for one form).
     - **The table moved to version 2** (`things.invites`, `name` renamed `note`): an old link's name reads as its note.

## The Guests group's rows and honest refusals (ERNDL-1502, 2026-12-04)

221. DECIDED (Mario, 2026-12-03: "i expect to be able to set the ticks of a guest group capped to everyone here"; the
     main session: the Take out trap and the refusals with it; the main session on the plan of [ERNDL-1502 Invites and
     guests](https://linear.app/earendil/issue/ERNDL-1502)): **a workspace's Guests group has tick rows, capped by
     Everyone here; no Take out trap; a refused link says why.** Amends 186 ("never rows of its own").
     - **The route:** for each Guests group a person counts through there, the group's given rows plus the kind's
       `guests` defaults less the ticks withheld on the group's row at or below the link; each tick counts only where
       Everyone here has it in effect (the cap 186 already had). The same for a workspace's own ticks and its Make
       ticks. A ✕ on the Guests row takes a default away though a default is no row (the rules keep what is withheld
       on a group's row per group). Rejected: writing the defaults as rows (the group is made at the first guest, long
       after the links, and a Guests group from above reaches things linked anywhere below).
     - **The store** writes rows naming a Guests group like any group's (its subtree rule kept); Who may's Guests line
       offers no ✓ the cap would make ineffective and draws one with its reason, as under the Agents veto.
     - **No trap:** Who is here marks the Guests row and asks before Take out, naming how many guests go; a guest link
       is refused while Guests is out, and the dialog offers `Workspace.putGuestsBack` and then the link. Rejected:
       a guests state on `Workspace` for a proactive notice (World work for one dialog).
     - **Refusals name their reason** (`invalid`, `expired`, `gone`, `inviter`, `guestsOut`, `groupGone`) to whoever
       holds the link's secret; an expired link stays until the sweep so it keeps saying "expired". Used up and never
       valid stay one reason: a spent link leaves no row. A link into a workspace gone (removed, or archived) is
       cleared at its first visit, so a second says `invalid` (accepted).
     - **Only the workspace's own Guests group** is marked in Who is here and asks before Take out (`PartyRow.guests`):
       another workspace's Guests group put in here carries no guest link of this workspace's. The confirm counts its
       members and says that anyone here only through it loses access; Take out waits for that count.
     - **The wire moves with it:** `Workspace` goes to version 2 as an `evolve` of 1 (`putGuestsBack`, given by Manage
       people), so a workspace's tick rows written at 1 keep reading through its history; the store's contract to 5;
       the people lists and `Locate` to 3 (`guests` on a row; a move's report keeps its row without it).
222. DECIDED (Mario, 2026-12-05: "why does server code not have selections?", "server as selection viewer and
     sessionindex > selection are a must", "then why not call it workspace and not scope? we should name things after
     what they are", "i think we want 'only the last 7 days'"; the main session on the plan of [ERNDL-1541 Selections
     for server code; SessionIndex replaced by a Selection; SelectionList's params named for what they
     are](https://linear.app/earendil/issue/ERNDL-1541), confirmed by Mario): **server code holds Selections; a time
     window ages out; `SessionIndex` goes.** Amends 206's Selections (`since` and `useSelection(…, { under, since })`).
     - **The server is a Selection viewer:** it holds `SelectionList` like a page (one list object per screen of its
       own naming), for any workspace id (one of no workspace is an empty view), sees every row (lines and things),
       and has no marks: a `marked`/`unread` condition reads every mark at its fallback. Rejected: a one-shot server
       query of a spec (two APIs for one question).
     - **Params named for what they are:** `SelectionList { screen, selection, workspace }` (version 2); `PI_WORKSPACE`
       names Pi for every holder; `screen` never names the viewer, which is always the hold's principal.
     - **A time window instead of the screen's `since`:** `touchedWithin(ms, field?)` (`{ op: "within" }`) passes a row
       while its field is after `now - ms`; the World takes it out when the window ends. Time only turns a window
       false, so only a held row needs a re-check, at the earliest end of the windows it passes: one indexed heap and
       one timer per World, entries only for views with a window, nothing stored; the World takes its clock (`now`,
       `setTimer`). `since` and `touchedSince` go (nothing used them). Rejected: keeping both.
     - **`SessionIndex` goes:** the backup registers `LiveSessions` (every session line in Pi, id order) and its
       catch-up walks it as the server a page at a time, holding the list for the run; the list keeps the rows it
       paged through until the run ends (bounded by the live sessions, about 0.5 KiB a row; Chord has no window that
       starts after a key). A report's session is checked with `Things.archivedOf`.
     - **A viewer who sees every line** (an owner, the server) is concerned by no member or switch change: its views
       are not built again for one (a line made, cut or put back still reaches every viewer).

## Every declared name is `<package>.<name>` (ERNDL-1539, 2026-12-05)

223. DECIDED (Mario, 2026-12-05, on the brief of [ERNDL-1539 Names: every declared name is `<package>.<name>`, checked
     at registration](https://linear.app/earendil/issue/ERNDL-1539); target §2 "Names"): **every name a plugin
     declares is its `package.json` name, a dot and a short name, made only through `plugin("<package>")`.** The
     hand-written prefixes (`notes.store`, `coding.pinned`) were checked by nothing, and a clash behaved three ways:
     Chord refused the second plugin whole for a served name, a mark, view or app id, component, preference or route
     went silently to the first plugin by name, message namespaces merged. (Amended by 224: plain plugin names, not the
     package's; no registration check; no `pathName`.)
     - **The package name, not a declared namespace:** no second name to manage. A package rename renames its stored
       data (accepted).
     - **`plugin()` alone:** `plugin("<package>")` makes every name (`.thing`, `.workspace`, `.interface`, `.local`,
       `.remote`, `.registry`, `.table`, `.document`, `.job`, `.messages`, `.mark`, `.selection`, `.view`, `.app`,
       `.route`, `.entry`, `.kindName`, `.columns`, `.hostKind`, `.id`; `/v1/web`'s adds `.component`, a React component
       `/v1` can't hold; a preference is named by the item that builds preferences); `/v1` exports no raw definer. The
       base keeps them for its own names, which start with `pi.`, reserved. `.messages(catalog)` names the plugin's
       catalog by the package; `.messages(catalog, short)` a second catalog of its own, `<package>.<short>`, for texts
       kept apart (the things layer's page components, live-applied, beside the texts its base files read; the main
       session, 2026-12-06).
     - **Each plugin's maker in its own `plugin.ts`,** `export const <plugin>Plugin = plugin("<package>")` (the main
       session, 2026-12-06): `contract.ts` imports `messages.ts` for its ticks' labels, and both name things, so the
       maker in either is an import cycle at load. The things layer's `defineThing` and `defineInterface` get Chord's
       `remote` from `plugin()` (the layer can't import Chord, `/v1` no longer exports it), `/v1` giving the layer its
       types only.
     - **A short name is `[a-z0-9][a-z0-9_-]*`** (the main session, 2026-12-06; kebab case since 224): no `.`, `/` or
       `@`, so a name's
       package is everything before its last dot, and the check is one function of the registering plugin's name and
       the declared name (`foreignName(plugin, name)`). Two built-in short names held dots (`things.job.retry`,
       `secrets.file.provisioner`) and lost them (`job-retry`, `file-provisioner`).
     - **The check is one fact:** a registration declaring a name refuses one whose package isn't the registering
       plugin's (a fork keeping the original's package name, a typo in it). Contributing to a name another package
       declared (a translation catalog, an implementation of a component token, an entry renderer, a registry entry)
       declares nothing and is not checked. The check lives in p4's registrations: Chord's "served twice" already
       refuses a served name declared twice. Where it runs (at a facet's setup, or as a registry composes) is Mario's
       open question.
     - **Prefixed is every name in a space several plugins share** (the main session, 2026-12-06), through
       `<plugin>Plugin.id(short)` where no method makes it: `contribute` objects, `ThingReferences` names, page-state
       and localStorage keys, list screen ids, Durable extension and signal names, store owners (the harness's Durable
       storage, `harnessPlugin.id("durable")`), telemetry counter names,
       `PluginError` codes; where the space forbids `/` (Durable signals, an address's segment) written through
       `pathName` (`/` as `:`). A key composed of a name and other parts joins them with `:` (no name holds one).
       **Not prefixed:** what one plugin's own object scopes (ticks, members, events, columns, index names, message
       keys, summary fields, the segments of a view's piece), tool names and code-mode namespaces, which the model sees
       and model APIs bound (the harness reports their clashes), and `ServerCommands` names, which people type at the
       command line (the registry reports a duplicate).
     - **Addresses:** full ids in query values; inside a path segment `/` written `:` (`pathName`, `idOfPath` in
       `/v1`, the second checking against the brand's schema); a plugin's HTTP routes under `/x/<package>/`.
       Rejected: short aliases in addresses (they bring the clashes back). The view and app id pattern widens to
       Chord's name characters, which lose `~` (a Chord change: `[a-z0-9@/._-]`), so a host's `~` delimiter (Super
       Admin's tab keys) never meets a name, and Chord's published plugin files, which write a name's `/` as `~`,
       can't collide.
     - **One step for every built-in:** all built-in names, their plugin-own brands and the names their data stores
       (things-store rows' kinds, tick rows' `@make:<kind>`, marks, Selection and preference names, Chord tables and
       documents) changed in place in one change, and the deploy that landed it started from fresh data. Rejected
       (Mario, 2026-12-05): versioned migrations with tests opening the old store for names.

## Plain plugin names (ERNDL-1542, 2026-12-06)

224. DECIDED (Mario, 2026-12-06, in conversation; [ERNDL-1542 Plain plugin names and Chord's plugin layout (several
     plugins per repo, shared package.json)](https://linear.app/earendil/issue/ERNDL-1542); target §2 "Names";
     amends 223): **a plugin's name is plain, declared by its one `plugin("<name>")` call.**
     - **Characters:** dot-separated kebab-case parts, `[a-z0-9]+(-[a-z0-9]+)*` each (`acme.polls`: dots namespace it,
       as a domain does), and short names made through `plugin()` kebab case too (Mario, 2026-12-06: agents see a kind's
       name as a JavaScript identifier, `.` written `__` and `-` written `_` (`pi.environments.this-device` as
       `pi__environments__this_device`), which converts back only when no name holds `_` or `--`; secrets' error ids
       became `access-denied`, `item-missing`, `key-missing`, `vault-failed`); the author makes it unique. The npm
       `name` plays no role (a scoped `@acme/…` one included), and no `package.json` field names a plugin. The built-ins
       are `plugin("pi.<plugin>")` (`pi.notes`, `pi.things`, `pi.sign-in`); the base keeps `pi.<short>`; no plugin is
       named `pi`.
     - **No registration check** (Mario: "entirely unnecessary"): 223's `foreignName` rule goes. Clashes surface where
       they do harm: Chord's "served twice" for a served name, a registry's duplicate report (the first by plugin
       wins) for an entry.
     - **Stored rows keep only declared names:** a plugin source (`madeBy`, `managedBy`, a cleanup's source, a default
       tick's and `one`'s sources) stores the declared plugin name, taken from the kind's name (`pluginOfName`:
       everything before its last dot), never Chord's name of the plugin. Two brands: `PluginName` (declared:
       `plugin().name`, `pluginOfName`; stored sources, kind views, plugin titles) and `PluginPath` (Chord's: its
       folder's path in its root; the Plugins tab, marks, reports; never stored). A plugin's title is its manifest's,
       read by its declared name (`PluginInfo`; `pluginTitle` is gone).
     - **Diagnostics name a plugin as it declares itself:** a binding refusal (`thingAs`; `useThingAs` on the page,
       which went with ERNDL-1789) and an interface load report say which plugin to update by its declared name
       (`pluginOfName` of the kind or interface, server and page alike); Chord's name of the folder appears only where
       it locates one (a load report's parenthesis, the Plugins tab). The things store's index reaches admissions as the
       one contribution to `AccessHandles` (server code is trusted: no mark tells it apart).
     - **Plugin order is Chord's** (Mario, 2026-12-06, withdrawing a declared-name order: the built-ins keep their
       order, third parties sort alike under both names): orders and picks across plugins (a registry's first
       contribution winning, the View menu's views, apps and home's first global app, a coding session's parts, move
       options) follow Chord's plugin order: by `PluginPath`, each plugin's folder path in its root (the built-ins
       `admin`, `chrome`, ..., a third party's `acme-suite/polls`), not its declared name.
     - **`pathName` and `idOfPath` go:** no name holds `/`, so a view id goes into a path segment as it is (Super
       Admin's tab keys read it back after the first `~` against `ViewId`); a Durable signal's name is
       `<plugin>Plugin.id(short)` as it is. `VIEW_ID_PATTERN` narrows to a plugin name's characters.
     - **Routes:** a plugin's under `/x/<name>/`; sign-in keeps `/_p4/sign-in/` and `/_p4/sign-out` (base paths).
     - **Unchanged:** `defineFacet`, `thingServer`, `thingPage`, `thingHarness` (Mario: keep): `plugin()` makes names,
       facets register with them.
     - **The built-ins' names changed in place once more,** the deploy starting from fresh data (no migrations for
       names, as 223); stored data changes bump their version again afterwards (data.md).

## The prompt plugin's instructions built (ERNDL-1528, 2026-12-07)

225. Its default ticks, makers and people-only Edit are superseded by 228, its starter Project rules by 239. DECIDED (Mario and Armin for no `language`;
     David for the rest, Mario reviews it on main; built with [ERNDL-1528 Prompt:
     instructions](https://linear.app/earendil/issue/ERNDL-1528)): **instructions are one text that people and agents
     read through one tick.** Amends the note "The prompt's language" (under "Not yet written anywhere else") and 116,
     170's (b) for instructions (skills' ticks stay), and 195's "people make ... instructions ... (a project's ...
     Project rules too) in Settings".
     - **The kind:** `pi.prompt.instructions` (`InstructionsKind`, ids `InstructionsId`), the prompt plugin's
       (`plugins/prompt`), made by people; state `{ text }` with no length limit (`str()`), the method `set({ text })`,
       input `{ text? }` (default `""`). No `language` field: the text goes to the agents as written.
     - **One Read tick for people and agents** (`for: "all"`, gives `text`); Edit is people's only and gives `read` and
       `set`. Defaults: Everyone here Read, agents Read; guests nothing. Rejected: 170(b)'s Read (people) beside Use
       (agents), two ticks giving the same one member.
     - **One prompt section:** instructions stack `all`; the worker gives one section, key `workspace_instructions`
       (Durable reserves `instructions`): the line "Project specific instructions:", then each non-empty text as
       `<instructions id="<thing id>" name="<escaped name>">…</instructions>`, nearest last; no section when no text is
       left. A thing that goes away keeps its last text there until the harness gives the part again without it.
     - **The page:** a Settings part only (the text; a text area with Save for Edit), no views.
     - **Starter things (205):** every project comes with an empty "Project rules", `fixed: false`, made in the
       project's own make commit: people rename, move or delete it as any thing. Coding comes with none: a fresh Pi
       has no empty instructions; people make instructions above a project in Settings.

## Tool names with `__` (2026-12-07)

226. Its names for a kind's tools are superseded by 230 (a kind's tools under its agent form). DECIDED (Mario,
     2026-12-07, in conversation: "names and target-api.md can be changed. __ it is."; amends 120's tool names): **a
     tool is named `<noun>__<verb>`** (`notes__list`, `models__list`, `tally__add`), not `<noun>_<verb>`. Why: code mode
     reads a `.` as `__`, as it does for a kind's name and MCP's tools (`mcp__github__get_me`), so `tools.notes.list()`
     reaches `notes__list`; with `_` only `api("notes.list")` found it. The noun stays the plugin's name or what the
     tool works on, and the tool's code-mode namespace. The coding tools keep Durable's names (`read`, `write`, `edit`,
     `bash`).

## The prompt plugin's AGENTS.md files built (ERNDL-1529, 2026-12-07)

227. Its makers, `stacking`, `one`, default ticks and people-only Edit are superseded by 228, its "no `CLAUDE.md`" by
     238. DECIDED (David, 2026-12-07; Mario's and Armin's input on Discord for the switches and the two global files;
     Mario reviews it on main; built with
     [ERNDL-1529 Prompt: AGENTS.md](https://linear.app/earendil/issue/ERNDL-1529)): **the `AGENTS.md` files at the
     session's location reach the agent's prompt through a thing from above with three switches.** Builds 14's
     "AGENTS.md from the location".
     - **A thing, not always on (14):** `pi.prompt.agents-files` ("AGENTS.md files", `AgentsFilesKind`), the prompt
       plugin's (`plugins/prompt`). The plugin's `one`, fixed in Pi (Mario: hidden or overridden in nested workspaces);
       not removable: off is a switch, or the agents' Read unticked, in Pi or below.
     - **Three switches, one thing** (Mario: "use global agents.md on the server machine, use global agents.md on
       remote machine, use cwd agents.md"; Armin preferred separate pieces; David chose the switches): `serverGlobal`,
       `machineGlobal`, `workingFolder`, all on by default. A turn is saved at once (`set` of some switches, the others
       staying).
     - **Overriding:** stacking `nearest`, as the coding tools: a nearer thing replaces Pi's for its subtree; `makers:
       "people"` for those. "Override here" opens the make step prefilled from the nearest one above (all on where none
       applies).
     - **Ticks:** Read for people and agents (people see the switches, agents get the files), Edit for people (Read and
       `set`). Defaults: Everyone here Read, agents Read.
     - **Two global files** (Armin and Mario): the server's, read by the worker on its own machine; the hands', read
       through the request's environment (`absolutePath("~…")` resolves on that machine). The hands' file is read only
       when the hands are another machine: on This device it is the server's file, and `serverGlobal` alone decides.
     - **Global files at `~/.pi/p4/AGENTS.md`, temporary:** no tool shares a global location (`~/.codex`,
       `~/.config/opencode`, `~/.pi/agent`, ...), so p4 has its own. To move when p4 moves to XDG
       ([ERNDL-1538](https://linear.app/earendil/issue/ERNDL-1538)), to what that issue decides.
     - **The walk and the names:** from `/` down to the working folder, as pi; in each folder `AGENTS.override.md`, else
       `AGENTS.md` (the override is Codex's and pi's, not the AGENTS.md spec's); no `CLAUDE.md`. A name that can't be
       read gives way to the next; an empty file gives its folder nothing; a byte-order mark is dropped; a folder
       reached twice on one machine is read once.
     - **Format:** pi's `project_context` exactly: the line "Project-specific instructions and guidelines:", then each
       file as `<project_instructions path="…">…</project_instructions>` (`path` not escaped, as pi), globals first,
       nearest last; nothing said about precedence. No size limits, as pi.
     - **Subagents:** the same rule from their own folder, once subagents exist
       ([ERNDL-1266](https://linear.app/earendil/issue/ERNDL-1266)).
     - **Read at every request, to revisit:** an edited file reaches the next request, but over remote hands every
       request reads one file per folder level up to `/`; pi loads once per session (and on `/reload`).

## Roles and making (ERNDL-1503, 2026-12-06)

228. DECIDED (Mario, 2026-12-03 to 06, in the roles play-through; [ERNDL-1503 Everything in a project isn't everything
     in its sessions](https://linear.app/earendil/issue/ERNDL-1503); target §1, §8, §10, §11, §14, §18): **roles
     replace per-thing tick rows as what people set.**
     - **Problem:** giving group G every workspace tick at project P gave G nothing in P's sessions: workspace ticks
       stopped at P, and a session's Send, Stop and Configure lived on its agent thing, made inside the session with
       its kind's defaults.
     - **Parties** are named only: persons (invited guests too), groups, a session's agents (`agent:S`, its main agent
       and subagents). No Everyone here, no Agents row, no default rows.
     - **Rungs:** Viewer < Participant < Editor < Admin, plus None (removed here); every row has one rung; plugin roles
       (`plugin().role`) are extras on a row, read only by kinds that name them in a tick's `atLeast`.
     - **Rows** sit at a place (hold there and below) or on a thing (that thing only; its place an inert crumb).
       Presence is having a role. **Private** on a place stops rows from above; an Admin row from above still passes.
     - **Rows the system writes:** `(Pi, owner, Admin)` with the owner flag (locked: the flag stays for Super Admin and
       the control plugin), `(W or T, maker, Admin)` for a maker, `(S, agent:S, Editor)` when session S is made.
     - **Who wins:** a party's own row decides over group rows farther up; a nearer group row can raise them, never
       lower them below their own row; a group's None ends that group there and below; a person's None removes them
       there and below; an Admin row from above passes None and Private (target §11, its table of ten cases). Rejected:
       the nearest row wins (a team added as Viewers somewhere demotes its Editors), own row always wins (an invite
       blocks every later group grant), the highest of all routes (nobody can be lowered).
     - **A thing from above** (Mario, 2026-12-06, rule (c) with Armin's companions): a thing living at L opened through
       X below L has `roleAt(X) = none ? none : max(min(roleAt(X), Participant), roleAt(L))`, a row on the thing itself
       counting on the L side, and a None the thing's own rows decide for the party taking them out from every side, an
       Admin row from above still passing it (Mario, 2026-12-07); rows below a thing's place let a party use and change
       it, never configure it, and without presence at X nothing comes through X. With it: one thing of an `override`
       kind can't be hidden by itself ("different here" is Override here, a make; superseded by 235: hiding one hides
       its kind from above there), while a quiet place hides it with everything from above and showing a chosen one
       brings it back, the nearest shown applying (Mario, 2026-12-06 late); instructions and skills add up (`override:
       false`), instructions at most one per place (`onePerPlace`, item 229; superseded by 268: any number per place);
       an agent's lists mark which override applies (`inEffect`, `overrides`); an agent may `request` at places above
       its session. One function of the things layer. "Fixed below" (a place fixing a thing for everything below it) is
       postponed.
     - **Linking is dropped** (Mario, 2026-12-06): every thing lives in one place; it is here or from above, never both.
       Gone: link and unlink, `linkable`, the linkable list, per-link answers, presence through several links, "the last
       unlink deletes" (removing is deleting). Something for P1 and P2 but not P3 lives above them and is hidden in P3;
       one thing for one outsider is a role on the thing. Shortcuts (a pointer that grants nothing) only if asked for.
     - **Per-party rungs** (Mario, 2026-12-06): `atLeast` is a rung (or a list with plugin roles), or one each, `{
       people, agents }`: a tick that changes what agents may do (configuring coding tools, Defaults, instructions;
       hiding what comes down) is `{ people: editor, agents: admin }`, so a setup agent (Admin at P) configures and a
       session's own agents (Editor of their session) don't. The same for a kind's `make` (Override here of coding tools
       and Defaults). Agent makers stay Admin of what they made.
     - **Ticks stay inside kinds** (Chord contracts unchanged): each names the lowest rung that has it (`atLeast`) and
       whom it can go to (`for`); a tick without `atLeast` is Admin's; Admin has every tick. The `Workspace` contract's
       ticks hold below and are the same for every workspace kind: move (moving and removing things, archiving, moving and
       removing workspaces below) and rename Editor, hide `{ people: editor, agents: admin }`, share Admin; `present`
       (everyone present) and `make` (while `makes` offers anything, each kind's `make` deciding) stay the internal
       ticks of 173; `request` (Participant, giving `requestThing`) is not in the roles build: `requestThing` doesn't
       exist yet, so [ERNDL-1280 Inbox: requests](https://linear.app/earendil/issue/ERNDL-1280) adds the tick at
       Participant with its methods (main session, 2026-12-06). Workspace kinds declare no ticks and no rungs (Mario:
       "no", to a kind shifting a rung for its places). The per-kind table: [ERNDL-1534 Audit every tick against the roles
       model](https://linear.app/earendil/issue/ERNDL-1534) pass 1.
     - **Agents follow people's rules.** A session's own agents are Editor of it (every Editor tick there). A setup
       agent gets a named role above its session, which makes that session Private in the same commit. Agents holding
       Send and Stop on other sessions, and the submit and route rules that go with it: [ERNDL-726
       Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726); in this build Send and Stop are people's ticks
       (Participant). Talking without power is the conversations thing (item 15). (Built as the agent to agent
       plugin: Send and Stop stay people's ticks, the plugin's server code places the messages and Stops; target-api
       §9.)
     - **Features are the thing's state, not ticks:** which coding tools are on is the coding tools thing's `disabled`
       (tool names), switched with Edit (people at Editor, agents at Admin); "different here" is Override here (make
       your own nearer one, which replaces the one from above whole). The harness follows the switch with the part's
       `againWhen`.
     - **Sources stay as 182 has them:** a role set by hand is `manual` (no one's to take back: removing a person keeps
       the roles they set for others); a row also records `by`, who set it, read only by Share's "Why?" and by no
       cleanup ("Participant, set at Webshop by Badlogic"; a row an invite link wrote reads "through an invite link
       from Ann": `by` is the link's maker, the row's source the link).
     - **Sharing:** `setRole`, `unsetRole`, `setPrivate`, `invite` (target, role, uses, expiry, group), `revokeInvite`;
       a guest is an ordinary person with a role (no flag, no cap; they see the people list). Share lists each link with
       the people it brought ([ERNDL-1525](https://linear.app/earendil/issue/ERNDL-1525) moved into the build). The
       people list and Share are one list, `ShareList` (`usePeople`). An invite link may give any rung, Admin too, for
       any number of uses (Mario, 2026-12-07): whoever opens it becomes an Admin there, so the sheet says so. A thing a
       manager isn't let in on (a bare row) can be deleted, hidden or shared, never moved (main session, 2026-12-07):
       moving needs the mover let in where it lives, else a None row on it is undone by moving it to a place where
       they are Admin.
     - **Supersedes:** the default ticks (37, 100), Everyone here and the Agents row (11's parties, 106's routes and
       "no precedence", now who wins), grants as tick rows (110's word, 112's table), the Who may cells and their three
       ✕ meanings (146's and 147's ways of shutting someone out), management ticks to named parties only and the
       management listing's Manage ticks holders (162, 164: now Share at Admin; the listing stays for Hide and Move),
       the guest cap and the Guests group (186, 221), the share thing (28, 38, 103, 186's share levels), the owner route
       (54, 78), workspace ticks not coming down (88), 186's accepted residual that a several-use link can't be revoked;
       with linking dropped, every item about linking a thing into several places (unlinking and its last link, 104;
       `linkThing`'s checks, 178; Link as a workspace tick, 148: now Move) and 18's export of a thing linked in several
       workspaces; 225's default ticks for instructions and its people-only Edit (instructions now: Read for all at
       Viewer, Edit and make at `{ people: editor, agents: admin }`, one per place: `onePerPlace`, item 229; any number
       per place since 268); 227's makers, default ticks and people-only Edit for AGENTS.md files (now: Read for all at
       Viewer, Edit and Override here at `{ people: editor, agents: admin }`, the plugin's one seeded in Pi,
       `override`).
     - **Left standing, read with roles:** 146's "a member no tick gives is there for everyone let in" (let in: a rung
       that gives at least one tick on the thing); 162's workspace-managed group usable only in its subtree, its
       members changed by Share holders of the managing workspace; 173's internal ticks; 182's sources; 186's and
       220's redemption (redeem, then sign in; the inviter's note; the newcomer names themself), a redemption now
       writing a role row; 219's outcome: every people list shows every owner, now through the owner's locked Admin
       row at Pi (an Admin row passes Private), so an owner is a party with a row; 96's hidden names.
     - **No migrations** (Mario, 2026-12-06: "too big of a change"): the access tables change in place; the landing
       deploys with fresh data.

229. Its starter things on the make request are superseded by 240. DECIDED (Mario, 2026-12-05 to 07; ERNDL-1503;
     target §3, §8, §18, §19, §21): **making.**
     - **Who may make:** `make: { atLeast, for? }` on the kind (people and agents with that rung at the place, or one
       rung each, `{ people, agents }`; `for: "people"`: a person signs in, an agent asks with
       `pi__things__workspace__request`, planned with ERNDL-1280); no `make`: only its plugin makes it. Replaces Make
       ticks (`@make:*`, 114), the Make column and `makers` (10). An agent still makes only kinds that give agents a
       tick (168, standing); and 170 (a) still holds: the maker is Admin of what it made, so an agent holds what it made
       wherever the kind gives agents a tick.
     - **What may exist where** (Mario's names): `seed: { name, input }` (was `one`), `override: boolean` (was
       `stacking: "nearest"`, 75; one of it can't be hidden by itself (superseded by 235), a quiet place hides it with
       the rest); `onePerPlace: boolean` (Mario, 2026-12-07: a place holds at most one, every one on the path applying,
       Pi's first and the nearest last, hideable and hidden by a quiet place as any additive kind; `override` implies
       it; a second make or a move into a place with one is refused, "This place already has one: edit it"; superseded
       by 268: dropped, instructions any number per place); `linkable` (was `workspaces`) went with linking (Mario,
       2026-12-06); `fixed` and `leaf` stay; `madeIn` goes (a kind can't know every place it fits); no `needs` (a kind
       looks for what it needs and fails gracefully without it).
     - **Recipes stay:** an app's workspace kind is a make form in the app's terms plus `making`. No Coding workspace
       kind (Mario, 2026-12-07, replacing "Coding stays" and the Coding of 195, 211 and 216): coding tools are seeded in
       Pi (`seed`, `override`), so bash is opt-out by place (a quiet place, or Override here with bash off); the coding
       app is a global app and Pi opens with it: the coding plugin's starter pass sets Pi's Opens with once, while it
       is `null`, and records it, so an owner's later choice is kept. A place opening with another app leaves the
       coding app from its rail; one opening with a view is drawn by that view in the app's main area. A kind owns
       its view (the project screen is the project kind's view, `ProjectView`); apps read things, not kinds.
     - **The coding app's rail and settings** (Mario, 2026-12-07): its own registries (`CodingRailSections` with a
       frame-rendered `Hold`, `CodingRailRows`, `CodingRailActions`, `CodingSettings`), a things view in the rail and a
       hideable tree (per person on this device until preferences exist), one settings sheet per level (the registry's
       standard and custom sections, Other things here, From above, People, You) as a piece of the app's address, every
       rule in a headless model with replaceable views, so the look can change without touching the rules (target
       §20).
     - **`makes` is names only:** the server's list of the kinds the caller may make here; Override here's prefill is
       the kind's make form's (`MakeProps.overrides`: the one in effect from above; a quiet place's Make one here starts
       from the kind's defaults, never from a hidden one), never a field of `makes`.
     - **What a place offers:** "+ New" (`NewButton`) lists Recommended here (the `Recommended` registry: anyone
       contributes an array, keyed by place kind and optional app) then More (everything allowed, searchable, places
       and things apart); "Override here" for an `override` kind with one from above; each kind's make form holds the
       name and one Make.
     - **Also decided:** "Opens with" is tagged (`{ kind: "view" }` or `{ kind: "app" }`) and an app Opens with holds
       below (the deepest row naming an app or rooting one wins; a view Opens with stays its workspace's own); starter
       things on the make request (`makeWorkspace({ ..., things })`, a plain workspace's Start with); a private make is
       one commit (`private` in a plain workspace's or a project's make input, `shared: false` for a session); a
       coordinator session made with a project comes later, with ERNDL-726.

230. DECIDED (Mario, 2026-12-06 and 07, "Agents and things"; [ERNDL-1547 Agents work with things and workspaces](https://linear.app/earendil/issue/ERNDL-1547);
     target §6, §14, §19; supersedes 149's per-kind tools, the `HarnessSession` of 167 and 180, 183's `session.make`
     and 226's names for a kind's tools): **agents and things.**
     - **The session's objects:** every part and tool builder gets `{ here, agent, given }`: the session's `Workspace`
       and its agent thing, held as its worker; parts, kind tools and effects only while both are live (a pair only
       loading keeps what is installed for a bounded time; denied, failed or ended withdraws at once). `given` tells a
       make on the session's path whether what it made applies. Replaces `HarnessSession`.
     - **Shaping or acting:** a kind that changes what the agent is (coding tools' Durable tools, machines, model
       providers) keeps a held part (`thingHarness`, hooks while held); a kind the agent works on (notes, session
       defaults, sessions, plain and project workspaces, coding tools' make/read/switch) gives tools with `thingTools` /
       `workspaceTools`, never held, its hooks installed with the tools, no prompt sections (text that depends on things
       is shaping).
     - **One thing per call:** `getThing(Kind, thing, ctx)` opens it through the session, else at its place
       (`ThingPlace`); only the things layer's no-access denial moves on; one refusal for anything unreachable, naming
       no place. Known limit: a thing coming down to a third place where the agents have a role isn't opened there by
       id. `getThingWith` adds the tick a tool needs and its refusal.
     - **Names:** a kind's tool is its verb under the kind's agent form (`.` written `__`, `-` written `_`; names start
       with a letter so two forms never meet in one identifier), the namespace the agent form with the declaration's
       description; the harness checks every name and the first extension with a tool name keeps it; other
       always-installed tools are `<noun>__<verb>`.
     - **Looking around:** `pi__things__workspace__things` (a place's things with `may` from the rows' `ticks`, `home`,
       the override marks) and `__workspaces` (`RolePlaces`: where the agents have a role, with that role and the
       path); no list tool per kind; ids come from these or a make's answer, and each description names its ids'
       sources.
     - **Making:** `makeAsAgents` / `makeWorkspaceAsAgents` through the place's `Workspace` held as the agents, refusals
       from what the agents can see; the maker is Admin of what it makes, and an agent maker's rows outside its session
       stay after its role there is taken back (the session stays Private; ERNDL-1551's Take back lists them).
     - **Partial changes in the store's commit (Mario: "methods that are whole state changers can lead to these kind of
       races. footgun"):** any method several callers may use (a script's parallel tool calls; two people, or a person
       and an agent, changing the same thing at once) changes only what it names, merged with the stored row in the
       commit (Session defaults' `setFields`, coding tools' `switchTool`, which the Settings switches and the agents'
       tools both call); a whole-value method only where one editor owns the whole value.
     - **Mentions on the session's objects** (main session, at this item's rebase over the mentions of [ERNDL-1496
       Structured inputs: mentions that expand](https://linear.app/earendil/issue/ERNDL-1496)): a thing's mention is
       checked and expanded as the agents by opening the thing for the call (`getThing`), as a tool opens it, so a
       mention reads exactly what a tool could; nothing is held for a mentionable kind (no `holdKind`); a kind's own
       expansion gets the call's reference. The composer asks only about the mentions in its draft it has no answer for
       yet (an answer goes with its mention's leaving the draft, a sent draft's too), and about every one again on focus.

## Every app global (ERNDL-1550, 2026-12-08)

231. DECIDED (Mario, 2026-12-07; [ERNDL-1550 Anchored apps go: every app is global, Opens with picks a place's app, an
     app that can't show a place says so](https://linear.app/earendil/issue/ERNDL-1550); supersedes 207's anchoring,
     the switcher's reach and its move rule): **every app is global; Opens with picks a place's app; an app you pick
     stays, an app a place opens with hands over; an app that can't show a place says so.**
     - **No anchoring** (Mario: "anchored apps probably need to go. if an app is used for a place it can't handle, it
       needs to just tell that to the user, i think."): `appView` takes no `root`; a place picks its app with Opens with
       (holding below), and a workspace kind that wants its workspaces in an app answers `opensWith` from its `making`.
       Rejected: `root` beside Opens with (two ways to say one thing, and the switcher's reach walking the reader's
       places, a request wave on every reload).
     - **Which app draws:** `?view=` (none), `?app=` or `?pick=`, else the deepest path row whose Opens with names a
       registered app; an app's root is the top of the run naming it that reaches the target (a view or an
       unregistered app passes, another registered app ends it), the same for `?app=` or `?pick=` where the path picks
       that app, else none.
     - **Where a move inside an app goes** (superseded by 262: one rule for moves and links) (Mario, 2026-12-08: "r1
       for anchored apps ... let's just build it like that"; then "yeah fix 1550": the pick lives in the address): an app you pick from the switcher stays until you
       pick another; an app a place opens with hands over to the app the target's path picks through Opens with, else
       stays (`appOfMove`, built on the pick, so an unregistered app passes alike everywhere). The switcher and the
       tiles name a pick with `?pick=<app>`, and every move keeps it; any other app is named by `?app=`. Your pick is
       in the address, so Back, reload and a copied link keep it. Home ends it, and so does picking the app the place
       itself opens with (its entry names `?app=`); a crumb never does. A move is a crumb, `openTarget` or an app's own
       links (`AppProps.choice` tells the app how the address names it); it names its app, one push, every href its
       real destination. A target the page shows that moves keeps its `?app=` or `?pick=`. Rejected: every app keeping
       itself on every move (from Board at a board place, the crumb to Pi would show "Board can't show Pi"); every app
       following Opens with on every move (a picked Super Admin left for the coding app at every crumb on a default
       Pi); counting only the rows below the app's root (a picked app's answer depended on where it was picked);
       telling a pick by the app's root alone (no root: picked), the build's first take: a move to a place opening
       with the picked app gave it a root, and the next move handed it over though nobody picked another; dropping
       `?app=` for the page to write the pick back (a push and a replace, hrefs not the destination).
     - **The switcher:** Home, then every listed app in plugin order, named by its title (at home, not home's own); the
       trigger names the drawing app by its title. It reads page-wide holds only. `DescendantsList` and its World view
       go with the reach (no unused public API kept).
     - **Super Admin is no app anyone picks** (superseded by 232: Super Admin removed; `listed: false` stays) (Mario,
       2026-12-08: "removing super admin app registration? includes the tile on the home screen"): `appView`'s `listed: false` leaves an app out of the switcher, the app tiles and
       Opens with (and home's first app), its addresses working as before; the owner reaches Super Admin from the
       account menu's Admin and the Plugins chip (`/?app=pi.admin.app`), a non-owner never sees it. Rejected: a second
       kind of registration for apps reached otherwise (two registries the page host reads alike).
     - **An app that can't show a place says so** in its own `View` with the base's `AppCannotShow`: "<App> can't
       show <place>.", Open with its default (the target's own view, a replace: without `?app=` the path's Opens with
       may name the same app again, a loop) and the other apps as tiles. Rejected: a `handles` predicate on `appView`
       the page host checks (the app knows best: it has its props and may hold data).

## Super Admin removed (2026-12-08)

232. DECIDED (Mario, 2026-12-08: first "super admin is in my avatar page ... get rid of it", then on removing the plugin
     itself "yes, kill"; supersedes 175's Super Admin, its Plugins node and tab, and 231's way in to Super Admin):
     **the Super Admin plugin is removed.** `plugins/admin`, its app token `AdminApp` (`/v1`), its tests and bench, and
     the page helpers only it used (`AccountTreeIcon`, `useLongPress`, `/v1/web`) go. Nothing in the UI led to it any
     more (no switcher entry, tile, Opens with or account menu item). The owner's Plugins page is the chrome's
     `PluginsPage`, which the coding app hosts (`~plugins`) and the Plugins chip and Pi's Settings open (since the
     chrome's own unlisted Plugins app, `pi.chrome.plugins`, ERNDL-1838). Kept as
     extension points for other apps: the layout plugin's pane grid (`PaneLayout`, `useStoredGrid`, the tree helpers,
     `startPaneDrag`), `HostedView` and `ViewHostProvider`, `useWorkspaceDrag` and `useMoveDrop` (since gone, ERNDL-1789), `appView`'s
     `listed: false`, and the owner flag on Pi's owner row (the control plugin's admission). Stored data: none on the
     server (the plugin had no server facet or table); its grids in the browser (`useStoredGrid` records under its
     name) stay, evicted least recently used first when storage runs short; an install default naming its app is passed over (home draws
     the first listed app).
     Note (ERNDL-1792): `useStoredGrid` is gone since; a host keeps its grids in a stored page slot of its own (page.md,
     "State that outlives a component: page slots"), and the old `pi.layout.grids` records are ignored, lost once.

## Owners see and remove every person (ERNDL-1607, 2026-12-08)

233. DECIDED (Mario, 2026-12-08: "when i revoke an invite in the pi settings the users aren't offered to be removed";
     "i also don't see all users in the pi settings?"; the revoke rule "3 decided"): **the owners' All people, and
     their acts on a person, are `AllPeople`'s** (target §10). `AllPeople {}` lists every person with their roles by
     live place and their groups (owners only, one of the World's Pi-wide lists); the sign-in plugin's
     `PeopleSignIns {}` counts each person's sign-ins, joined on the page. `removePerson({ person })` removes them in one
     commit (row, role rows, memberships, marks, the links they made), and the plugins' steps for removed persons end
     their sign-ins after it (`PersonsRemoved`); the sign-in plugin's `PeopleSignIns.endSignIns({ person })` ends them
     only; both refuse an owner as the person, the caller included (one's own sign-ins end on `/me`). Removal is not
     `Person`'s: removing a person ends every hold of them, so a call over one
     could not answer. **A newcomer's person is made by the link** (`madeBy` the link's source): a revoke with
     `removePeople` retires the link for the write's cleanup, which removes the persons it made of whom nothing else is
     left (the automated sources' rule), their sign-ins ended; a link's people (`LinkRow.people`) list those it made too,
     each saying whether such a revoke removes them (`goes`). Rejected: "the link's people made by its maker" (removes
     someone who existed before); a new stored column (a version bump for the same result). Persons made before keep
     their maker as `madeBy`: All people removes them. **Only a live place keeps a person** (Mario, 2026-12-09, after a
     review found the preview and the removal disagreeing): the cleanup counts a role only at a live place, as the
     links' `goes` reads the World's live rows; a role at an archived place goes with the person, and restoring the place
     brings it back without them. Rejected: the preview reading archived roles from the store (a second, asynchronous
     read of what the World doesn't keep), and caching the roles table twice (Chord allows one cache per table).

## What the agents see where they are (ERNDL-1596, 2026-12-08)

234. DECIDED (main session, 2026-12-08, with Mario's "need to ensure the model knows exactly what is going on";
     [ERNDL-1596 Agents see where they are: their path, one kind name everywhere, which things have tools](https://linear.app/earendil/issue/ERNDL-1596),
     from a real agent's report; target §6). Adds to 230's "Looking around":
     - **The path:** `__workspaces` without `kind` also answers every ancestor of its rows' places (at or below
       `under`) where the agents have no rung, as `{ workspace, name, inert: true, path }`: no kind, no role, no
       children or siblings, as people see inert names on their own path. `RolePlaces` is unchanged (its rows' paths
       carry them); each path is walked up from the row's parent to the first step listed already. Rejected: a kind on
       inert rows (a `RolePlaces` contract change, or a `Locate` per row, for nothing an agent can use there).
     - **`toolsIn`:** each `__things` row names the code-mode namespace of the tools the calling conversation's scripts
       can call for its kind, else for its interface (every model provider shares one); absent when there is none. A
       namespace, not a promise that a tool takes the row's id (a selection may leave only `make`). Read from the agent
       the call's task phase resolved: what `api()` shows for that same agent (a selection changed while a script runs
       can reach the nested call before the script's lookups; no synchronization). Named for what it is, a namespace
       to call (Mario), not `tools`. Rejected: from the registries (they can't tell whether a part gives a namespace).
     - **What the descriptions claim:** `may` is the ticks as seen from the queried place (a tool checks again when it
       opens the thing, through the session or where it lives); `role` the effective role at that workspace; `home` a
       place on the queried place's path; an inert row an ancestor of a listed workspace. A generic thing mention gives
       the kind and id only, no claim that a tool takes it.
     - **Every field described where the model reads it:** both tools' parameters and rows carry a description per
       field (`described(schema, text)`, `/v1`: Chord's builders take no annotations; [ERNDL-1597 Chord: schema helpers
       take field descriptions, so tools explain their fields to the model](https://linear.app/earendil/issue/ERNDL-1597)
       moves them there and describes the other built-in tools), which `api()` shows beside each field's type.
     - **The `where` section names the make tools the model may use there:** `You may make things here with
       pi__notes__notes__make.`: the session's `makes` whose make tool the model is offered directly, or its scripts
       can call while it is offered code mode; read from the open harness's objects (no hold of its own). It now also
       changes with a role there, a plugin installed or removed, a one-per-place thing made there, a make tool offered
       or withdrawn (rare: the prompt cache once each; a notebook made changes nothing). Things in reach stay out of
       the prompt (a make would change it every time); `toolsIn` answers for them.
     - **One kind name:** every listing the agents read writes names in agent form; the mention block's `type`, a
       thing mention's `kind` and its text were the declared names and are now agent forms. The report of
       `sessions__agent` came from the agent's own script stripping `pi__` in one of its two branches, not from p4.

## Hiding an override thing hides its kind from above (2026-12-08)

235. DECIDED (Mario, 2026-12-08: "no, i should be able to hide it. no fallback to the one above, no? dunno"; target §3,
     §6, §8, §11, §14, §18, §20; supersedes 228's and 229's "one of an `override` kind can't be hidden by itself" and the
     `overrideNotHidden` refusal): **hiding a thing of an `override` kind from above at a place hides every one of its
     kind from above there and below.**
     - **Problem:** a place's row sheet offered Hide here on Pi's AGENTS.md files and the server refused ("This can't
       be hidden: make your own here instead"), because hiding the nearest would have brought back one further up: with
       a project's and Pi's, hiding the project's made Pi's apply.
     - **Options:** (a) no Hide here on an override kind (Open and Override here only); (b) Hide here allowed, meaning
       none of the kind from above applies there and below: the place is quiet for that kind, as a quiet place is for
       everything; (c) fall back to the next one above (Mario: no).
     - **Taken (b).** `accessHere`: a hidden switch at a place naming a thing of an `override` kind that comes down to
       it quiets the kind there: every thing of the kind from above is hidden there, but one shown there by its own
       switch (`shown: true`), so Show on one hidden with its kind brings that one back alone, and Show on the one
       hidden brings the kind back as before. One living at the place still applies; places below inherit it (their
       access builds from this one's). What applies with none: the kind's own nothing (coding tools: no tools; AGENTS.md
       files: none read, the section saying no file applies; session defaults: the first defaults: no model, the home
       folder, shared).
     - **Lists:** the rows of the kind from above read `hidden` for a Hide holder (they aren't available there), so the
       one in effect, the last row not hidden, is the one here or none: the agents' `inEffect`, `overrideStateOf`,
       `useNearestDefaults` and the server's `nearestDefaults` need no change. A Hide holder's bare row offers Hide on a
       shown override thing too; the row sheet, the thing's Settings face and the coding rail's menu offer Hide on every
       thing from above. The sheet's note says what hiding means in the kind's words (`thingPage`'s `hiddenLine`; the
       things layer's "Hidden here: none of these apply here and below." for a kind giving none).
     - **Data:** nothing new stored; a switch row keeps its shape, only what a hidden one of an `override` kind means
       changed, computed when the store opens (no such row could be written before: the refusal held for every
       caller), so no version bump.

## The agents apply and restart (2026-12-09)

236. DECIDED (Mario, 2026-12-09: "we need an agent tool to apply changes/restart server, no? so I can have a session
     in p4, tell the agent to change shit, and apply it when done"; target §6, "The control plugin's tools"; §21):
     **a session's agents apply plugin edits and restart the server through tools.**
     - **The tools:** `pi__control__plugins__apply({})` (the base's one apply path, as `p4 apply`: the plugins it
       changed and the apply's record) and `pi__control__plugins__restart({})` (supervised servers only), behind code
       mode, always installed.
     - **Who may:** the session's agents while they hold Work on This device, the server's machine, asked at each
       call: the power of a shell there, where `p4 apply` and `p4 restart` run. No person's approval per call (an
       owner's turn was p3's rule): an agent with Work on that machine has a shell there already. Rejected: admitting
       the session's worker on the owner's `pi.control.plugins` (it streams the whole plugin view, admitted per
       principal, not per call); a separate object, `pi.control.agent-plugins { session }`, plugin-internal, answers
       the tools.
     - **The restart's run goes on after it:** the restart's call answers only after the restart. It waits for its
       worker's end (the server's close stops it) and, replay safe, runs again on the next worker, where a server
       started later than the one it memoized before asking means the restart happened: it answers without asking
       again. Rejected: answering at once (the run went on into the closing server: its next model request failed on
       the closed link, the run ended there).
     - **Known limit, the owner's too:** an apply that reloads the control plugin's own server code replaces the object
       the call waits on; past the old object's drain the answer is lost. A rollout that already started goes on, an
       apply still queued behind it is cancelled, and the call can't tell which was its own: the tool says only that,
       as no failure (`{ kind: "replaced" }`: check the Plugins page for the latest record and pending changes).
       Rejected: retrying the apply, or taking the last record as this call's (another apply's may be it).

## A hung base recording holds no apply (ERNDL-1668, 2026-12-09)

237. DECIDED (main session, reversible; Mario: "fix 1668"; target §2): **each base's recording has a deadline of 3
     minutes; past it the base is not compared and the apply rolls out.**
     - **Problem:** before its rollout an apply waits for the bases' comparison: the page's base build, then each Node
       base's scan in Chord's base child. Neither had a deadline of its own, so one hung scan or build held every later
       apply in "comparing the bases" until a restart.
     - **Options:** (a) a deadline on each scan and on the page's build, a late one not compared with why and tried
       again at the next apply; (b) the apply goes on without the comparison after a bound, saying the bases weren't
       compared. (b) keeps a hung child alive and loses what (a) keeps: the bases that did record are still compared.
     - **Taken (a).** A scan's deadline ends its context: Chord kills the base child, the base is kept failed ("the
       scan took longer than 180 s", told only by the deadline's own rejection: a recording that failed after its scan
       answered keeps its error) and scanned again at the next apply. The page's build is the web surface's one build,
       which p4 does not end (no Chord change): past its deadline, counted once, every apply stops waiting for it,
       answers it not compared (reported once) and the scans start; the apply's page step fails its host without
       waiting for that build (Chord's step would wait for it, holding every apply queued behind), so its plugins stay
       dirty and an apply after the build publishes them; the build's record is added when it ends, and the next apply
       compares it.
     - **From the recording's start:** the page's deadline counts from when the recording starts (the first apply, or
       the owner holding the plugins view), not from the build's start: a page request may begin the build earlier
       inside Chord's web surface, which tells no one when. Knowing it would take a Chord change; the cost is that the
       first apply after such a request waits a full deadline, though the build began earlier.
     - **The number:** measured on an idle machine about 0.4 s for the page's build and each scan; under the gates'
       load the worst seen was 50 s. Three minutes is well above that; a hang holds an apply at most two deadlines
       (the page's, then the scans behind it).

## CLAUDE.md where no AGENTS.md is (ERNDL-1629, 2026-12-09)

238. DECIDED (David, ERNDL-1629; amends 227's names): **a folder's file is the first of pi's five names;
     `CLAUDE.md` where no `AGENTS.md` is.** In the global folder and in every folder of the walk alike, the first that
     reads of `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`, as pi's
     `loadContextFileFromDir` takes them. Why: a project with only a `CLAUDE.md` gets its instructions in p4 as in pi.
     The loads watch every one of the names, so a `CLAUDE.md` created or edited reaches the next request.

## A project makes only its Session defaults (2026-12-09)

239. DECIDED (Mario, 2026-12-09: "project workspaces should not create an instruction thing by default, just session
     defaults"; supersedes 225's "Starter things"): **a new project comes with its Session defaults alone**, fixed, made
     in its own make commit; no empty "Project rules". Instructions at a project are made by people in its Settings
     (+ New here) like anywhere else. Why: an empty instructions thing in every project is clutter nobody asked for.
     A workspace kind's `making` still names starter things (`fixed: false`) where a kind wants them (205).

## No plain workspace kind (2026-12-09)

240. DECIDED (Mario, 2026-12-09: "we should remove the plain workspace"; supersedes 229's starter things on the make
     request): **the things layer declares no workspace kind but Pi.** `pi.things.plain` goes with its make form, its
     agents' make tool and its recommendations; `/v1` no longer exports `Plain`. Pi, projects and sessions are the
     built-in workspace kinds; a plugin that wants a place to hold things declares its own workspace kind (target §8).
     - **No starter things on a make request:** `makeWorkspace` takes no `things` and `StarterThing` goes (its one user
       was the plain workspace's "Start with"); what a workspace starts with is its kind's `making`'s (195, 205). The
       `Workspace` contract and the store's object move to their next versions.
     - **Workspaces of a removed kind stay:** no migration; they are answered as a workspace kind no plugin registers
       (readable with everything in them, no new workspaces below, not moved; target §8), as an uninstalled thing
       kind's things are (184).
     - **The backup's "new Pi"** is one with no session anywhere: a workspace of another kind leaves it new.
     - **Tests** use the test kinds instead: tests on an in-process host the area (`test.area`,
       `test/things/kinds.ts`), tests on a real server the places test plugin (`/v1/testing`'s `Place`, its
       plugin `TEST_PLACES`, with a make form and a make tool).

## Subagents (ERNDL-1631, 2026-12-09)

241. DECIDED (Mario, ERNDL-1631): **the main conversation is a choice on the agent thing: A's `main`.** Stored on A's
     row (the server the one writer, Durable's root at the make and for sessions stored before), changed with `setMain`,
     followed by the worker in `SessionSettings` like a conversation's model and location; no Durable document of its
     own. Pages read it from A and draw nothing of another conversation until A answers. "Main only" is a
     conversation's record (`owner` unset), never its id. Why: a fork of main gets a new id; every place that assumed
     main = 1 would act on the wrong conversation, and the server already holds the session's choices.
242. DECIDED (Mario, ERNDL-1631): **the subagents' registry is A's per-conversation rows**, with no Durable document of
     our own for what the server holds. On his behalf (the main session, ERNDL-1631): a subagent's row of choices
     carries its name, unique in the session (index `by_name`), the entry a fork read up to (`forkedAt`) and a one-shot's
     reply schema, beside its model, location and tools allowlist; `addAgent` registers it with those first choices in
     one write, for the session's agents only; whether it is archived is its conversations row's (`archived`, the one
     place: A's two lists split by it and the worker follows it). The spawn's order: the Durable conversation (idle,
     nothing submitted) and its anchor, then A's row, then the task. A spawn cut off before A's row leaves an idle
     conversation and its anchor that no row names; the worker ends such anchors when the harness opens.
243. DECIDED (Mario, ERNDL-1631, from ERNDL-726: "single shot codemode agent() should get a tool to return its
     structured response that automatically terminates the run"): **a one-shot subagent with a schema answers through
     `reply`**, a direct tool of its conversation alone whose parameters are the schema: Durable checks the arguments as
     for every tool, a valid call ends the run, and `answer` gives the value as `result`. A run that ends without it is
     asked once more ("Call the reply tool with your result; your answer must be its arguments."); a second run
     without it answers its last text and no result.

## The AGENTS.md files a session reads, shown in its Settings (ERNDL-1629)

244. SUPERSEDED by 247. DECIDED (David, ERNDL-1629): **seen from a session, the AGENTS.md files' Settings part shows the files the
     session's main conversation's agent gets now in one row under the switches, read only, from a worker object.**
     One `TextRow` (`whole`) lists them, one path a line, in prompt order, each path whole and wrapped, the home of the
     machine it was read on shown as `~`. One line under the switches instead for "Reading…", a failed read, "No
     AGENTS.md files apply here." when none is held or none is found; Not available when the object can't be held. At
     Global or a project the part shows only the note and the switches. Why one row: the paths say where each file
     comes from, so a list per switch added rows without telling more.
     - **Only under the thing in effect:** the read names the AGENTS.md files thing it comes from (the agents' nearest
       held one); seen under another (a nearer one overrides it), the part says in one line that a nearer setting
       applies instead of showing files that are not this thing's.
     - **Where it comes from:** `PromptContext` (`pi.prompt.context`, plugin-internal), served on the session's worker
       and admitted with `admitBySessionAccess` (anyone who may read the session). Its `agentsFiles` are what the
       worker's loads read for the conversation's location, by the switches of the nearest AGENTS.md files thing the
       agents hold: the same read a request takes. It reads again on every watcher report, a switch turned, a change
       of what the agents hold or of where the conversation works: no timers. One local object per conversation
       follows them, however many people hold the context.
     - **Why a worker object, not a report to the server:** nothing is stored, and a holder always sees the worker's
       current read, which is what the agent gets; a report would be a copy that goes stale and needs a table.
     - **The cost:** holding it wakes the session's worker, as the transcript does. Subagents' files later.

245. DECIDED (David, ERNDL-1629), pending Mario's yes for the Durable part: **an AGENTS.md file's prompt section is
     keyed by the file's full path, prefixed with its machine's name on another machine than the server's.** The part
     gives a heading section (`project_context`, "Project-specific instructions and guidelines:", or the one line "No
     AGENTS.md files apply here.") and one untagged section per file the worker's loads know at any place. A file read
     on This device (the server's machine) is keyed by its plain path; one read on another machine by `<machine
     name>:<path>` (`gpu:/Users/david/.pi/p4/AGENTS.md`), the name people gave the machine, as the agents hold it (a
     rename changes the keys: accepted). A request renders the sections of its conversation's files and leaves the
     others out. Why path keys: with numbered keys a file inserted in a middle folder shifted every later file into
     another section, re-sending them all; keyed by path, an edit or a new file sends only that file's section, and
     the model's update line names the file. Why the machine: two machines may have a file at one path (the same home
     path on both), which then needs two sections. What replaced the count: the loads keep the set of keys
     (`AgentsLoads.keys`, merged in prompt order) and tell its changes (`onKeys`), so the part is given again with a
     section more or less; a file gone from every place drops its section. Durable takes any non-empty key for an
     untagged section (the tag-name pattern only for tagged ones), which is the part needing Mario's yes.

246. DECIDED (David, ERNDL-1629): **no "none" lines in the prompt; a load reads again as soon as a watcher reports.**
     With no AGENTS.md file for a conversation the heading section `project_context` is left out, and with no
     instructions text left `workspace_instructions` is too: nothing is sent, as pi does. The one-line "none" texts
     kept those sections present because a section that came back out of order made Durable re-send the whole prompt;
     since Durable appends a section that comes back, that reason is gone. The page keeps its own line ("No AGENTS.md
     files apply here." in the Settings list). A load reads again in the background at each watcher report (every
     switch on, one read at a time, one more when a report came during it), not at the next request: a request's
     sections are fixed before they render, so a file created between two requests found only at the second's render
     reached the model a request late.

247. DECIDED (David, ERNDL-1629; supersedes 244): **the AGENTS.md files' Settings list comes from the server, at every
     place.** The list under the switches shows the files an agent there gets: in a session its main conversation's,
     at a project or Global a new session's, where its Session defaults start it (else This device's home).
     - **From the server, never the worker** (Mario, Armin and David, 2026-12-10: completion and UI data never rely on a
       session's worker, so they work before a session exists, as the skills in a first message will). The page holds
       `AgentsFilesList { workspace, machine, folder }`, admitted by the machine rule; one server-local
       `AgentsFilesAt` per location reaches the machine through the keeper, watches the candidates and looks again at
       each report, for every holder. `PromptContext` on the worker goes, and Settings no longer wake a worker.
     - **The switches applied on the page**, from the thing in effect at the place as the reader sees it. The agents'
       nearest held thing differs only where roles differ (a None row on a nearer thing for the agents): accepted, as
       the line then names the wrong thing in a rare case, against asking the server what a session's agents hold.
     - **Checked, never read:** a file's size, through a link, says whether it counts; no file's text passes through
       the server. Only an absence means no file; a machine that fails a check otherwise fails the look, so a lost
       connection never shows as fewer files. The prompt still reads its own files on the worker (`loads.ts`,
       unchanged).
     - **Full paths:** the list shows each file's path as the prompt names it, no `~` for a home: one value, nothing
       to resolve per machine.
     - **Simple over rare cases:** a list that failed (a machine down at the first look) looks again only at the
       keeper's next change or a later holder after the linger, with no retry timer; a stalled remote may hold up a
       reload until its connection is declared lost.

## The plugin API: contracts as entry points, the things layer in the base (ERNDL-1704, 2026-12-10)

248. DECIDED (Mario, ERNDL-1704): **a plugin's public API is its contract files; built-ins and third-party plugins use
     the same API, with no internal tier.** `@earendil-works/pi-roam/v1`, `/v1/server`, `/v1/worker`, `/v1/web` and
     `/v1/testing` export the base's own names and the package roots p4 pins (Chord's root less its raw definers,
     Durable's, pi-ai's and pi-schema's whole), one instance per process. A built-in plugin's `contract.ts` and
     `contract.<facet>.ts` are `@earendil-works/pi-roam/v1/<plugin>` and `/v1/<facet>/<plugin>`, through four `exports`
     patterns in `apps/roam/package.json`; nothing is generated. A plugin importing another's contract gets it bundled as
     a tracked copy (Chord's build resolves an API subpath that is no host package through the patterns), so an edit of
     a built-in's contract is a reload of its importers, never a restart. What must be one object across copies is
     named: a registry by Chord, a React context by `namedContext(name, fallback)` (`/v1/web`). `test/api-surface.test.ts`
     holds the boundaries (the entry points reach only `src/`, the base imports no plugin but in `/v1/testing`'s helpers,
     no plugin's production code imports by path outside its folder); a plugin's test imports its own files, `/v1*`
     (`/v1/testing` among them) and the shared helpers under `test/`, which import no plugin's file. Why (Mario):
     reloads stay leak-free with no module maps to keep by hand, and what we ship in `/v1*` is what we support.
     Supersedes 172's built-in kinds through `/v1` and its cost, 174's base input of the built-in kinds' contracts, 120
     addendum 2's `/v1/server` re-exports and 135's `/v1/worker` export of the things plugin's worker contract.
     SUPERSEDED IN PART (Mario, 2027-01-01): a plugin outside Pi Roam copies the contract files of the Pi Roam it was
     written for, from the package in its `node_modules` or the version its `package.json` names, 1.12.0 at least: Chord's
     `docs/decisions.md`, "Published contracts come from the package a plugin was written for"; base.md, "The Pi Roam a
     plugin was written for".
249. DECIDED (Mario, ERNDL-1704): **the things layer is the base's** (`apps/roam/src/things`, served by the core facets
     `pi.things` on the server and the page): the definitions behind `plugin()` (kinds, interfaces, workspaces, roles
     and ticks, marks, selections), the runtime plugins call (`thingServer`, `thingPage`, hooks, lists) and its server
     side (the store, tables, caches, access rules, server objects), exported from the base's entry points; the store
     (`ThingsStore`) is internal to the base. The things plugin keeps its pages and components (Settings, Share, the
     dialogs, the person and group pages) and its catalog (`/v1/things`). Why: as a plugin bundled into every importer,
     its contexts and module state would be one per copy. Its names stay `pi.things.*`.
250. DECIDED (the main session on Mario's behalf, ERNDL-1704): **the harness owns what a kind gives the agent:**
     `thingHarness`, `thingTools`, `workspaceTools`, `SessionObjects`, `defineTool`, `getThing`, `makeAsAgents` and
     their registries (`pi.harness.parts`, `pi.harness.interface-parts`, `pi.harness.kind-tools`) are the harness
     plugin's worker contract (`/v1/worker/harness`), and the agents' things tools are its extension
     `pi.harness.things` (namespace `pi__things__workspace`, the `Workspace` contract's agent form, unchanged), their
     cards its web facet's. Registries live in memory: nothing stored changes.
251. DECIDED (Mario: a generic record; its shape on his behalf, ERNDL-1704): **records any plugin binds to a thing,
     with owners.** `ThingRecords` (`/v1/server`) reserves and commits a row (`owner`, `token`, `thing`) on the things
     store's transaction line, atomic with the thing's make; the table keeps its stored name `pi.things.secrets` at
     version 3 (an `owner` column, every older row the secrets plugin's; migrated, old stores tested). When the thing
     is retired, `pi.things.retire` runs after the kind's `deleted` each record owner's `ThingCleanups` step, waiting
     for an owner's step until its plugin contributes it. The things layer knows nothing of what a record holds; the
     secrets plugin is its first owner (target §15). Replaces the things store's secret records.
252. DECIDED (the main session on Mario's behalf, ERNDL-1704): **`PersonsRemoved`**: every plugin's step for persons
     removed from the Pi, run by the things store's job after the commit that removed them (stored name
     `pi.things.sign-out` kept), the job waiting until some plugin contributed one. Kept apart from `ThingCleanups`: no
     stored row names whose step a removed person needs, and it runs after the commit, not inside a thing's
     retirement. End sign-ins is the sign-in plugin's act: `PeopleSignIns.endSignIns({ person })` (owners only,
     refusing an owner's sign-ins), no longer the things store's. Replaces the sign-in plugin's sign-out hook.
253. DECIDED (Mario, ERNDL-1704: "why is anything model related in things?"): **a make's requirements are generic:**
     `answer` (checked in the commit) and `check` (the workspace kind's own question, run as the server just before
     the commit). The sessions plugin supplies its model check (`modelOfferedCheck`, `/v1/server/sessions`) and its
     refusal `modelNotOfferedHere`; model choices, thinking levels and provider ids stay the harness's and the
     providers'. Replaces 203's `model` requirement.
254. DECIDED (the main session on Mario's behalf, ERNDL-1704): **`appView`'s `frame?: "own" | "app"`** replaces an
     app's three chrome flags: `"own"` the app draws the page's top bar and the account; `"app"` the app says whether
     the chrome shows, with `useChrome(visible)`. An own bar without the own account (only test apps used it) is gone.
     `useChrome` is the chrome's (`/v1/web/chrome`); the context it reaches the frame through, `ChromeChoice`, the
     chrome plugin's own (a named context, not exported; ERNDL-1789).
255. DECIDED (the main session on Mario's behalf, ERNDL-1704): **the invite address is the base's:** `INVITE_PATH`,
     `/_p4/invite/` in `/v1` (beside `SIGN_OUT_PATH`), the page behind it served by the sign-in plugin, whose `invite`
     provider keeps only its title. Links made under the old address stop working (no redirect: links expire, and
     the test instance's data may be reset).
256. DECIDED (Mario, ERNDL-1704): **host packages:** `react-dom/client` is one; any other path of a host package
     (`@base-ui/react/menu`) is refused by Chord's build instead of bundled as a second copy, and offered on request (a
     base change).

## Skills (ERNDL-1702)

257. DECIDED (David, ERNDL-1702, from Mario 2026-12-07 and the call with Mario and Armin 2026-12-10): **skills work as
     the AGENTS.md files do: a kind with switches, found on the session's machine by the server, listed in the prompt,
     read with `read`, named with `@`.**
     - **The kind:** `pi.prompt.skills` (`SkillsKind`, in the prompt plugin's contract, `/v1/prompt`, beside
       `AgentsFilesKind`), an `override` kind seeded in Pi, as AGENTS.md files: two switches, user skills and project
       skills, each on by default. It replaces the planned kind with one `folder` per thing.
     - **From the session's machine only** (Mario, 2026-12-07: skills come from the env): `~/.pi/p4/skills` and
       `~/.agents/skills` there; the working folder's `.pi/skills` and `.agents/skills` from it up to the git root. pi's
       own `~/.pi/agent/skills`, other agents' folders, settings' paths and packages are not read, and no trust is
       asked. pi's discovery and frontmatter rules; project skills win a name, as in pi, but only among those the
       switches turn on: the server lists every skill either switch could give, several of one name too, and whoever
       holds the list (the page's `@` and Settings, the worker's section and mention) applies the switches first, then
       keeps the first of each name (`offered.ts`). Picked on the server before the switches, a project skill switched
       off would still hide the user's of its name, and nothing of that name would be offered.
     - **From the server, never the worker** (the call, 2026-12-10: completion and UI data come from the server, so they
       work before a session exists): `SkillsList { workspace, machine, folder }`, admitted by the machine rule for people
       (Use) and a session's agents (Work), over one `SkillsAt` per location that follows it as `AgentsFilesAt` does
       (`location-lists.ts`, shared). The worker holds the list for each place its conversations work at and renders
       the section from it; the composer's `@` holds it at the place it starts at, the start screen's too; Settings
       lists it at every place. The server reads each `SKILL.md`'s frontmatter (name and description need it); the
       plugins have no YAML library, so `skill-file.ts` reads the part of YAML skill files use.
     - **The read tool for now:** the section is pi's own text with the read tool, the agent reading a skill's file
       itself; no tool of its own (Mario may ask for one later). A skill mention (`pi.prompt.skill`, subject `{ name }`)
       expands on the worker to pi's skill block, read through the conversation's tools' environment: the skill of
       its name the skills thing the agents hold offers, so a mention names the file `@` offered; a skill kept from
       the model's list (`disable-model-invocation`) is offered by `@` too.
     - **Simple over rare cases:** ignore files are not read, and a skill reached twice through a link counts twice (the
       second as a name taken); a `.git` made above the working folder later moves the walk's end only at the next
       look a watcher's report or the keeper starts.

## Prompt templates (ERNDL-1717)

258. DECIDED (David, ERNDL-1717): **prompt templates are found as skills are, but only a person uses them: a kind with
     switches, found on the session's machine by the server, picked with `/` at a message's start, filled in at the
     send; never in the agents' prompt.**
     - **The kind:** `pi.prompt.templates` (`TemplatesKind`, `/v1/prompt`), an `override` kind seeded in Pi ("Prompt
       templates"), two switches (user, project), each on by default; its store and server are the skills' own code
       (`switches-store.ts`: one store per kind, both kinds served by the same function).
     - **From the session's machine only:** `~/.pi/p4/prompts` and the working folder's `.pi/prompts`; pi's rules
       (direct `.md` children, the file's name, `description` else the first line, `argument-hint`); project templates
       win a name among those the switches turn on, settled by the holder after the switches, as for skills (257).
       Other agents' command folders are not read.
     - **From the server:** `TemplatesList` over `TemplatesAt`, as skills (`location-lists.ts`); the list carries no
       template text: the worker reads the file when it fills a template in, so a list frame never carries bodies.
     - **At the send (option 1):** a text starting with `/` at its first character goes through the mentions plugin's
       slash rewrite (`SlashRewrites`), given by the prompt plugin: the templates thing in effect and its switches
       decide, the location's `TemplatesList` is held for that send only (no list is held while no template is sent),
       the file read through the conversation's environment and filled in with pi's argument rules, replacing the
       whole text. The rewrite lives with the mentions because it moves them: a chip in the arguments lands where its
       argument first lands, or in the line of unused arguments after the text (kept, where pi drops them), so it is
       stored once and expanded as usual. Not found, no machine, no Work or an unreadable file: sent as typed, as pi;
       a refusal would only repeat what the menu showed.
     - **No chip on the page** (decided with the UI team, 2026-12-11): a plain-text completion of the composer's parts at
       `/` with `position: "start"` (`template-completion.tsx`), so a `/` inside a sentence is never a template; a pick
       inserts `/name ` and the arguments are plain words after it. The menu shows the argument hint; skills stay chips
       at `@`. A text completion is given the composer's own place (`TextSourceProps.scope`) so the start screen lists
       the templates of where the new session will work.

## What a Settings face shows by kind and by app (ERNDL-1699, 2026-12-11)

259. DECIDED (Armin, ERNDL-1699, from Mario's inventory of every kind's Settings): **a kind says what its Settings face
     shows around its parts, an app what it still wants of Manage; the face shows the intersection with the ticks.**
     - **The kind's `face`** (page-side, no data change): `thingPage(..., { face: { share?, manage? } })`,
       `interfaceHeading(..., { face })` as the default of every kind implementing the interface (a kind's own wins,
       part by part), `workspacePage(..., { face })`. Derived when left out, so no built-in needs one: **Share where
       the kind has a view of its own** (content: Notes, a guestbook, a future canvas; every kind without a view is
       configuration, shared through its place), **Manage Delete alone for an `override` kind** (one is made where it
       applies; moving it makes no sense), Move and Delete for any other; a workspace kind Share and every row. Model
       providers and machines say `share: false` on their interface's heading all the same.
     - **The app's `manage`** on `Settings`: the coding app passes `["opensWith", "inheritThings"]`, since its rail's ⋯
       and the Here sheets carry Move, Archive and Delete; the game lab, the session view and pages with no app pass
       nothing and keep every row.
     - **Rules with no declaration:** Opens with on a thing only with two views or more; a fixed thing's 🔒 line right
       under its head, never a Manage heading over it (nor over nothing at all); Inherit things moved out of Manage to
       between Here and the From groups it turns off; the invite sheet offers no thing whose kind's face shows no Share.
     - **Accepted for now (Mario's open question 1):** with Share gone from a login or a machine, a None row on it ("keep
       one person or one session's agents off it") has no UI there. If it is needed, a small "Keep someone off" row for
       Admins, not the whole Share section. Backup is handed on through Admin at Pi (question 3).
     - **With it:** a Settings face has one way up ("‹ <place> Settings": a thing's to the place it is seen from, a
       place's to its parent, none at Pi; one step, not the removed breadcrumb, ERNDL-1592); a model mention's chip
       opens its provider's Settings face at the composer's place; the coding rail groups a level's things as a place's
       Settings face does (`groupRows`, one pure rule in `/v1/web`), a group of several a line like a place's with its
       fold.

## Groups renamed, removed and invited into from their page (ERNDL-1664, 2026-12-11)

260. DECIDED (Mario's issue, [ERNDL-1664 Groups: rename, delete and invite from the group's
     page](https://linear.app/earendil/issue/ERNDL-1664); the main session on the plan): **a group's manager renames
     and removes it, and invites into it from its page.** Amends 178 and 208 (a group's name never changes; no group
     removal).
     - **Who:** whoever passes the manager check (`AccessRules.manages`): Share at a workspace-managed group's
       workspace, an owner for one the people manage, nobody here for a provider's or a plugin's. The same check as its
       members' changes; checked again at the write's turn.
     - **Rename on `Group`** (`renameGroup({ name })`, given by the one tick `change`, now labelled "Manage the group").
       `Group.info` is the group's row read live, starting from the row the first admission read and keeping the last
       row read until a removal's denial lands (never an invented name or manager); the admission's decisions are made
       at its first allow and kept, so a rename admits nobody again. A rename is a label, as a person's: the World
       patches keyed lists and Locate; open invite-link and Pi-wide lists are recomputed as on other label changes; no
       group view is asked (only a group made or gone changes presence). Rejected: a second tick for rename and removal
       (always granted with `change`).
     - **Removal on `Workspace`** (`removeGroup({ group })`, Share, beside `makeGroup`): Share there (any workspace
       where the caller has Share) and the manager check. A removal ends every hold of the group, the caller's too, so a
       call over `Group` would be rejected in flight though it committed (the reason `removePerson` is `AllPeople`'s).
       It takes the memberships, every role row naming the group and the invite links joining it (the cleanup's
       `removeGroup`); its members stay persons. Rejected: `Group.removeGroup` with the page reading `revoked` as
       success.
     - **Invite from the page:** the group page's Invite link opens Share's invite sheet at the place that invites into
       the group (the managing workspace; for a people-managed group the place the page is seen from), with the group
       and its role there chosen to begin with (Participant without one), and lists that place's open links joining the
       group, each with Revoke. A link made at a place below that joins the group shows in that place's Share and the
       owners' All invite links, not on the group page (no list of a group's links across places). Delete sits under
       Manage and asks once the members are known; after it the page opens the Settings of the place it was seen from.
       The Invite link row waits, disabled, until the group's role at that place is known.
     - **Nothing stored changes:** the rename writes the groups table's `name`; the contracts move (`Group` 4,
       `Workspace` 3, the things store's 10).
     - **A thing's name too** (ERNDL-1744): a thing's name is read live as a group's, never admitted
       (`ThingAdmission` is `{ caller }`; the object's `name` derives from what its admission reads already: the
       caller's answer in `Gives`, which a rename patches, and the server's thing row). With the name in the admitted
       value a rename changed every holder's admission, so Chord rebuilt the object: its factory ran again, its calls
       not committed were refused `unavailable`, and its holders were re-bound, every row of their lists a new object.
       A rename now re-admits nobody.

## Every group has a home (ERNDL-1723, 2026-12-11)

261. DECIDED (Mario, "locate, i suppose", on [ERNDL-1723 A workspace-managed group with no role row shows "Not
     available" to its own Admin](https://linear.app/earendil/issue/ERNDL-1723); the main session on the plan):
     **a group's page opens at its home for its manager, its members and the owners, with a role anywhere or not.**
     Amends 208 (a group is located by its row on the path).
     - **The problem:** `Locate` placed a group only by a role row of its own on the path, so a group with none (made
       without one, its last role taken away, the place it had it in deleted) was "Not available" to everyone, its
       manager included, for every kind of manager.
     - **The home:** a workspace-managed group's managing workspace; Pi for one the people, a sign-in provider or a
       plugin manage. There, with no people row for the caller (none of its own on the path, a None row, or the caller
       not present), `Locate` answers `placement: "group"` with the group's info (`{ group, name, managedBy }`, as
       `Group` has it), the path's rows inert where the caller isn't present. Anywhere else, and with a people row, the
       answers stay as they were.
     - **Who:** `Group`'s admission without its meeting route (`groupAccess` with no meeting): the server, its manager,
       its members, the owners. One who sees it only by being present where it is present reaches it from that place's
       people list; keeping that route live at the home would need the World to file the home's answer under every
       place the group has a row (a role row asks only the lists at and below its place). Rejected: a role row given to
       every group at its making (a removed role, a deleted place still leave it without one; and a role it was never
       meant to have).
     - **The page:** the same group page; Used in is the role at the place it is seen from, "No role" at its home a
       normal state; left out for a reader not present there. A member's Open their page shows only where `Locate`
       places them from there. A list of every place a group has a role is not built: [ERNDL-1728 Group page: Used in
       lists every place the group has a role](https://linear.app/earendil/issue/ERNDL-1728).
     - **A member's own groups open it** (review round 1; Mario, "(a) is fine"): `Person.groups`' rows carry the
       group's `home` (its managing workspace, else Pi's id), and the person page's and `/me`'s group rows open the
       group there. A member present nowhere can't hold Pi's `Workspace`, and `Locate` gives the empty workspace id no
       home, so Pi's id comes with the row, read by the server. Rejected: opening only workspace-managed groups from the
       list (a member present nowhere stuck for the rest); a page-wide Pi id object (broader than this needs).
     - **Share's `opens`** of a group row uses the same home predicate as `Locate` (`groupAtHome`), so Share offers
       a group's page wherever `Locate` opens it.
     - **Nothing stored changes:** `Locate`'s answer gains the placement; the contracts move (`Locate` 3, `Person` 2,
       the things store's 12).

## App links and one rule for moves (ERNDL-1736, 2026-12-12)

262. DECIDED (Mario, on [ERNDL-1736 App links: a target's address in the app drawing the page, adopted by the built-in
     apps](https://linear.app/earendil/issue/ERNDL-1736)): **one rule for moves and links; a link never reads while it
     renders.** Supersedes 231's move rule.
     - **The rule** (`appOfLink`): a move or a link to a workspace whose own Opens with names a registered app opens in
       that app; anything else (a workspace without one, a thing, a person, a group, a Settings face) stays in the app
       drawing the page, which shows it as it chooses. `openTarget`, an app's links and the coding rail's rows follow
       it; `appOfMove` (the app a target's path inherits) is gone. So an app named by the switcher's `?app=` lasts until
       a move reaches a workspace opening with another app. Rejected: two rules (links by the place's own Opens with,
       moves by the inherited one): inside an app drawn by `?app=` (Herd) a mention opening a session left for the
       coding app while the app's links stayed. The cost: from the coding app a move to a place below a game lab no
       longer lands in the lab; the lab itself does.
     - **Only workspaces open with an app:** a thing never does; the app drawing the page shows it as it chooses, not
       bound to the thing's registered views.
     - **The rail's "Open in <App>" below a place opening with another app goes:** a session below a game lab is reached
       in the lab by opening the lab. Rejected: a public "path's app" helper for it (one more name for one menu item),
       a walk of its own in the rail (the base's rule twice). "Open in Coding" on a row whose tap leaves the coding app
       stays.
     - **No reads at render** (superseded by 265: links are arrival addresses by the target's ids, resolved on
       arrival; `useAppLinks`, `useOpenAppLink` and the page host's pending open are gone. Mario: a broken page must
       not bombard the server): nothing below the page bounds the holds it makes (references in use are never
       capped; the server admits every hold), so a link that read per row would be a server object per row. A list's
       links come from the rows its caller holds (`useAppLinks`, once per list, reading nothing); a target known by
       id alone opens at the click (`useOpenAppLink`, one `Locate`; the page host's pending open joins a repeat of the
       same target, for `openTarget` too). Rejected: a hook per target holding
       its `Locate` (one per rendered row), a link filled on hover (no case needs it yet).
     - **Names** (superseded by 265 but for `appOfLink`, which stays the arrival's rule; Mario): `appOfLink`,
       `AppLinkTo`, `useAppLinks`, `useOpenAppLink`; "app link" in names.md.

## Deleting a thing: the running calls (ERNDL-1251, 2026-12-13)

263. DECIDED (the main session, Mario leaving both to it, then Mario asking for it built: [ERNDL-1251 Deleting a
     thing: option R in the things layer](https://linear.app/earendil/issue/ERNDL-1251)): **165's running calls, built
     (target §22 step 3).**
     - **Counted per thing and per workspace.** Every method of a kind's object counts under its thing and under the
       workspace it is held in, and the things store's `made` calls the same way; a removed thing's retirement, a
       removed workspace's own `deleted` and its `workspaceGone` telling run again after the calls under their id that
       ran beside them, until a run had none. Rejected: per thing only, leaving the per-workspace writes (a session's
       agent thing writing its session's row, a kind's per-workspace rows written through a call on a thing held there)
       to the "update existing rows" rule: a call inserting such a row is not covered by it. The cost: one more map
       update per call: about 95 ns per call for both, 24 ns of it the workspace's, within the budget of 150 ns
       (`bench/deletion.ts`, idle machine); per call about 360 bytes over the call unwrapped (the reaction to its
       answer that ends the count, and each id's map entry added and dropped), no entry object (a count is a number per
       id while calls run under it); per held object one wrapper per method (about 380 bytes for 6 methods,
       `bench/things.ts`); per server reference one live read of its holder workspace's line. Rejected: keeping ids
       whose calls ended for reuse (it saved about 160 bytes per call repeating one thing but cost about 120 more going
       round many, measured with the bench's rotating calls), and an `async` wrapper (about 430 bytes per call). An
       older holder's replacement of a removed method counts from its entry until it settles, however many current
       methods it awaits.
     - **One set per server process**, made and served (base-internal, `pi.things.calls`) by the things layer's facet,
       base code never reloaded live: a kind plugin's reload keeps the counts, so a call draining on the old code is
       still waited for. Rejected: counts per kind plugin generation, which lose a draining call when the things layer
       and the kind reload together, and a separate base registry beside it (the things layer is the base now). Only a
       test reloading `pi.things` starts fresh counts.
     - **Each kind's contributor object reads the counts' registry, once per load of its plugin**, and that load's
       thing objects use its reference, reading its value at each call: the contributor reloads with the kind's
       plugin, so the reference never outlives the objects using it. Rejected: a registry read in each thing object's
       factory (a declared dependency per attempt: about 780 bytes per held object, measured), and one count at module
       level (outside the facet that serves it). Chord exposes no host to key a table of its own by.
     - **A spared call is why the count follows the handler, not the abort:** a call that committed before the removal
       is spared by the denial (Chord's "a call that committed answers"), its context not aborted, so its later writes
       land after the clear; the count holds the run until its handler settles. A call that had not committed is
       rejected and aborted, its writes cancelled.
     - **Long calls are a limit, accepted:** a long call on a thing held in a workspace holds the workspace's cleanup
       until it ends (the job waits; nothing blocks). Rule: a method never waits for its own thing's or workspace's
       retirement.
     - **A gone holder workspace denies the server**: a server reference held in workspace W to a thing living
       elsewhere is denied once W's line is gone, so no call writes for W after its cleanup. Rejected: counting alone
       (W's jobs have finished; a later call starts a new write).
     - **`made`'s writes are a rule, not machinery**: `made` writes rows keyed by its thing and touches
       per-workspace rows only as updates of rows still there; it is retried, also after its thing moved out of a
       workspace that went since. Rejected: holding a workspace's cleanup for the pending makes of things that lived
       there (their retries and restarts too): machinery for a case no kind needs. `making` likewise prepares only rows
       keyed by its thing: a refused make clears by the thing's id, never a workspace-only row.

## Kinds declare no view ids; one rule for registration fields (ERNDL-1404, ERNDL-1744, 2026-12-13)

264. DECIDED (Mario, 2026-12-02, "yes", on [ERNDL-1404 Kinds declare no view ids; the page's registration is the one
     list](https://linear.app/earendil/issue/ERNDL-1404); folded into [ERNDL-1744 The page API at its seam with
     React](https://linear.app/earendil/issue/ERNDL-1744)): **a kind's page registration is the one list of its views.**
     - `defineThing` and `defineWorkspace` take no `views`; nothing on the server read them, and the declared list
       existed only to type `ThingPart`'s `part`, whose one caller passed `"Settings"`. `thingPage`'s and
       `workspacePage`'s `views` are the list, the first the default. `ThingPart`'s `part` is `"Settings"`, `"Status"`
       or any view id: a typo renders an empty part, as a wrong id did at runtime. Rejected: keeping the declaration
       for the type (the ids twice, a load check that only compared the two lists).
     - **One rule for registration fields** (Mario, 2026-12-13): ids are `id`, components `component`, icons `icon`,
       and a part's `read` sits beside its component: `settings: { component, read? }`, `status: { component, read? }`,
       `make: { component }`, `appView`'s Settings piece `settingsPiece` (its `settings` would clash with the part's
       name). The registries keep the same names. Tokens keep their JSX names (`<Settings target />`). Rejected:
       separate `settingsRead`, `statusRead` fields beside capitalised components (two places to keep in step).

## Links by a target's ids: the arrival address (ERNDL-1744, 2026-12-13)

265. DECIDED (Mario approving the page API's design, 2026-12-13, on [ERNDL-1744 The page API at its seam with
     React](https://linear.app/earendil/issue/ERNDL-1744)): **a link names its target by its ids alone; the page resolves
     it on arrival.** Supersedes 262's "No reads at render" and "Names" bullets; 262's rule (`appOfLink`) stays, applied
     on arrival.
     - **The problem:** a target's address needs its whole path from Pi, which a caller knowing only the target's ids
       doesn't have. So a target known by id alone was a button, not a link (`useOpenAppLink`, a `Locate` at the
       click): no Copy link, no new tab, no middle click. A list's links needed the caller to assemble the path and the
       place's Opens with (`useAppLinks`, `AppLinkTo`), which a caller without it guessed (the hub recipe passed
       `opensWith: null`, so its links never opened the place's own app). Four openers did one job (`openTarget`,
       `useOpenWorkspace`, `useOpenAppLink`, `navigate(targetPath(…))`).
     - **Options weighed:** a hook per rendered target holding its `Locate` (one server object per row, unbounded: the
       reason 262 had no reads at render); links filled on hover or focus (a `Locate` per hovered row, and no address
       for a copy before it); an address naming the target by its ids alone, resolved by the page that opens it.
     - **Taken: the arrival address**,
       `/at/w/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?from=<app> | ?app=<app> | ?view=<view>]`.
       `useLinks()` answers `href(target, to?)` (the arrival address under the link base, made in the app drawing the
       page, reading nothing: fifty rows are fifty strings), `open` (through the nearest view host; the page's moves
       straight to the full address where the target's workspace is on the path the page shows, no read, else to the
       arrival address) and `replace` (`open` in place of the current entry, for an app correcting an arriving
       address into its own form; under a provider, the provider's `open`), each with a `Destination`: a piece (pins
       the drawing app; dropped with none), Settings (the drawing app's declared Settings piece, else the generic face),
       an app or a view outright, or the target's defaults. The page holds the target's `Locate` by its ids, resolves
       the route by 262's rule (`arrivalOf`), decides it as any address and replaces the arrival address in place
       with the full one; the full address holds the same `Locate`, so one lease spans the replace. Denied: "Not
       available" at the arrival address, a history entry Back leaves, as a pasted link. `/w/…/settings` is the
       generic face, never re-picked into an app (else a chosen generic fallback would bounce into another app); a
       Settings piece is reached by an arrival naming the app it came `from`. Gone: `openTarget` (as an author API),
       `useOpenWorkspace`, `useAppLinks`, `useOpenAppLink`, `AppLinkTo`, `targetPath` for authors, the page host's
       pending open.
     - **The cost:** a click on a link to a target off the shown path is a push and then a replace (two history calls,
       one entry, one Back step), and the page shows nothing new until the target's `Locate` answers: one round trip
       the old button spent at the click. A probe page with no page decision (a component test without the chrome)
       resolves no arrival: its tests assert the arrival address the open pushes.

## The page's holds: read, can, unavailable, the read warning (ERNDL-1744, 2026-12-13)

266. DECIDED (Mario, 2026-12-13, "the combined design looks solid. implement it here", on [ERNDL-1744 The page API at
     its seam with React](https://linear.app/earendil/issue/ERNDL-1744)): **a hold answers what its holder reads, as
     snapshots; the raw reference never reaches page code.** target-api §5 and §18 state the API; this records why.
     - **`read` is the follow and the re-render.** A holder names the state members it shows (`read`); its hold follows
       the followed ones among them from its start, so the first answer carries them, and `held.data` has each one's
       value whenever the hold is ready; the component renders again when any of them changes. Problem: the hold's
       `follow` and the view's `useWatch` were two statements that drifted apart (a forgotten follow compiled, worked,
       and paid a second round trip; a ready view still wrote a loading branch). Rejected: keeping `follow` plus
       `useWatch` (one concept fewer, the drift kept). The cost: a member read is a re-render per change, so a holder
       reads what it shows.
     - **`can` is a snapshot per granted tick**: a tick's members and its methods bound to the reference, never the
       reference; a grant change makes new snapshots and a new `held`, so a `memo` child given `held.can.write`
       renders again when Write goes. Problem: the reference stayed the same object across a grant change, so a memo
       kept the old rights (an Add box after Write was withdrawn). Rejected: the reference plus a `useLive` keyed on
       `granted` (a docs rule, easy to miss).
     - **A member `read` names that the grant doesn't give makes the hold `unavailable`**, never a ready hold with a
       hole: `held.data` is total. A member only some readers have stays out of `read`, watched through its tick
       (`useWatch(held.can.read?.member)`). A denial drops the data with it (no `held` while unavailable).
     - **A member read and never used is reported**, once per component and member, at the component's unmount or
       when the page hides (`reportWarning`), since it costs a re-render per change for nothing. A page hold
       (`pageHold`) is exempt: it reads for later readers by design, so its hooks are never tracked. Rejected: a lint
       (it can't see what a render reads at run time).
     - **The host keys every view by its target** (the page's view, `HostedView`, `ThingPart`'s parts), so no state of
       a view reaches the next target (a draft typed into one notebook written into the next); app frames are not
       keyed by their focus. **`useAction(held).run` answers a `Result`** and never throws; its pending and error
       belong to the resource's visit, so a late answer of another target sets nothing shown.

## Several owners (ERNDL-1787, 2026-12-13)

267. DECIDED (Mario, 2026-12-13: "we might want to be able to make more people owners" → "yes, file, have it build";
     the main session on the plan of [ERNDL-1787 Owners: make more people owners of a
     Pi](https://linear.app/earendil/issue/ERNDL-1787)): **an owner makes another person an owner, and removes one;
     the machine's owner stays one.** target-api §10, §11 and §18 state the API; this records why.
     - **Still no role:** the owner flag stays "who this machine belongs to", now possibly several people, per person
       (`persons.owner`). Rejected: an owners tick reach (it would add a role kind to ticks). Every reader of the flag
       asks "is this person an owner" live (`OwnerAccess`, `Me`, the picker, people-managed groups, the people lists,
       All people), and the World follows a flag turned (219's patch into every people list, a person's change asking
       their views and lists again), so nothing assumed one owner.
     - **Where:** `AllPeople.setOwner({ person, owner })`, beside `removePerson`, on the object only owners hold, checked
       at the write's turn. Rejected: `Person` (its owner holders get no tick; it is the person's own object).
     - **The row with the flag:** being present everywhere and passing every Private place comes from the owner's
       Admin row at Pi, not the flag (the rules read rows only). So the row is written with the flag and removed with
       it in one commit; their other rows stay. Rejected: keeping the row on removal (a former owner would still pass
       every Private place, and a row saying the owner flag set it would stand on a non-owner). Share and `Locate` show
       an owner by that row (`from` Pi, set by the system as an owner), whatever nearer Admin row of theirs (a maker's,
       a group's) gives the same rung; the rows stay as stored, so one taken off as owner shows that nearer row again.
     - **The machine's owner stays an owner** (`machineOwnerStays`), so the owner link always signs in an owner; since
       no owner is removed from the Pi, this one refusal is also the last-owner rule. The machine's owner's id is read
       from the owner mark once when the store opens: the mark never changes after the first start, so this is no
       cache of the flag, which is read from the persons rows each time. All people's rows say who it is
       (`machineOwner`), so the page offers no act that always fails.
     - **The page:** Make owner and Remove as owner on All people's person sheet, a person's page and Share's person
       sheet, for owners, on other people's rows only (an owner steps down through another owner; the server doesn't
       refuse it), each through its question saying what it grants or takes. Messages saying "the owner of this Pi" say
       "an owner".
     - **Wire versions:** `AllPeople` 3, `ThingsStore` 14, the local `PiPersonRows` 2. Nothing stored changed shape.

## Kinds' placement: no one per place, `appliesOnlyBelow` (ERNDL-1800, 2026-12-14)

268. DECIDED (Mario, 2026-12-14, on [ERNDL-1800 Kinds: drop onePerPlace (instructions many per place, hidden below
     as needed); appliesBelow → appliesOnlyBelow; placement fields documented](https://linear.app/earendil/issue/ERNDL-1800),
     with two calls the main session took on the plan, marked below; target §3, §5, §8, §14, §18; supersedes 229's
     `onePerPlace`): **a kind is additive or `override`; instructions are any number per place.**
     - **Problem:** instructions were one per place (`onePerPlace`), so a set of rules at a project was one text, and a
       session below couldn't keep only some of them.
     - **Taken (Mario):** `onePerPlace` dropped (the kind field, its catalog flag, its Settings rule set
       `onePerPlaceStateOf`): every instructions thing from Pi down reaches a session's agents, the nearest place last,
       but one hidden at a place on the way (Disable here, the Hide every additive thing has), which is left out there
       and below while its siblings elsewhere keep it. The one-here rule stays for `override` kinds alone, one message
       for the offer and the commit (`oneHere`). `appliesBelow` renamed `appliesOnlyBelow`, one name for the field and
       its refusal.
     - **The order within a place (the main session, on the plan):** each place's by name (`compareNames`), sorted by
       the instructions part at each request; rejected: changing the holding's order for every kind.
     - **`appliesOnlyBelow` everywhere a thing lands (the main session, folding in a review of the first build):** a kind
       whose things only shape workspaces made below them (session defaults) lives nowhere that holds no workspaces:
       not made there, not made with a new leaf, not moved there.
     - **Configuration is the page registration's word** (Mario, the same day): `thingPage`'s `configuration: true`,
       never read from the kind's views; Share's default and a session's "+ New" fold follow it. A registration that
       says nothing, `thingPage(self, Kind)` too, is content (the main session: the simpler rule; it gives the recipe's
       message of the day and some test kinds Share).
     - Nothing stored changed: the flags are the things layer's data, outside every table and contract fingerprint.

## A workspace's row facts apart from its info (ERNDL-1791, 2026-12-14)

269. DECIDED (Mario, 2026-12-13, "go on the proposed api changes", the page audit's item F, on [ERNDL-1791 Workspace
     contract: activity facts leave info](https://linear.app/earendil/issue/ERNDL-1791); target §8, §14, §18, §20;
     amends 206's present `info`): **a workspace's row facts are `Workspace.activity`, apart from `info`.**
     - **Problem:** `info` carried `touchedAt`, `attention` and `summary` beside what names the place. A session's every
       turn changes them, so every reader of `info` for a name or a kind (about 30: the page host's and the apps' view
       pick, the session frame and its header items, the rail, the pickers, Home, the Settings parts, an agent's own
       `here`) got a new `info` and rendered again, while only the session header's mark draws the facts.
     - **Options:** a memo on the scalars each reader uses, at each reader (every new reader must remember it); the
       facts as their own member.
     - **Taken:** the split. `Workspace` 4: `info` keeps the name, kind, parent, Opens with and the two defaults;
       `activity` (`{ touchedAt, attention, summary }`) is `whileFollowed` and given by `present` (an inert holder has
       none, as its `info` had no facts). The World follows a held line in two parts, each told only a change of what it
       shows (a summary compared by value: a changed record decodes its JSON afresh), and a summary in use that changed
       is told to the held workspaces' `activity` wherever it is judged (either registry's handler, or a write ahead of
       them).
     - **Cost:** one World attachment for a held workspace's facts, shared by all its holders: Chord attaches a
       `self.follow` source with its object, whatever marks its member. A caller's `Workspace` object follows it only
       while its own `activity` is followed, and nothing crosses a link unless a holder reads it.
     - Nothing stored changed: the same rows and columns; the contract and the local `workspace-line` (2) bump.

## Things kept from files (ERNDL-1841, 2026-12-15)

270. DECIDED (Mario, 2026-12-15, the configuration and policy design's answers "all as recommended", on [ERNDL-1841
     Things kept from files](https://linear.app/earendil/issue/ERNDL-1841); target §4 "Kept things", §8, §14, §18):
     **a thing a plugin keeps in step with a config file is a kept thing: a keyed thing marked with its keeper, layer
     and file from its first commit.**
     - **Problem:** a file (the Pi's `mcp.json`, the admin's) declares things: people and agents mustn't delete or move
       them (the file would bring them back, or a delete would quietly drop an admin's server), but they share, rename
       and sign in to them. `fixed` doesn't fit: it is never removed, also not by server code, and a file's entry goes.
     - **Options:** `fixed` with a server-only exception; a new `kept` make option beside `fixed`; marking a live thing
       kept later (`setKept`).
     - **Taken:** `kept` (`KeptClaim`: keeper, layer, file and the file's generation), only on a server make in Pi with
       a key and not fixed. Kept from birth, never marked later: a kept make whose id is a live thing nobody keeps (or
       another keeper's, or one moved out of Pi) refuses (`keptOtherwise`), so a check of `kept` before a write can't
       race a marking. It lives only in Pi; nobody moves it; people and agents never remove it (`keptStays`); server
       code does (`Things.remove`'s `kept`, its keeper by convention: the store can't tell plugins' server code apart).
       The words: a *keyed* thing is any thing made with a key (what "kept" meant before), a *kept* thing one kept from
       a file.
     - **Fenced writes:** every write a keeper decides from a state of its file commits only while that state's
       generation is the file's current one (`staleConfig`): the make's first commit (and before `making`, after its
       pending job's commit, so a stale state prepares nothing), the live step's layer write, the removal (one write in
       Pi whose check finds the row still its keeper's from that file, a row gone meanwhile included, `keptChanged`).
       A write queued before a newer state commits nothing.
     - **The layer is display:** `keptLayer` is written in the first commit and then only by a kept make's live step
       when it differs (unchanged writes nothing, no sequence). Authority is never judged by it (policy reads the
       keeper's declarations).
     - **Words per layer:** the lock line and `keptStays` have a text for each config layer, `organization` included,
       though no keeper reads an organization's file yet: `KeptClaim`'s layer is `ConfigLayer` (all three), and the
       texts are keyed by it, so every layer a claim can carry has its words.
     - **Things named by key:** a config file names a keyed thing as `{ "thing": "<kind>:<key>" }`, a seeded one as
       `{ "thing": "<kind>" }`, read once where it is applied (`namedThing`, `keyedThingId`); nothing is followed. Not
       "reference": Chord's word for a held object.
     - **Stored:** `pi.things.things` version 2 adds `keptBy` (`""`: nobody), `keptLayer`, `keptFile` and index
       `by_keeper` (keeper, file, thing), no data step; `ThingsStore` 19, `Things` 8, the lists 3, `Locate` and its
       source 5.
     - **The keeper's loop** (`keepThingsFrom`): every verdict of a pass (keep, hold, refuse, wait, off, remove) is
       decided from one read of the file's state and the keeper's rows before anything is written, so a pass never
       acts on half a file; a key no layer names is removed only when every layer was read whole or is absent. Its
       declarations (what policy judges) are withdrawn per id the moment a state no longer lets that entry win as
       prepared, never per file, so an unrelated edit withdraws nothing; only a pass's new preparation brings one back.
       The make commits the value the keeper prepared (placed once). A pass wakes on the file's generation, its kinds'
       registrations (a hot reload's too), a restore's end, device policy's part for its kinds, and the keeper's own
       dependencies.

## Device policy's restrictions in the things layer (ERNDL-1845, 2026-12-16)

271. DECIDED (Mario, 2026-12-15, the configuration and policy work's open decisions taken as recommended, on [ERNDL-1845
     Policy: restrictions](https://linear.app/earendil/issue/ERNDL-1845); target §4 "Device policy: a kind an admin may
     restrict"): **an admin's `make`, `allow` and `deny` bind in the things layer; a blocked thing gives no answer.**
     - **Problem:** every kind's `make` was its plugin's, every thing answered by its roles, server code held whatever
       had a row, and a connection ran whatever its document said: an admin couldn't keep a Pi off an MCP server or a
       model provider.
     - **Options for a blocked thing:** (a) listed with no ticks, (b) hidden from lists, (c) no answer at all, a
       manager's bare row with the reason and Delete. **Taken: (c)**: every reader that treats an answer as leave to act
       (`Gives`, `answerOf`, a make's requirement, the agents' answers) gets nothing; `placedOf` still locates it.
       `listedThingAnswer` differs from `thingAnswer` only for a kind no plugin registers (kept listed as unavailable).
     - **Existing things blocked by `make`:** yes, for restrictable kinds. An interface's entry binds every kind
       implementing it (a third party's kind can't escape it by declaring no `restrict`) when the interface's owner
       lets policy restrict it (`thingInterface`'s `restrict`: model providers and machines, not key vaults); a seeded
       kind is never restricted (This device implements the machines' interface and exists whatever the policy).
       Whether an interface may be restricted is read from its owner's registration, as the set of interfaces policy
       may not restrict, not from each implementing kind's facts: an interface whose owner isn't registered (its plugin
       reloading or off) binds meanwhile (fail closed, as a kind no plugin registers is held back), and an entry on an
       unrestrictable interface is reported not applied whatever implements it.
     - **What a thing runs is a fact of its row, with a durable mark** (`runsState`, `runs`, `runsMark`): the owner marks
       before it writes and settles from its committed value after; the thing is closed for everyone from the mark's
       commit to the settle's. A second mark replaces a leftover one, so the row never reopens; a settle of an older
       token is dropped. Older rows start unjudged and a pass through the kind's `recover` hook settles them.
     - **Fail closed:** a restricting layer that can't be read with nothing held blocks every kind a restriction could
       govern (restrictable, or of any interface but an unrestrictable one: a key vault stays open); an entry that can't be
       applied blocks its kind; no installed policy refuses `unavailable`.
     - **Stored:** `pi.things.things` version 3 adds `runsState` (unjudged by default), `runs`, `runsMark` and indexes
       `pending_runs` (state, kind, archived, thing) and `by_kind`, no data step; `ThingsStore` 20, `Things` 9, the
       lists 4 (a row's `blocked`), `Locate` and its source 6, `ThingKindsView` 2 (`policies`), `ThingKinds` and
       `KindHooks` 2.
     - **Cost:** a row's judgement is memoized per row, snapshot and registration (a lock's part, two map reads, on
       every call); a policy change re-judges the changed kinds' and things' rows by key, nothing else; an unchanged
       kind keeps its merged policy's object across installs, so listeners compare slices by identity.

## A seeded kind's values and locks from the config files (ERNDL-1844, 2026-12-16)

272. DECIDED (Mario, 2026-12-15, the configuration and policy design's answers "all as recommended", on [ERNDL-1844
     Policy: values and locks](https://linear.app/earendil/issue/ERNDL-1844); target §4 "Device policy: a seeded kind's
     values and locks"): **a seeded kind's thing takes values from `pi.json`, pushed per field when the file's field
     changes, and a layer may lock them: a check at every store write's commit, the seed gated until the store reads
     the locked values.**
     - **Problem:** seeded switches and defaults lived only in the store: a Nix user couldn't declare "bash off", an
       admin couldn't fix the `mcp.json` switches off, and a project's Override here turned bash back on.
     - **Pushed on change, per field** (not once, not per entry): a person's later change stands until that field
       changes in the file. The record (`PolicyPushed`) keeps the file value last pushed, so a field is pushed again
       only when the file's differs; a record names what was pushed (B pushed, file now A: pushed again). It is cleared
       before `apply` (a crash in between pushes again: the one at-least-once window) and written on `apply`'s answer
       alone, never read back. Fields no layer names any more lose their records at the install that drops them; no
       generation is stored (the config reader counts per process), a removal boundary lives in memory.
     - **A lock is a value check at the commit** (`checkLocks` in each value field's store write, server code's
       included), binding only the seeded thing: a write leaving the field as it is or writing the locked value passes.
       It holds the same while the lock is requested (`gates`) and in force (`locked`), so nothing divergent lands
       between a push's read and its settle. Not a check in `apply` alone: any writer (a page, an agent, another
       plugin's server code) goes through the store.
     - **The locked value is the stored form, bound before the push** (coding tools store `["write", "bash"]` for the
       file's `["bash", "write"]`): every locked field frozen from the request until the pusher binds its converted
       value; verified by a read, never inferred from a record or an earlier state. A whole-switch lock (a kind whose
       lock withholds ticks) freezes every field, also those the file doesn't set.
     - **A lock that can't apply:** the Pi's own is released (the person's file, their problem to fix); device policy's
       or the organization's holds the seed closed (failing open would break the admin's intent). The deadline (a
       minute from the request, the client's wait) belongs to the request, not to a wait, so a hanging push can't keep
       a gate.
     - **While locked:** the seed comes down everywhere (no hide, no quiet place keeps it out), other things of the
       kind give no answer, hiding the seed is refused, the withheld ticks (`lock.withholds`, declared and checked at
       registration) leave every rung's set while in force; server code keeps every tick.
     - **Stored:** `pi.things.policy-pushed` version 1 (new: an older store opens with it empty, so its first start
       pushes every entry once); `ThingsStore` 23 (its pushers' members).

## Moving needs Share on what moves (2026-12-18)

273. DECIDED (Armin, on the security review before the release): **a move needs Share's check on what moves**, beside
     Move at both ends: `moveWorkspace` Share in the moved workspace, `moveThing` Share at `from` and Admin on the
     thing as seen from there (`moveWorkspaceCheck`, `moveCheck`; `MovePreview`'s admission too). Supersedes the "let
     in on the thing" rule of `moveThing`, which Share's check covers.
     - **Problem:** a move decides who gets what moves, and the maker of a place is its Admin. An Editor at A made
       project B in A (Admin of B as its maker), then moved a session S of A into B: the check asked only Move at A
       and at B, and B's Admin row came down to S, past Private. A Private session they didn't see, its transcript,
       its agent and its roles became theirs; a thing moved the same way gave them its Admin ticks (a model
       provider's Configure). A session's agents, Editors with Move, could do it under a prompt injection.
     - **Why Share:** moving changes who gets it as sharing does, so who may share it moves it; one sentence to
       explain, the check Share already has. Rejected: refusing a move that raises the mover's own rung (compare the
       rung before and after: Private, hidden-from-above, rows on things and capped rungs from above each a case to get
       right, and a refusal hard to explain: "you may move this to X but not to Y"); it also left an Editor free to
       carry a colleague's session out of a shared project.
     - **The cost:** an Editor moves only what they may share (what they made, or were given Admin on); a session's
       agents, Editors in it, no longer move their own session or what they made in it (they make it where it
       belongs). Archive and Remove keep needing only Move above.
     - **The page:** Move is offered only where Share's check holds: a place's own Share (`usePlaceActs`' `moveTo`,
       the rail's and the Settings' Move), a thing row's `shares` (`RailRow.shares`, the row sheet, the thing's
       Settings); a bare row never offers Move.

## A Selection of things is everyone's (2026-12-25)

274. DECIDED (Mario, 2026-12-24: "there must be a reason this is owner only? figure it out. seems like a shitty limit";
     target §14 "Selections"): **a person present in a Selection's workspace holds it whatever it selects, and gets the
     things they may see.** How, below, is what we built and why. Amends target §14, which kept a Selection of thing
     kinds to an owner and the server.
     - **Why it was an owner's:** no reason was written down. It came with the first World views (ERNDL-1379,
       2026-12-01), built for Super Admin's "Everything", when a thing could be linked into several workspaces with
       ticks given per link: who saw a row was a union over links and rows, and an owner was the one viewer for whom it
       was simple. Both are gone: a thing lives in one place and people have roles (228), Super Admin is removed (232).
     - **The rule is the one there is:** the viewer's role on the thing where it lives gives at least one tick of its
       kind for people (`AccessRules.letInAtPlace`, which `ThingPlace` answers by). No rule of its own, so a Selection
       shows exactly what opens. An owner and the server see what they saw.
     - **A role on one thing alone** puts its row in, in a place the person isn't present in: `ThingPlace` answers for it,
       `Locate` finds it at its home and its page opens; `ThingsList` is empty there because it lists a place to those
       present in it, which a Selection above the place is not about. Rejected: leaving the row out (the one way to find
       what was shared would be its link).
     - **That row carries the id of its direct place** (`parent`), never its name, though the person isn't present there
       (Mario agreed, 2026-12-25). The order was that no name or id of such a place leaves the server; this one tells them
       nothing new: opening the thing needs it, its link names it, and `ThingPlace` answers it to the same person
       (`Locate`, `Workspace` and `TargetNames` even name the place and those above to them, as the way there). The
       other way: `parent` empty, and each open asks where the thing is first.
     - **Nothing tells of a hidden place above it,** neither name nor id, for things and for workspaces alike (Mario
       agreed, 2026-12-25): in an order by place, what is in a hidden place stands in the nearest above it the viewer is
       present in, and a place right below a hidden one has its own id after its name, so two of one name stay apart.
       Before, the order of every Selection, sessions' too, had the ids of the hidden places on the way.
     - **Agents** still hold none: nothing asks for it, and what an agent reaches comes through its tools.
     - **Found on the way:** an owner's Selection grouped or sorted by place kept the things of a session archived or
       removed: a row is looked for by the order it had, and a place's name is in that order only while the viewer is
       present there, which nobody is once it is gone. The same would have hit every person given or losing a role at a
       place. So where a row of a view was in a place its viewer came to or left in a commit, or that is gone, or left it
       in that commit, the view goes over its rows once (`View.settleWhole`), as a mass change does; where none was, it
       doesn't (a session's Private flag would else cost every list by place a pass over all its rows).
     - **In children lists (target §8), older than this:** a place shown inert only because it leads to a session stayed
       there, by name, once that session was archived or removed. `PresencePaths` now tells a list which workspaces came
       onto its viewer's paths or left them, whatever the cause, instead of each kind of change guessing the row.
     - **Cost:** a row what a session's costs, and one index read of the thing's own role rows (`docs/performance.md`,
       "People's Selections"). A role row on a thing, the maker's among them, used to build every view of its party around
       the thing's place again; it now evaluates that thing's row in them. One at a place holding others built a view
       over it again whole; it now evaluates what is under the place, for sessions too.

## Closed is closed, and an agent takes away only what it could have put there (2026-12-25)

275. DECIDED (Mario, 2026-12-25: "editor for humans, admin for agents"; target §3 `placeAtLeast`, §8 "Things come
     down"): **a closed place ("Inherit things" off) hides everything from above but what somebody showed there, whatever
     its kind asks; and a kind agents make only as Admin, or never, asks Admin of agents to disable, move or delete one
     of its things: `placeAtLeast: { people: editor, agents: admin }`.** No option, nothing recorded, no stored change.
     - **Problem 1, an agent deleted what restricts it:** a person puts Document tools into a session with "Make
       documents" off. The session's agents are Editor of it; making or switching a set takes Admin of them, deleting
       one took only Move, an Editor's. They deleted it, and at the next request Pi's set gave them the tool again. The
       same with an AGENTS.md files thing, instructions, an MCP server.
     - **Why `placeAtLeast`:** it was there for this (who may disable, move or delete one thing of a kind at a place),
       is recorded for a kind whose plugin is off, and the lists' `places` already tell pages by it. Rejected: a rule of
       its own that reads the kind's `make` (a second rule for the same question).
     - **Problem 2, the exception:** until now a closed place kept the things of every kind with a `placeAtLeast`
       (a review of 2026-12-20: an Editor should not take a place out of an agent network by closing it). With the rung on
       every tool set, closing would have hidden none of them. Mario drops it: closing only takes away, it connects to
       nobody new, and in both of his closed places Agent to agent had to be disabled by hand. Rejected: an option on
       the kind that says which of the two it wants (built and taken back: one more thing for every author to know, and a
       kind whose plugin is off would have needed it recorded).
     - **Which kinds:** every built-in one but those agents make as Editor (documents, widgets, boards), a session's
       agent thing (fixed: nobody moves or deletes it) and Agent to agent (Admin of people too).
       `test/place-at-least.test.ts` holds it.
     - **Opening a closed place, and showing one thing there, stays:** people at Editor, agents at Admin (Hide's tick); a
       kind's own rung on top (Agent to agent: Admin).
     - **"Agents in here can change this" is no guard:** off, the agents working at a place don't get the set's own make,
       config and switch; an agent that is Admin there still deletes, moves, hides and shows. Built and taken back:
       the agents' `remove` and `move` refused a set whose `manage` was off where they sat, Admin or not (Mario: "what do
       you think sudo is for").
     - **The cost:** an agent that made such a thing while an elevation gave it Admin can't delete it once that ended.
     - **After the update** places closed already lose Agent to agent, and other plugins' things with a `placeAtLeast`,
       until somebody shows one there. Their authors change nothing.
