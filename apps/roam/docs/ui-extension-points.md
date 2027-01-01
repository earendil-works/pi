# UI extension points

Every place a plugin changes Pi Roam's pages from the outside: the component tokens it replaces, the registries it adds
to, and the hooks that hand it a part's model. One index across the base and the built-in plugins, each entry with its
import path and where its rules live; the recipes at the end put several together.

Look up, style and move your own elements only: [page.md](page.md), "Your own elements only", has what to use instead of a
selector into Pi's page, and what isn't possible yet.

## The three mechanisms

[page.md](page.md), "Extending the page: three mechanisms", has the rule and when to use which. In short:

| Mechanism | Who decides when it shows | What it sees |
| --- | --- | --- |
| Replace a token | the page, wherever it draws the token | the token's props: a model, or the finished pieces and `BuiltIn` |
| Add at a place | the place's owner, drawing every entry of the slot | the props its slot gives |
| Declare in place | your component, while it is mounted | your own context |

**Replace a token.** A component token (`plugin(...).component<Props>(short)`) is drawn wherever the page uses it,
by the implementation the `Components` registry resolves. A plugin's implementation with `replaces: true` wins over the
built-in one, whatever its place in plugin order (the first declared replacement in plugin order wins among several);
without `replaces`, a second implementation is reported and the first kept. The replacement gets the token's props,
nothing else: a model to draw (`RailFootView`, `PaneTab`, `SessionStripView`), or the finished pieces and the
built-in view to hand them to (`BuiltIn`: `TitleBarView`, `CodingScreenTitle`, `ComposerFooterView`), or both
(`AnswerFoot`).

```tsx
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { RailFootView } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailFootView, MyFoot, { replaces: true })]);
});
```

**Add at a place.** A place registry (`CodingRailSections`, `SessionParts`, `ComposerParts`, `HomeParts`, `ProfileRows`,
`PiSettings`, `MachineSettingsParts`, `PublicAddressParts`, `ShareParts`, or the helper that contributes to it: `composerPart`,
`sidePart`, `homePart`, `profileRow`) takes each facet's entries, composed in plugin order:
`self.contribute(Registry, [entry])`, each entry `{ slot, part, order?, component }` plus its slot's own fields. Registries that describe a kind or an action
(`CodingRailRows`, `CodingRailActions`, `TabMenuActions`, `PreferenceViews`, `toolCard`, `entryRenderer`, `fileViewer`, `mentionType`, …)
keep a shape keyed by what they describe, and those keyed by a piece of the address (`ModalRoutes`,
`PreferenceSections`) keep that key.

**Declare in place.** `TitleBarItem` and `TitleBarTitle`, rendered inside your own tree, show in the title bar for as
long as they are mounted, with your context; `useChrome` and `usePhoneNavigation` work the same way.

