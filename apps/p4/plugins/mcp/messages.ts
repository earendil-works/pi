// The mcp plugin's texts people see: the MCP server's title and ticks, its Make form and Settings part with its
// sign-in, what its connection's status and problems say, and the refusals a person can cause. Imported by the contract and by every
// facet that renders.

import { mcpPlugin } from "./plugin.ts";

/** The mcp plugin's texts, by key. */
export const messages = mcpPlugin.messages({
	en: {
		// The plugin's title (its `pluginTitle`: the Plugins page, the add sheet's rows).
		plugin: "MCP servers",
		kindTitle: "MCP server",
		tickRead: "See its status and tools",
		tickUse: "Use its tools",
		tickEdit: "Change and reconnect it",
		connectsThrough: "Connects through",
		http: "Web address",
		stdio: "Program on This device",
		url: "Address",
		urlPlaceholder: "https://example.com/mcp",
		command: "Command",
		commandPlaceholder: "npx -y @modelcontextprotocol/server-everything",
		folder: "Folder",
		folderPlaceholder: "Home folder",
		stdioLine:
			"Pi starts the program on This device, as the account Pi runs as, and talks to it over its input and output.",
		missingUrl: "Enter the server's address (http:// or https://).",
		missingCommand: "Enter the command that starts the server.",
		badFolder: "The folder is a full path, starting with /.",
		save: "Save",
		reconnect: "Reconnect",
		tools: "Tools",
		noTools: "The server offers no tools.",
		connecting: "Connecting…",
		connected: "Connected",
		connectedTools: (count: number) => (count === 1 ? "Connected · 1 tool" : `Connected · ${count} tools`),
		signIn: "Needs a sign-in",
		failed: "Can't connect",
		retrying: "Pi tries again in a moment.",
		details: "Details",
		copied: "Copied",
		unreachable: "The server can't be reached. Check the address, and that the server is running.",
		httpStatus: (status: number) => `The server answered HTTP ${status}. Check the address.`,
		notMcp: "The server didn't answer as an MCP server.",
		serverError: "The server answered with an error.",
		noProgram: "The program wasn't found. Check the command, and the folder if you gave one.",
		exited: "The program ended before it answered.",
		closed: "The server ended the connection.",
		timedOut: "The server didn't answer in time.",
		connectFailed: "Pi couldn't connect to the server.",
		signInNeeded: "The server asks you to sign in.",
		signInAgainNeeded: "The server's sign-in ran out. Sign in again.",
		signInBrowser: "Sign in in the browser",
		signInAction: "Sign in",
		signInAgainAction: "Sign in again",
		signOut: "Sign out",
		addressChanged: "The server's address changed during the sign-in. Sign in again.",
		stdioNeedsDevice: "Only people who may use This device can run a program on it.",
		notConnected: "The server isn't connected.",
		sourceFixed: "This server's address and sign-in come with Pi's own sign-in, and can't be changed here.",
		sourceGone: "a sign-in no longer here",
		signedInThrough: (label: string) => `Signed in through ${label}`,
	},
});
