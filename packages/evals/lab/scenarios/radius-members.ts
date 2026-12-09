// The prompt DeepSeek and GLM stumbled on (calling the namespace, `const api = await api(...)`), against the fake
// Radius server among all 42 catalog servers.

import type { Scenario } from "../scenario.ts";

const MEMBERS = [
	["usr_1", "ada@example.com", "owner"],
	["usr_2", "grace@example.com", "admin"],
	["usr_3", "linus@example.com", "member"],
	["usr_4", "margaret@example.com", "member"],
	["usr_5", "dennis@example.com", "member"],
	["usr_6", "barbara@example.com", "admin"],
] as const;

export default {
	description: "list the members of a Radius org: one large namespace (133 tools) among 42 servers",
	prompt: "please list all members in the radius example org",
	catalog: "all",
	handlers: {
		"radius/organizations_list": () => ({
			ok: true,
			organizations: [{ id: "org_1", name: "Example", slug: "example", role: "owner", selected: true }],
		}),
		"radius/members_list": () => ({
			ok: true,
			members: MEMBERS.map(([user_id, email, role]) => ({
				user_id,
				email,
				role,
				two_factor_enabled: role !== "member",
				created_at: "2026-05-07T08:52:37.833Z",
				updated_at: "2026-05-07T08:52:37.833Z",
				groups: [],
			})),
		}),
	},
	check: (answer) => {
		const missing = MEMBERS.filter(([, email]) => !answer.includes(email)).map(([, email]) => email);
		return missing.length === 0 || `missing ${missing.join(", ")}`;
	},
} satisfies Scenario;
