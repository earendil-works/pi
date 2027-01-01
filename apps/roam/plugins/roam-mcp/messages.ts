// The person's Connected apps section and the one-time instructions for an MCP client.

import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { roamMcpPlugin } from "./plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The Roam MCP plugin's texts. */
export const messages = roamMcpPlugin.messages({
	en: {
		connectedApps: "Connected apps",
		intro: (days: number) =>
			`Connect an MCP client to a workspace on your behalf. It can never do more than you can. Tokens expire after ${formatNumber(days)} days without use.`,
		yourApps: "Your apps",
		noApps: "You haven't connected any apps.",
		connectApp: "Connect an app…",
		thisPi: "This Pi",
		allowGuests: "Let guests connect apps",
		guestPolicy: "When off, only owners can connect apps. Guests' existing apps pause until you turn this back on.",
		paused: "An owner has turned off guest access. Your apps are paused, but you can still revoke them.",
		appLimit: (limit: number) =>
			`Revoke an app before connecting another. You can have up to ${formatNumber(limit)} connected apps.`,
		connectTitle: "Connect an app",
		appName: "App name",
		workspace: "Workspace",
		chooseWorkspace: "Choose a workspace…",
		searchWorkspaces: "Search workspaces",
		noWorkspaces: "No workspaces available.",
		noMatches: "No matches.",
		role: "Maximum role",
		viewer: "Viewer",
		participant: "Participant",
		editor: "Editor",
		admin: "Admin",
		readOnly: "Read only",
		readOnlyHint: "Block changes even if the role allows them.",
		descendants: "Include workspaces below this one",
		limit: "Choose the least access this app needs. You'll see its token only once.",
		connect: "Connect",
		setup: (name: string) => `Set up ${name}`,
		direct: "Use a direct connection to this Pi over localhost or trusted HTTPS. Relays aren't supported.",
		instructions:
			"In your MCP client, choose Streamable HTTP and use this server URL. Set the Authorization header to Bearer followed by a space and the token.",
		serverUrl: "Server URL",
		copyUrl: "Copy server URL",
		token: "App token",
		copyToken: "Copy token",
		copied: "Copied",
		copyFailed: "Couldn't copy. Select the text and copy it manually.",
		once: "Save the token in the app's secret store before closing. You can't see it again. Never put it in a URL or chat.",
		done: "Done",
		below: (place: string) => `${place} and below`,
		roleLimit: (role: string) => `Up to ${role}`,
		readLimit: (role: string) => `Up to ${role} · Read only`,
		neverUsed: "Never used",
		lastUsed: (at: number) => `Last used ${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `Revoke access for ${name}`,
		revokeTitle: (name: string) => `Revoke access for “${name}”?`,
		revokeHint: "This token will stop working. Past activity will still appear here.",
		revoke: "Revoke",
		revoked: (name: string) => `Revoked access for ${name}`,
		activity: "Recent activity",
		noActivity: "No app activity yet.",
		started: (at: number) => `Started · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `Completed · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `Failed · ${formatTime(at, WHEN)}`,
		loadMore: "Load more",
	},
});
