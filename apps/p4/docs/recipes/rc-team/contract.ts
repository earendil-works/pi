// The team plugin's kinds: the workspace kind `@earendil-works/p4-team.team` (a place for a group's notebooks: people
// may make one anywhere but in a leaf; a new team gives everyone present Make for notebooks, Link, Hide and Rename, and
// its agents Make for notebooks; a quiet team starts without the things from above), and the plugin's one message of
// the day in Pi (`@earendil-works/p4-team.motd`: everyone reads it, people with Edit change it), the app's root kind
// `@earendil-works/p4-team.hub`, and the Selection of a workspace's sessions.
import { bool, type IdOf, makeTick, method, NotesKind, obj, opt, SessionWorkspace, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";

/** A team: a workspace kind with a view of its own, `@earendil-works/p4-team.board`. */
export const Team = teamPlugin.workspace("team", {
	leaf: false,
	makers: "people",
	input: obj({ quiet: opt(bool()) }),
	defaultTicks: {
		everyone: [makeTick(NotesKind), "link", "hide", "rename"],
		agents: [makeTick(NotesKind)],
	},
	showsPeople: true,
	showsThings: true,
	views: [teamPlugin.view("board")],
});

/** The message of the day: one in Pi, made when the kind registers, made again if deleted. */
export const MotdKind = teamPlugin.thing("motd", {
	version: 1,
	makers: "plugin",
	state: { text: str() },
	methods: { setText: method(obj({ text: str({ max: 500 }) })) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["text"] },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setText"] },
	},
	defaultTicks: { everyone: ["read"], agents: ["read"], guests: ["read"] },
	one: { name: "Message of the day", input: {} },
});

/** The message of the day's id. */
export type MotdId = IdOf<typeof MotdKind>;
export const MotdId = str<MotdId>();

/** The hub: the team app's root kind. Its teams below draw in the team app. */
export const Hub = teamPlugin.workspace("hub", {
	leaf: false,
	makers: "people",
	input: obj({}),
	defaultTicks: { everyone: [makeTick(Team)] },
});

/** The sessions right in a workspace, each row with its marks (unread among them), newest first. */
export const TeamSessions = teamPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
