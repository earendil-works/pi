// The plugin's texts people read: its kind's title and ticks, the rules' Settings part, the approval request.

import { approvalsPlugin } from "./plugin.ts";

export const messages = approvalsPlugin.messages({
	en: {
		kindTitle: "Bash rules",
		tickRead: "Read",
		tickEdit: "Edit",
		rules: "Rules",
		rulesHelp:
			"One rule per line: allow, ask or deny a pattern (* matches anything), and otherwise allow, ask or deny. The strictest rule that matches wins.",
		problems: (lines: string) => `Not a rule, skipped: line ${lines}`,
		save: "Save",
		requestTitle: "Approve a command",
	},
});
