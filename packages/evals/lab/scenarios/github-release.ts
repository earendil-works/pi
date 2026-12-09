// A small lookup in a large namespace (GitHub's 91 tools) among all 42 catalog servers.

import type { Scenario } from "../scenario.ts";

// A repository that does not exist, so the answer cannot come from the web or memory.
const release = { tag_name: "v3.14.2", name: "Rocket 3.14.2", published_at: "2026-12-03T10:00:00Z", draft: false };

export default {
	description: "latest release tag of a repository: one call found among 1,200 tools",
	prompt: "What is the latest release of acme-labs/rocket on GitHub? Answer with only the tag.",
	catalog: "all",
	handlers: {
		"github/get_latest_release": (args) => {
			if (args.owner !== "acme-labs" || args.repo !== "rocket") throw new Error("Not Found");
			return release;
		},
		"github/list_releases": () => [release, { ...release, tag_name: "v3.14.1", name: "Rocket 3.14.1" }],
	},
	check: (answer) => answer.trim().replace(/[`*]/g, "") === "v3.14.2" || `answered ${JSON.stringify(answer.trim())}`,
} satisfies Scenario;