Rules on all three: [page.md](page.md) (tokens, `Components`, the place registries' entry), [apps.md](apps.md) (the
coding app's), target-api §18 (every component), §19 (registries).

## The window and the chrome (`/v1/web/chrome`)

| Name | What | Kind |
| --- | --- | --- |
| `TitleBarView` | the window's title bar over its model: the page's items by `id` (`{ id, node }`), the title's place, `plugins`, `connection`, `account`, `home` (the Pi mark to Home at its start, where the app draws none), and `BuiltIn` | token |
| `TitleBarItem { id?, children }` | a control in the bar, rendered where declared (a session's frame too); `id` lets a `TitleBarView` replacement place or drop it | token (use it) |
| `TitleBarTitle { title, subtitle?, icon? }` | what the page shows, named in the bar; the latest mounted shows | token (use it) |
| `AppTiles`, `PersonInitial` | the apps as a list; a person drawn small | token |
| `useDeviceWay()`, `isPhoneWay(way)` | how Pi goes onto the device the page shows on (`iphone`, `android`, `chrome`, `edge`), `undefined` where it can't or is an app already: for a place of yours that leads to Your settings' section (`ThisDeviceSection`, next row) | hook |
| `MeAddress` | where a place of the person's own settings is in the address: `useRegistry(MeAddress)` (`undefined` until the chrome is there), then `href(MeModalRoute, address.format({ kind: "profile" }))` with `useModalRouteHref()` | registry (read it) |
| `AddToHomeScreen` (`/v1/web/sign-in`) | on an iPhone: what an icon of Pi does, and the button to the page with the steps | token |
| `useChrome(visible)` | an app (`chrome: "app"`) hides or shows the chrome | hook |
| `useTitleRow()`, `useTitleRowRegion(element)` | the window's top row an app shares (`extendIntoTitleBar`): its free spans; a region of your own | hook |
| `usePhoneNavigation({ rail, row, notice })` | an app's controls in a phone bar shared with the host | hook |
| `HostKeepsSignIn`, `HostPhoneRail`, `HostNeedsSeparateBar` | what the page's host says (the host bridge contributes them) | registry |
| `PageRoot` (`/v1/web/kit`) | the page's root, the chrome's frame: one plugin fills it | registry |

Rules: [apps.md](apps.md) "The chrome around an app", [page.md](page.md) "Phone and desktop"; target-api §21 "The
chrome".

## Pages, views and apps (`/v1/web`)

| Name | What |
| --- | --- |
| `thingPage`, `workspacePage`, `workspaceView`, `personView`, `groupView` | a kind's or a workspace kind's look: its views, Settings part, make form |
| `appView` | an app drawing the whole main area (`chrome: "app"`, `extendIntoTitleBar`) |
| `modalRouteView` (`/v1/web/kit`) | a modal route over any page (`?modal=<id>`) |
| `pageHold` | a component the frame renders for the page's life (a `TitleBarItem` on every page) |
| `command`, `useCommand` | a command in ⌘K and its key, handled where its target shows |
| `Recommended`, `MakeElsewhere`, `PiSettings` | kinds offered first in "+ New"; where a kind's make opens; a row of Pi's Settings |
| `Settings`, `AddThing`, `Share`, `Invite`, `ManageDialog`, `MoveDialog`, `PageView`, `HostedView`, `AppCannotShow`, `SheetFrame`, `RowSheet`, `ConfirmPopover`, `ConfirmSheet`, `PickerShell`, `TitleRow`, `HereRows`, `RowList` and the rows, `ErrorLine`, `NotAvailable` | the base's components, each a token (the things plugin implements them) |

Rules: [page.md](page.md), [apps.md](apps.md); target-api §5, §18, §21.

## The coding app (`/v1/web/coding`)

| Name | What | Kind |
| --- | --- | --- |
| `RailView { model }`, `RailRowView { row, model }` | the rail and one row over the rail's headless model | token |
| `RailFootView { model }` | the rail's foot: `frame` (the sidebar, `collapsed`: Elanor's `Sidebar.Trigger` collapses it; or the drawer with `close`), `settings`, `things` | token |
| `CodingRailSections`, `CodingRailRows`, `CodingRailActions` | a labelled action below New (`"header"`) or a group of rows (`"body"`), the appearance of a kind's rows, and a row menu's item | registry |
| `CodingScreenTitle { shows, BuiltIn }` | the title in the bar while the rail is out of view: the session or the focus | token |
| `SessionStripView { tabs }` | a session's tabs on a phone (the strip above the view) | token |
| `useSessionTabs()` | a session's tabs anywhere in its area (the strip, the transcript's dock, an item rendered there): views, shown, show, close, keep, entries, things, open, make, area | hook |
| `useDrawerSwipe({ side, within, enabled, open, onOpen })` | a drawer's swipe, the rail's mirrored for a drawer at the screen's end | hook |
| `RailOpenItem` | the id of ☰, the rail's title bar item on a phone | constant |
| `StartComposer`, `SessionFrame`, `SessionHere` | the start screen's composer; a whole session for another app's pane; who is in a session | token |

```tsx
self.contribute(CodingRailSections, [
	{ slot: "body", part: "acme.boards.recent", title: messages.message("recent"), order: 30, component: Recent },
]);
self.contribute(CodingRailActions, [{ id: "acme.boards.open", title: messages.message("open"), order: 75, run: openRow }]);
```

Rules: [apps.md](apps.md) "Built so the look can change", "The rail's extension points", "The chrome around an app";
target-api §20.

## The pane grid (`/v1/web/layout`)

