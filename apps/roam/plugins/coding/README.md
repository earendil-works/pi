# Coding

The Coding app and projects: the app Pi opens with, where people find, start and work in sessions, and the project,
a place whose sessions start in one folder on one machine. This doc says what a project is, how agents make one, and
what the app shows: the rail, the start screen, a session's area, Settings and the Inbox.

## What it adds
- **Project** (workspace kind `pi.coding.project`): a place holding sessions, documents and places below it. Made by an
  Editor of the place it's made in, with a start folder (a full path), a machine (This device when left out), the
  model its sessions start with (the nearest session defaults' when left out) and Private. It comes with one fixed
  thing, its **Session defaults** (`pi.sessions.defaults`), holding that folder, machine and model, so a session made in
  the project starts there.
- **Project tools** (kind `pi.coding.project-tools`) in a place's Settings under Agent tools: one switch per tool the
  agents get over projects: **Make projects**. Pi has one at Global with every tool on; a place overrides or disables
  it.
- **Coding app** (`pi.coding.app`): a global app drawing the rail beside the main area. At the plugin's first start
  in a Pi, Pi's Opens with is set to it if it is still empty, so Global and every place below open in it unless a
  place opens with another app; an owner's later choice is never undone.
- **Project view** (`pi.coding.project`): a project's own view, the start composer at the project.
- **Pinned** (mark `pi.coding.pinned`, a person's own value on a session) and the Selection of a person's pinned
  sessions (`pi.coding.pinned-sessions`), which the rail's Pinned section lists.
- **Commands** in Cmd+K include New session, New project…, New thing…, Open settings, Open Inbox,
  Pin session, Unpin session, Rename project…, Archive project, Delete project…, Restore project…, Show sidebar,
  Hide sidebar, Hide things, Show content, Show all things, Close side panel and Open row menu (Shift+F10 or the ContextMenu key on
  a focused rail row).
- **Extension points** for other plugins' pages (`/v1/web/coding`; all of Pi Roam's: `pi:ui-extension-points`): rail
  sections (use `slot: "header"` for a labelled action below New and `slot: "body"` for a group), row looks and menu items
  (`CodingRailSections`, `CodingRailRows`, `CodingRailActions`), and the component tokens `RailView`, `RailRowView`,
  `RailFootView` (the rail's foot over its model), `SessionStripView` (a session's tabs on a phone, over
  `useSessionTabs()`, the area's tabs every part of it reads; `useDrawerSwipe` for a drawer of its own),
  `CodingScreenTitle` (the title bar's title while the rail is out of view), `RailOpenItem` (☰'s title bar item id),
  `StartComposer` (another app starts sessions with it) and `SessionFrame` (another app shows a whole session).

## For agents
`pi__coding__project`, given while its switch is on in the project tools in effect (the set's own
`pi__coding__project_tools__make`, `__config` and `__switch` beside it):
- `make({ workspace, name, folder, machine?, model?, private? })`: a project right below `workspace` (from
  `pi__things__workspace__workspaces`). `machine` is a row's `thing` from
  `pi__things__workspace__things({ kind: "pi__environments__machine" })`, This device when left out; `model` what its
  sessions start with; `private: true` hides it from people above (needs Admin at the place). Answers
  `{ workspace }`; you get no role of your own on what you make: your role at its place decides.

The agents need Editor at `workspace` (a session's agents are at most Participant on what comes from above, so a
person gives it), Work on the machine, and a model their new sessions there are offered.

```ts
const { workspace } = await tools.pi__coding__project__make({
  workspace: parent, name: "webshop", folder: "/home/anna/code/webshop",
});
return workspace;
```

## For people
- **The rail** (a sidebar on a desktop, a drawer behind the left button or a swipe on a phone) starts with
  **+ New** when you can create things. It starts a session at the rail's root. Its ⋯ offers New Project,
  other recommended kinds and **New thing…**. **Search** has a row below it.
  Search opens the same menu as Cmd+K. Type to find commands, sessions across projects and local
  destinations. With Session search enabled, choose **Search messages for “…”** to search all sessions you can read.
  Session results show the containing workspace name when available. Message results show when the message was sent.
  **Inbox** is a button in the rail's foot, left of Things; a blue dot on it means requests are waiting for you. In the phone bar shared with Radius,
  Inbox is in the menu on the right instead. A dot on the menu signals waiting requests.
  **Pinned** lists your pinned sessions by most recent activity. The tree follows, with each
  place's sessions newest first, then its places by name. Below it, the root's **Archive** lists archived places and
  sessions with Restore and Delete.
- **Content first**: a place's things with a view of their own (a document, a board, a widget) show at its top,
  above the sessions, unless the things switch shows none; configuration (instructions, session defaults) only with
  all things shown.
- **A row's menu** (right click or ⋯; on a phone ⋯): Pin or Unpin, Open in <app>, New in <place>…, Rename, Move…,
  Disable here or Enable here (a thing from above), Share… (not for what is shared only through its place: a login, a
  machine, a tool set), Settings, plugins' items, then apart Archive and Delete…. Each only where your role allows it.
- **The rail's foot** has the Pi mark on the left, a link to Home, with Collapse beside it on desktop.
  Inbox opens the Inbox; Things turns through none, content (things with a view of their own, the first value) and
  all (each level's things, and a session folds open to list its own, each opening in the session's area); Settings
  opens or closes Global settings.
  The collapsed sidebar shows New and Search at its top and stacks Inbox, Settings and Expand above the mark.
  The sidebar's width and collapse are kept per person on the device.
- **The start screen** ("What do you want to do?"): its Where says where the session is made and works: "Work without
  a project" (a scratch folder), "Work in <folder>", or "Work on <project>", with Change folder. Pick the model, write
  the first message and Send: the session is made and the message is its first input. Attached files upload into the
  new session once it is made. Without a model yet, Send keeps the message and asks you to sign in to a provider.
- **A project**: made from New Project or Cmd+K's New project… (its folder, model and Private checkbox). Opening it
  shows the start composer there.
  Rename, Archive and Delete are its row's ⋯ or Cmd+K's project commands; Archive and Delete of the session shown open
  the start composer of its project (or wherever it was).
- **A session's area**: the transcript (Chat) and the views opened beside it (Files, Terminals, things) in a pane grid
  you drag, split and resize, kept per session; on a phone one view under a strip of tabs. "+" after a pane's tabs
  lists available views followed by the session's unopened things, then **New…** (a canvas, a document: made in
  the session, opening as a tab) where you may make things there. Closing a tab returns its thing to the list.
  The ⋯ lists a pane group's tabs on desktop or all open tabs on a phone, followed by close actions for the
  current tab. What plugins offer for a tab (a thing, a side view, the session for Chat) is in the same ⋯ and by a right
  click on the tab; on a phone under the ⋯ of its row. Share… and Settings come first there: on a thing's tab
  that thing's, on Chat the session's. Share, for who may share it, opens over the session and names what it shares;
  Settings open in a tab beside the chat. What is shared only through its place (a login, a machine, a tool set) has no
  Share, a side view (Files, Terminals) neither. A thing or a place shown by itself, in no session's tab, has the same
  items under a ⋯ in the title bar: before your name on a desktop, after ☰ on a phone.
  In a session frame with a header, **Things · N**
  opens the list of things in that session in a popover on desktop or a sheet on a phone.
- **Share**, at the right above the composer, shows who else has the session open. A blue dot marks their names:
  “Ann, Kim” or, with more people, “Ann + 2 others”. When nobody else is here, Share counts the people and groups
  given access directly on the session. If there are none, only people who can share see the grey invitation icon.
  A lock marks a Private session. Open Share to see the full list, with the people here now first.
- **Settings**: a place's or thing's Settings show in the app's main area, reached from a row's ⋯ Settings or Cmd+K's
  Open settings.
- **Inbox** (its button in the rail's foot, or Cmd+K's Open Inbox) opens in the main area and brings together requests from your
  workspaces.
  Its row stays highlighted while open. Press it again to return to the tab you were using.
  **Waiting for me** lists requests from all workspaces together, newest first. The badge appears when at least
  one request is waiting. The first line shows the request type's icon and session name. When a person
  asks, their initial and name come before the session in place of the icon. A named workspace appears
  beneath that line. Sessions in Global skip the workspace line. Requests
  from plugins also show **Plugin**. Select a row to see the full session name
  and request beside the list on desktop, as in Global Settings, or in a bottom drawer on a phone.
  If the window is too narrow for both panes, you see only the request. Close it or go Back to
  return to the same spot in the Inbox.
  Use the up and down chevrons or select another row to move between waiting requests. Unsent
  Question replies stay with their questions until you close the detail. When a request clears, the
  next one opens. If no requests remain, the pane or drawer shows the empty Inbox.
  Use ⋯ to **Open in session** when you can see the original conversation, or **Decline** a waiting request.
  On desktop, ⋯ replaces the time when you hover over or focus the row. On a phone it stays beside the time
  and opens a bottom drawer. You have five seconds to **Undo** before Pi Roam sends your decline.
  **History** appears when you have closed requests and shows who responded when available.

## Rules
- A project's start folder and machine are checked when it is made: the maker must pass the machine rule there (a
  person Use, the agents Work), and the model must be one a new session's agents there are offered. A missing folder,
  or a machine that can't be reached, refuses the make.
- The project's Session defaults are fixed: they come with the project and stay (no Move or Delete). Changing them
  never moves sessions already made.
- A Private project is Private from its make on: no role from above ever sees it.
- Pins are each person's own; a pinned session leaves the tree while Pinned shows it.
- Archive takes a place or session out of the rail at once; it comes back by Restore in the rail's Archive (a project
  also by Cmd+K's Restore project…). Delete… takes a place with everything in it, places, sessions and things, also
  ones you can't see, and can't be undone.
- The rail orders projects by name; there is no manual order.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.
`pi:apps` (the coding app, "Settings screens", "Searching sessions and messages from the rail", "Opening the
conversation from the Inbox", "The rail's extension points"), `pi:target-api` ("20. Writing an app: the coding app",
"8. Workspaces and their workspace kinds"), `pi:sessions`. Related plugins: `pi.sessions` (sessions, session
defaults), `pi.layout` (the pane grid), `pi.transcript`, `pi.files`, `pi.terminals`, `pi.search`.
