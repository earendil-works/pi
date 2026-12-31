// The coding plugin's texts people see: the project kind's titles, the app's screens and the refusals people cause.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { codingPlugin } from "./plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** An elevation's end, its day and time. */
const ELEVATED_UNTIL: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" };

/** The coding plugin's texts, by key. */
export const messages = codingPlugin.messages({
	en: {
		app: "Coding",
		project: "Project",
		projectView: "Project",
		noMachine: "There is no machine to work on here: pick one.",
		pick: "Pick a project or a session",
		whatToDo: "What do you want to do?",
		/**
		 * The start screen's sentence, one per shape, its pickers where its values stand (`start-where.tsx` cuts the text
		 * there, so each language puts them where its words need them; the words between are trimmed, a gap sets the
		 * pickers apart). With no project: "Work without a project" for a scratch folder (`where`: Where's pill, reading
		 * `withoutProject` or `withoutProjectAt`), "Work in ~/code/pi at build-box" for a folder (`folder`: Where's pill,
		 * reading the folder on its machine). At a project (or another place): "Work on webshop" (`place`: Where's pill),
		 * and once another folder is picked "Work on webshop in ~/code/pi at build-box" (`folder`: the folder's pill).
		 */
		work: (where: string) => `Work ${where}`,
		workIn: (folder: string) => `Work in ${folder}`,
		workOn: (place: string) => `Work on ${place}`,
		workOnIn: (place: string, folder: string) => `Work on ${place} in ${folder}`,
		/**
		 * Where's pill for a scratch folder, read inside `work`: on This device "without a project"; on another machine
		 * "without a project at build-box", `without` this text and `machine` the machine's name, the words between quiet
		 * (kept as written, spaces included).
		 */
		withoutProject: "without a project",
		withoutProjectAt: (without: string, machine: string) => `${without} at ${machine}`,
		/** Beside a project working in its default folder: the location page, another folder there. */
		changeFolder: "Change folder",
		/** The location page's group of a project's own folder, the way back to it. */
		projectFolder: (name: string) => `${name}'s folder`,
		/** The sentence's ×: back to no project and the location its Defaults give. */
		resetWhere: "Start over with no project",
		whereTitle: "Where the session is made",
		/** The command menu's chip over Where's page. */
		changeProject: "Change project",
		/** A failure's own words, as a menu group's title. */
		errorText: (text: string) => `${text}`,
		/** Global in Where's list, and the chip once the project is taken away: no project, a folder picked. */
		noProject: "No project",
		/**
		 * The end of Where's list: a project made at the root, chosen at once; also the command menu's and the rail ⋯'s
		 * entry opening a project's make form.
		 */
		newProject: "New project…",
		sessionName: "Session",
		cantStartHere: "A session can't be started here.",
		/** The start screen where the reader's role makes no session: its heading, then why and what to do instead. */
		cantStartTitle: "You can't start a session here",
		cantStartWhy:
			"Your role here doesn't let you start sessions. Open what's shared with you from the sidebar, or ask someone with access here to give you a role.",
		/** Under the why, where the reader may start a session elsewhere: the place picker follows. */
		cantStartElsewhere: "Or start one somewhere you can:",
		/** The place picker's words there, no place chosen yet. */
		choosePlace: "Choose a place",
		chooseModelFirst: "Choose a model first.",
		/** The start screen closed while a send waited for the place to load: nothing was made. */
		startClosed: "The start screen closed before this message was sent.",
		notAvailable: "Not available",
		name: "Name",
		folder: "Folder",
		chooseFolder: "Choose its folder.",
		chooseFolderShort: "Choose",
		model: "Model",
		make: "Make",
		rail: "Projects and sessions",
		openRail: "Projects and sessions",
		collapseRail: "Collapse sidebar",
		expandRail: "Expand sidebar",
		resizeRail: "Resize the sidebar",
		settings: "Settings",
		home: "Home",
		search: "Search",
		inbox: "Inbox",
		inboxSubtitle: "Requests from your agents",
		inboxCount: (count: string, single: boolean) =>
			single ? `Inbox, ${count} request waiting` : `Inbox, ${count} requests waiting`,
		inboxBadgeOverflow: "99+",
		inboxWaiting: "Waiting for me",
		inboxDecline: "Decline",
		inboxDeclining: "Declining request…",
		inboxDeclineFailed: "Couldn't decline the request.",
		inboxUndo: "Undo",
		inboxPlugin: "Plugin",
		inboxOpenSession: "Open in session",
		inboxExpandTitle: "Show full title",
		inboxCollapseTitle: "Collapse title",
		inboxHistory: "History",
		inboxAnswered: "You answered",
		inboxAnsweredBy: (name: string) => `Answered by ${name}`,
		inboxResolved: "Resolved",
		inboxDeclined: "Declined",
		inboxYouDeclined: "You declined",
		inboxDeclinedBy: (name: string) => `Declined by ${name}`,
		inboxExpired: "Expired",
		inboxWithdrawn: "Withdrawn",
		inboxClosed: "Closed",
		inboxTime: (at: number) => formatTime(at, WHEN),
		inboxClosedAt: (at: number) => `Closed ${formatTime(at, WHEN)}`,
		inboxResponses: (count: number, total: number) => `${formatNumber(count)} of ${formatNumber(total)} responded`,
		inboxEmpty: "All caught up",
		inboxUnavailable: "The Inbox is unavailable.",
		inboxLoadFailed: "Couldn't load the Inbox.",
		inboxCountFailed: "Couldn't load the Inbox count.",
		inboxRetry: "Retry",
		inboxMore: "Load more",
		inboxBack: "Back to Inbox",
		inboxPrevious: "Previous request",
		inboxNext: "Next request",
		requestUnavailable: "This request is unavailable.",
		requestLoadFailed: "Couldn't load the request.",
		// The rail's top row.
		new: "New",
		// The rail foot's things switch: what a press does.
		hideThings: "Hide things",
		showContent: "Show content",
		showAllThings: "Show all things",
		// The rail's Pinned section: its label, More for its next page.
		pinned: "Pinned",
		// The rail's Hidden section: its label (its More shares `more`).
		hidden: "Hidden",
		more: "Load more",
		nothingArchived: "Nothing archived.",
		// An open place with nothing to show, where its rows would start.
		nothingHere: "Nothing here yet.",
		// An open session with no things of its own, where its things would start.
		noThings: "No things",
		// An open place whose sessions all show in the Pinned section, in its rows' place.
		inPinned: (count: number) => (count === 1 ? "1 session in Pinned" : `${count} sessions in Pinned`),
		restore: "Restore",
		// An archived row's click, for assistive technology.
		restoreAndOpen: "Restores and opens it",
		archivedIn: (place: string) => `in ${place}`,
		deleteArchived: (name: string) => `Delete ${name}`,
		// The rail's things (things on): a level's group's name below the root, for assistive technology (the root's
		// label is its word, "Global"), the fold of the disabled ones (the inherited ones': `fromAbove`).
		things: "Things",
		disabled: "Disabled",
		loadingThings: "Loading…",
		thingsFailed: "The things here couldn't be loaded.",
		fixed: "Fixed: it comes with this place",
		opensIn: (app: string) => `Opens in ${app}`,
		openIn: (app: string) => `Open in ${app}`,
		expand: (name: string) => `Show what is in ${name}`,
		collapse: (name: string) => `Hide what is in ${name}`,
		actions: (name: string) => `Actions for ${name}`,
		// The rail's top "+ New" and its ⋯ (rail-new.tsx).
		newMore: "More to make",
		/**
		 * The ⋯'s entry for a kind with no entry of its own (sessions and projects take `newSession` and `newProject`):
		 * `kind` is the kind's title as it stands alone ("Board"), capitalised, of any gender, so write a form that holds
		 * it as a label where the words around would have to agree with it.
		 */
		newKind: (kind: string) => `New ${kind}`,
		newAny: "New thing…",
		// The row menu.
		pin: "Pin",
		unpin: "Unpin",
		// The row menu's Hide/Unhide session: keep a session out of the sidebar without archiving it, and bring it back.
		hideSession: "Hide",
		unhideSession: "Unhide",
		open: "Open",
		rename: "Rename",
		newThing: "New…",
		openSettings: "Open settings",
		// The row menu's key (`rail-keys.ts`), as the keys editor lists it.
		openRowMenu: "Open row menu",
		// The command menu's commands (`commands.tsx`, `pane-commands.tsx`).
		newSession: "New session",
		pinSession: "Pin session",
		unpinSession: "Unpin session",
		renameProject: "Rename project…",
		archiveProject: "Archive project",
		deleteProject: "Delete project…",
		restoreProject: "Restore project…",
		showSidebar: "Show sidebar",
		hideSidebar: "Hide sidebar",
		closeSidePanel: "Close side panel",
		openInbox: "Open Inbox",
		hide: "Disable here",
		show: "Enable here",
		share: "Share…",
		move: "Move…",
		archive: "Archive",
		remove: "Delete…",
		cancel: "Cancel",
		removeTitle: (name: string) => `Delete “${name}”?`,
		removeWorkspace:
			"It goes with everything in it: the places and sessions below, and every thing living there, including ones you can't see. This can't be undone.",
		removeThing: "It goes for everyone, everywhere it shows. This can't be undone.",
		notAllowed: "You can't do that here any more.",
		// The dialogs and the rail's folds.
		close: "Close",
		fromAbove: "Inherited",
		add: "Add",
		removeHere: "Delete",
		// A session's area: the transcript's name among its views, a view while its name loads, the phone's strip.
		chat: "Chat",
		loading: "Loading…",
		views: "Views",
		closeView: (view: string) => `Close ${view}`,
		unseen: "New",
		// The "+" adding a view to a session's area (`add-view.tsx`); its label while it offers things not open (its dot).
		addView: "Add a view",
		addViewUnopened: "Add a view, things here not open",
		// Things · N in a session's header (`session-things.tsx`).
		sessionThings: (count: number) => `Things · ${count}`,
		sessionThingsTitle: "This session's things",
		// Who is in the session, its chip above the composer (`session-here.tsx`): the words, then its label naming the
		// people here.
		hereRest: (count: number) => `+ ${formatNumber(count)} others`,
		accessCount: (count: number) => `${formatNumber(count)} with access`,
		/**
		 * `names`: up to two names, then `hereMore` for the rest, joined by the page in the language's own list form
		 * (`Intl.ListFormat`: "Kim, Leo, and 3 more"); `count`: everyone else here.
		 */
		hereNamed: (names: string, count: number) => (count === 1 ? `${names} is here` : `${names} are here`),
		hereMore: (count: number) => `${formatNumber(count)} more`,
		// A place's own access, in the session's chip label and the rail's mark (`access.ts`).
		accessPrivate: "Private",
		accessShared: (count: number) =>
			count === 1 ? "Shared with 1 person or group" : `Shared with ${count} people or groups`,
		hereShare: "Share",
		// The session's elevations in its dock (`session-elevated.tsx`) and the rail's mark (`rail-access.tsx`).
		elevatedCount: (count: number) =>
			count === 1 ? "The agents are Admin at 1 place" : `The agents are Admin at ${formatNumber(count)} places`,
		elevatedTitle: "Agents' Admin",
		elevatedAt: (place: string) => place || "A place you can't see",
		/**
		 * Under an elevation's place, one per shape: who gave it (`by`, where the reader may know) and until when (a time,
		 * or until someone takes it back).
		 */
		elevatedByUntil: (by: string, until: number) => `Given by ${by} until ${formatTime(until, ELEVATED_UNTIL)}`,
		elevatedByOpen: (by: string) => `Given by ${by} until taken back`,
		elevatedUntil: (until: number) => `Until ${formatTime(until, ELEVATED_UNTIL)}`,
		elevatedOpen: "Until taken back",
		elevatedTakeBack: "Take back",
		elevatedTakeBackAll: "Take back all",
		// The chip's label while the reader is alone and the session gives nobody a role (its stand-in).
		hereShareSession: "Invite people to this session",
		// The Project tools' Settings (`switchesPage`): the note, what hiding them means, a row per switch.
		projectToolsTitle: "Project tools",
		projectToolsNote: "Agents set up projects: a folder on a machine that sessions start in.",
		projectToolsHidden: "Disabled here: agents here and below get no project tools.",
		projectToolMake: "Make projects",
	},
});
