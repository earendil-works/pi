// The same prompt against the real Radius MCP server of ~/.pi/agent/mcp.json and its signed-in account (read-only
// calls). The check only asks for a plausible member list of the earendil org.

import type { Scenario } from "../scenario.ts";

export default {
	description: "list the members of the earendil Radius org through the real Radius MCP server",
	prompt: "please list all members in the radius earendil org",
	check: (answer) => {
		const emails = new Set(answer.match(/[\w.+-]+@earendil\.com/g) ?? []);
		return emails.size >= 10 || `only ${emails.size} @earendil.com addresses`;
	},
} satisfies Scenario;