| Name | What | Kind |
| --- | --- | --- |
| `PaneLayout` | the pane grid every view places: splits and tab groups, chips on a phone | token |
| `PaneTabBar` | a group's band of tabs in every grid on a desktop: spread `band` on its root and each tab's `mark` on the tab's | token |
| `PaneTab { tab, index, tabs, actions }` | one tab of the built-in band, its context menu in it: a replacement draws its own, with the plugins' items (`useRegistry(TabMenuActions)`, those whose `appliesTo` takes `tab.shows`) or without | token |
| `PaneTabMenu { tabs, shown, onShow, onClose }` | the ⋯ of a band, a phone's chips or its strip: the tabs, the shown one's actions, on a phone each tab's page with its items. A strip of your own draws it with the session's tabs (`tabs.views`) | token (use it) |
| `TabMenuActions` | an item in a tab's own menu, `{ id, title, order, icon?, appliesTo?, run }`, given what the tab shows (`TabShows`). Recipe "I want my item in a tab's menu" | registry |

```tsx
function MyTab({ tab, actions }: PaneTabProps) {
	return (
		<span {...tab.mark}>
			<button onClick={() => actions.show(tab.pane)} onPointerDown={(event) => actions.drag(tab.pane, event)} type="button">
				{tab.title}
			</button>
		</span>
	);
}
```

Rules: [page.md](page.md) "Phone and desktop" (panes); target-api §21 "The pane grid".

## Sessions, the transcript and the composer (`/v1/web/transcript`, `/v1/web/sessions`, `/v1/web/subagents`)

