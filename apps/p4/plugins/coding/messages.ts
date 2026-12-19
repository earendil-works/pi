// The coding plugin's texts people see: the project kind's titles, the app's screens and the refusals people cause.

import { formatNumber, formatTime } from "@earendil-works/p4/v1";
import { codingPlugin } from "./plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The coding plugin's texts, by key. */
export const messages = codingPlugin.messages({
	en: {
		app: "Coding",
		project: "Project",
		projectView: "Project",
		noMachine: "There is no machine to work on here: pick one.",
		pick: "Pick a project or a session",
		whatToDo: "What do you want to do?",
		startApp: "Start app",
		startAppLine: "What everyone sees first, at home.",
		/**
		 * The start screen's sentence: "Work without a project" (a scratch folder: "… on 🖥 build-box" off This device) or
		 * "Work in <folder on machine>" with no project, "Work on <place> in <folder on machine>" at a project or another
		 * place.
		 */
		work: "Work",
		withoutProject: "without a project",
		atMachine: "at",
		workIn: "Work in",
		workOn: "Work on",
		workOnIn: "in",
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
		/** Global in Where's list: where a session with no project is made. */
		noProject: "No project",
		/** The end of Where's list: a project made at the root, chosen at once. */
		newProject: "New project…",
		/** The last row of Where's list with no project: the location page, a folder without a project. */
		chooseAFolder: "Choose a folder…",
		sessionName: "Session",
		cantStartHere: "A session can't be started here.",
		chooseModelFirst: "Choose a model first.",
		firstNotSent: "The session was made, but this message couldn't be sent to it.",
		/** The start screen closed while a send waited for the place to load: nothing was made. */
		startClosed: "The start screen closed before this message was sent.",
		/** A failed first message's session takes the next send (its location shown read only). */
		sendsIntoKept: "Sending again goes into the session already started, working where shown.",
		notAvailable: "Not available",
		name: "Name",
		folder: "Folder",
		chooseFolder: "Choose its folder.",
		chooseFolderShort: "Choose",
		model: "Model",
		next: "Next",
		make: "Make",
		rail: "Projects and sessions",
		openRail: "Projects and sessions",
		collapseRail: "Collapse sidebar",
		expandRail: "Expand sidebar",
		resizeRail: "Resize the sidebar",
		settings: "Settings",
		home: "Home",
		sessionSettings: "Session Settings",
		sessionSettingsShare: "Share",
		sessionSettingsManage: "Manage",
		inbox: "Inbox",
		inboxSubtitle: "Requests from your workspaces",
		inboxCount: (count: string, single: boolean) =>
			single ? `Inbox, ${count} request waiting` : `Inbox, ${count} requests waiting`,
		inboxBadgeOverflow: "99+",
		inboxWaiting: "Waiting for me",
		inboxDecline: "Decline",
		inboxDeclining: "Declining request…",
		inboxDeclineFailed: "Couldn’t decline the request.",
		inboxUndo: "Undo",
		inboxPlugin: "Plugin",
		inboxOpenSession: "Open in session",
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
		inboxEmpty: "No requests are waiting for you.",
		inboxUnavailable: "The Inbox is unavailable.",
		inboxLoadFailed: "Couldn't load the Inbox.",
		inboxCountFailed: "Couldn't load the Inbox count.",
		inboxRetry: "Retry",
		inboxMore: "Load more",
		inboxBack: "Back to Inbox",
		inboxPrevious: "Previous request",
		inboxNext: "Next request",
		requestOpenConversation: "Open conversation",
		requestUnavailable: "This request is unavailable.",
		requestLoadFailed: "Couldn't load the request.",
		// The rail's top row.
		new: "New",
		searchSessions: "Search sessions",
		closeSearch: "Close search",
		sessionSearchResults: "Sessions",
		messageSearchResults: "Messages",
		moreSessionMatches: "More sessions",
		sessionSearchUnavailable: "Session title search is unavailable.",
		searching: "Searching…",
		searchEmpty: "No results found",
		messageSearchEmpty: "No matching messages.",
		searchMatches: (count: number) => (count === 1 ? "1 result" : `${count} results shown`),
		searchUnavailable: "Message search is unavailable.",
		searchRetry: "Retry",
		// The rail foot's things switch: what a press does.
		showThings: "Show things",
		hideThings: "Hide things",
		// The rail's Pinned section: its label, More for its next page.
		pinned: "Pinned",
		more: "More",
		nothingArchived: "Nothing archived.",
		// An open place with nothing to show, where its rows would start.
		nothingHere: "Nothing here yet.",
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
		newKind: (kind: string) => `New ${kind}`,
		newAny: "New Thing…",
		// The row menu.
		pin: "Pin",
		unpin: "Unpin",
		open: "Open",
		newIn: (name: string) => `New in ${name}…`,
		rename: "Rename",
		copyLink: "Copy link",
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
		back: "Back to all settings",
		you: "You",
		yourName: "Your name",
		fromAbove: "Inherited",
		showsThings: "Inherit things",
		people: "People",
		makeOneHere: "Make one here",
		useAbove: "Use the inherited one again",
		hiddenHere: "Disabled here",
		add: "Add",
		removeHere: "Delete",
		// A session's area: the transcript's name among its views, a view while its name loads, the phone's strip.
		chat: "Chat",
		loading: "Loading…",
		views: "Views",
		closeView: (view: string) => `Close ${view}`,
		unseen: "New",
		// The "+" adding a view to a session's area (`add-view.tsx`).
		addView: "Add a view",
		thingsHere: "Things here",
		backToAddView: "Back to Add a view",
		openInTab: "Already open in a tab",
		// Things · N in a session's header (`session-things.tsx`).
		sessionThings: (count: number) => `Things · ${count}`,
		sessionThingsTitle: "This session's things",
		// Who is in the session, its chip above the composer (`session-here.tsx`): the words, then its label naming the
		// people here.
		hereRest: (count: number) => `+ ${formatNumber(count)} others`,
		accessCount: (count: number) => `${formatNumber(count)} with access`,
		hereNamed: (names: string, count: number) => (count === 1 ? `${names} is here` : `${names} are here`),
		hereMore: (count: number) => `${count} more`,
		// A place's own access, in the session's chip label and the rail's mark (`access.ts`).
		accessPrivate: "Private",
		accessShared: (count: number) =>
			count === 1 ? "Shared with 1 person or group" : `Shared with ${count} people or groups`,
		hereShare: "Share",
		// The chip's label while the reader is alone and the session gives nobody a role (its stand-in).
		hereShareSession: "Invite people to this session",
	},
});
