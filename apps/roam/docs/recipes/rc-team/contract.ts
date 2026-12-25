// The team plugin's kinds: the workspace kind `acme.team.team` (a place for a group's documents: people
// may make one anywhere but in a leaf; a new team gives everyone present Make for documents, Link, Hide and Rename, and
// its agents Make for documents; a quiet team starts without the things from above), and the plugin's one message of
// the day in Pi (`acme.team.motd`: everyone reads it, people with Edit change it), the hub
// `acme.team.hub` (it opens with the hub app), and the Selections of a workspace's sessions and of every document below
// one.
import { bool, editor, type IdOf, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";

/** A team's board (`acme.team.board`), the team kind's own view. */
export const BoardView = teamPlugin.view("board");

/** The hub app (`acme.team.hub`), which a hub opens with. */
export const HubApp = teamPlugin.app("hub");

/** A person's badge (`acme.team.badge`), a view of persons. */
export const BadgeView = teamPlugin.view("badge");

/** The overview (`acme.team.overview`), a view of every workspace. */
export const OverviewView = teamPlugin.view("overview");

/** The sessions view (`acme.team.sessions`), on Pi, the root (another plugin's workspace kind). */
export const SessionsView = teamPlugin.view("sessions");

/** Every document of a team (`acme.team.documents`), a view of teams. */
export const DocumentsView = teamPlugin.view("documents");

/** The teams' home (`acme.team.home`), a global app. */
export const TeamsHomeApp = teamPlugin.app("home");

/** A team: a workspace kind with a view of its own, `acme.team.board`. */
export const Team = teamPlugin.workspace("team", {
	leaf: false,
	make: { atLeast: editor, for: "people" },
	input: obj({ quiet: opt(bool()) }),
	showsThings: true,
});

/** The message of the day: one in Pi, seeded when the kind registers, fixed there. */
export const MotdKind = teamPlugin.thing("motd", {
	version: 1,
	state: { text: str() },
	methods: { setText: method(obj({ text: str({ max: 500 }) })) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["text"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setText"], atLeast: editor },
	},
	seed: { name: "Message of the day", input: {} },
});

/** The message of the day's id. */
export type MotdId = IdOf<typeof MotdKind>;
export const MotdId = str<MotdId>();

/** The hub: it opens with the hub app (`server.ts`), so it and its teams below draw in it. */
export const Hub = teamPlugin.workspace("hub", {
	leaf: false,
	make: { atLeast: editor, for: "people" },
	input: obj({}),
});

/** The sessions right in a workspace, each row with its marks (unread among them), newest first. */
export const TeamSessions = teamPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Every document of a workspace and of everything below it, sessions too, the newest first. */
export const TeamDocuments = teamPlugin.selection("documents", {
	kinds: [DocumentKind],
	depth: "everything",
	sort: [{ by: "madeAt", dir: "desc" }],
});