| Name | What | Kind |
| --- | --- | --- |
| `AnswerFoot { answer, time, quote, arrived, copy, quoteButton, timeNode, BuiltIn }` | the whole row under a finished answer, its spacing under the text included: the data (`answer.key`, `answer.markdown`, `time.dateTime`, `time.label`, `quote()`), the built-in pieces (`copy`, `quoteButton`, `timeNode`) and the built-in row | token |
| `ComposerFooterView { pickers, location, figures, BuiltIn }` | the session composer's footer row: the model pickers, where the conversation works (the computer icon), the figures; `<BuiltIn {...props} location={null} />` drops the icon | token |
| `Transcript`, `SessionComposer`, `Composer`, `AttachDrop`, `TranscriptColumn`, `TranscriptDock`, `WorkingMark`, `SenderLine`, `PathChip`, `ThingItem`, `MessageMention`, `SessionCommands` | the transcript's parts, each swapped alone | token |
| `TranscriptEntryLink { session, conversation, entry, children }` | One provider serves the whole page. Replace Coding's default with `componentOf(TranscriptEntryLink, MyLink, { replaces: true })`. Return `children(href)` synchronously for every visible committed entry, using the IDs without fetching data. Callers check `useComponent(TranscriptEntryLink)` before offering actions that require links. | token |
| `entryRenderer(self, Entry, Render)` (`EntryRenderers`) | how another plugin's entry kind draws in a transcript | registry |
| `toolCard(self, tool, card)` (`ToolCards`) | a tool call's card | registry |
| `MessageFoot { session, conversation, entry, author }` | the place under a stored message's bubble, on its side (`entry`: the message's; `author`: who sent it, an `InputAuthor`, none where its entry names nobody), empty without a plugin; what a plugin draws brings its own spacing. One plugin fills it. Recipe "I want something under a message: a link to it, what it cost" | token |
| `RunHead { session, conversation, after }` | the place above a run of the agent (from a message to its answer), a row of its own, live and loaded alike (`after`: the entry the run follows, none at the start); no such row without a plugin, no gap where one draws nothing. One plugin fills it. Recipe "I want to show who is speaking, or something else, above each run of the agent" | token |
| `RunLine { session, conversation, run, root, children }` | a run of the agent's work between two texts: `run` (`subscribe`, `get`: its steps so far, live, each call as its card gets it, and its times); `root` goes on the outermost element drawn; `children` is the built-in line, which opens the steps view. Recipe "I want the agent's steps shown in the chat, not only one line" | token |
| `SessionParts`: `{ slot: "header", part, component }`, `sidePart({ token, title, icon, component, … })` | an item of a session frame's header; a view of a session's area ("+" menu, `useSessionSide().open`) | registry |
| `composerPart(self, part)` (`ComposerParts`) | the composer's parts by `slot`: `controls` (beside Send), `footer` (the row below the field), `below` (chips under the frame), `suggestions` (a trigger's list: mentions or text), `attach` (how files attach) | registry |
| `useSessionSide()`, `useOpenConversation()` | the session's area around the caller (open a view); open a subagent's conversation | hook |
| `SessionMark`, `SessionLocation`, `LocationPicker`, `FirstLogin`, … | a session's status mark; where it works; the folder picker | token |
| `ConversationPicker { session, value, onPick }` | a side pane's choice of the conversation it shows (the Files and Changes panes); nothing without subagents | token |
| `useConversationLocation(session, conversation)` | where a session's conversation works (`chosen`: machine id and folder) | hook |
| `usePaneConversations(session)` | the conversations a side pane can show: the main one, then each subagent not archived (`kind`, `conversation`, a subagent's `name`) | hook |
| `SubagentsBar`, `SubagentPane`, `ConversationCommands` | the subagents' summary above the composer; a subagent's view | token, side part |

```tsx
composerPart(self, { slot: "controls", part: "acme.voice.dictate", component: Dictate });
self.contribute(SessionParts, [{ slot: "header", part: "acme.deploy.status", component: DeployStatus }]);
```

Rules: target-api §18 ("Tool cards", the transcript's extension points, `SessionParts`), §9, §20; [sessions.md](sessions.md).

## Other plugins

| Name | Import | What |
| --- | --- | --- |
| `CommandGroup`, `CommandItem`, `CommandMenuButton` | `/v1/web/commands` | a command menu page's choices; the menu's button |
| `fileViewer(self, viewer)` (`FileViewers`), `FilesPane`, `FilePane`, `FolderPicker`, `FilePicker`, `FileLinksProvider` | `/v1/web/files` | how files show; the files' views; the pickers |
| `homePart(self, part)` (`HomeParts`), the squares (`ThingSquare`, `ProviderSquare`, `Act`, `Hero`, …) | `/v1/web/home` | a tile on Home for your app (recipes.md, "I want my app on Home: a tile"); Home's pieces |
| `preferenceView`, `preferenceSection`, `profileRow` (`PreferenceViews`, `PreferenceSections`, `ProfileRows`) | `/v1/web/preferences` | a preference's row, a section of the person's settings, a profile row |
| `ModelPicker`, `ProviderMark`, `ModelCommands`, `ModelChoices`, `ThinkingChoices`, `ModelsRow`, … | `/v1/web/providers` | model choice and providers' rows |
| `MentionTypes`, `mentionType`, `thingMention` | `/v1/web/mentions` | what `@` names and how its chip draws |
| `MachineSettingsParts` | `/v1/web/environments` | a part of every machine's Settings |
| `PublicAddressParts` (`PublicAddressPartsAt` draws a slot) | `/v1/web/things` | where a link would work only on this device: a way to reach the Pi, under an invite link (`invite`) or in "Sign in another device" (`device`) |
| `ShareParts` | `/v1/web/things` | what access given here lets people do through a plugin: atop a place's or a thing's Share (`share`) and in an invite link's sheet (`invite`) |
| `SignInForm`, `SignInPress`, `RestoreBackup`, `ShowAround`, `RadiusMark`, `RadiusSignIn`, `RecoveryKeyRow` | `/v1/web/<plugin>` | their plugins' forms and marks |
| `SessionInfoPane`, `TerminalsPane`, `ChangesPaneToken`, `StepsPane` | `/v1/web/<plugin>` | side views a session opens (`useSessionSide().open`; the Changes pane at a conversation's key, the Files pane at `{ conversation?, spot? }`) |

## Recipes

### A phone's title bar: only the Plugins chip, no ☰, the session's name over where it works

`TitleBarView` keeps the built-in bar without ☰ (by its id, `RailOpenItem`), the account and the connection;
`CodingScreenTitle` titles a session by its name with its machine and folder under it. The rail still opens by its
swipe. Test plugin: `test/plugins/coding-phone-bar`.

```tsx
import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle, TitleBarView, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingScreenTitle, type CodingScreenTitleProps, RailOpenItem } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(TitleBarView, PhoneBar, { replaces: true }),
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
	]);
});

function PhoneBar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const items = model.items.filter((item) => item.id !== RailOpenItem);
	return <BuiltIn {...model} account={null} connection={null} items={items} />;
}

function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	return shows.kind === "session" ? <SessionTitle session={shows.session} /> : <BuiltIn shows={shows} />;
}

const INFO = ["info"] as const;

function SessionTitle({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, INFO);
	const where = useConversationLocation(session, undefined);
	const machines = useMachines(session);
	const chosen = where.kind === "ready" ? where.chosen : null;
	const machine =
		chosen === null || machines.kind !== "ready"
			? undefined
			: machines.rows.find((row) => row.machine === chosen.machine)?.name;
	return (
		<TitleBarTitle
			subtitle={chosen === null || machine === undefined ? undefined : `${machine} · ${chosen.folder}`}
			title={hold.kind === "ready" ? hold.held.data.info.name : ""}
		/>
	);
}
```

### A phone's session tabs without the strip: a button at the bar's end

`SessionStripView` draws no strip but a `TitleBarItem` (it renders inside the session's area, so `tabs` is the area's);
a `TitleBarView` replacement puts that item at the bar's end in the account's place. On a phone, Back from any view
returns to Chat, so no strip is needed to get back.

```tsx
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, SheetFrame, useSheet } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, TitleBarView, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import { type SessionTabs, SessionStripView } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(SessionStripView, TabsButton, { replaces: true }),
		componentOf(TitleBarView, Bar, { replaces: true }),
	]);
});

function TabsButton({ tabs }: { readonly tabs: SessionTabs }) {
	const sheet = useSheet();
	return (
		<TitleBarItem id="acme.tabs">
			<button onClick={() => sheet.open("tabs")} type="button">
				{tabs.views.length}
			</button>
			{sheet.isOpen("tabs") ? (
				<SheetFrame onClose={sheet.close} title="Views">
					{tabs.views.map((view) => (
						<button key={view.pane} onClick={() => tabs.show(view.pane)} type="button">
							{view.title}
						</button>
					))}
					{tabs.entries.map((entry) => (
						<button key={entry.part} onClick={() => tabs.open({ kind: "part", part: entry.part })} type="button">
							+ {entry.title}
						</button>
					))}
				</SheetFrame>
			) : null}
		</TitleBarItem>
	);
}

function Bar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const tabs = model.items.find((item) => item.id === "acme.tabs");
	return <BuiltIn {...model} account={tabs?.node ?? null} items={model.items.filter((item) => item !== tabs)} />;
}
```

### A phone's session tabs in a drawer at the screen's end

The same `SessionStripView` replacement draws an Elanor `Drawer` at the end, opened by a swipe toward the start across
the session's area (`useDrawerSwipe`, never within 48 px of the screen's end: the system's back gesture) and through a
sheet, so Back closes it: the open views (show, close), the session's things not open (`tabs.things`, loading, ready or
failed; opening one moves it into `views`) and the entries "+" offers. Test plugin: `test/plugins/coding-tabs-replaced`.

```tsx
function TabsDrawer({ tabs }: { readonly tabs: SessionTabs }) {
	const sheet = useSheet();
	const open = sheet.isOpen("tabs");
	const swipe = useDrawerSwipe({
		side: "end",
		within: tabs.area,
		enabled: useNarrowViewport(),
		open,
		onOpen: () => sheet.open("tabs"),
	});
	return (
		<Drawer.Root onOpenChange={(next) => (next ? undefined : sheet.close())} open={open || swipe.swiping} swipeDirection="right">
			<Drawer.Portal keepMounted>
				<Drawer.Backdrop ref={swipe.backdrop} />
				<Drawer.Viewport>
					<Drawer.Popup ref={swipe.popup}>
						{tabs.views.map((view) => (
							<button key={view.pane} onClick={() => tabs.show(view.pane)} type="button">
								{view.title}
							</button>
						))}
						{tabs.things.kind === "ready"
							? tabs.things.rows.map((row) => (
									<button key={row.thing} onClick={() => tabs.open({ kind: "thing", thing: row.thing })} type="button">
										{row.name}
									</button>
								))
							: null}
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
```
