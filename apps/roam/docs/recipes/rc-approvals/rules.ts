// Bash rules: which commands an agent runs at once, which wait for a person, and which it may not run.
// Pure, no Pi Roam import: the worker's gate decides with it, the page checks a text with it, the tests call it.
//
// A rules text is one rule per line: `allow <pattern>`, `ask <pattern>`, `deny <pattern>`, `otherwise allow|ask|deny`
// (the verdict for a command no pattern matches; `ask` without the line), blank lines and `#` comments. A pattern
// matches a whole simple command, words compared with whitespace collapsed: `*` matches any text, and a pattern
// ending in ` *` also matches the command without arguments (`git diff *` matches `git diff` and `git diff a.txt`).
//
// A command line is split into its simple commands at `;`, `&`, `&&`, `|`, `||` and line breaks, each checked on its
// own: the strictest verdict wins (deny over ask over allow), and in each command deny patterns win over ask
// patterns, which win over allow patterns (`allow git *` with `ask git push *` asks for a push). The split ignores
// quotes, so a quoted separator splits too: that can only make a verdict stricter. A command the split can't see
// into (`$(…)`, backticks, `<(…)`, `>(…)`) is asked at least. Leading `NAME=value` assignments and grouping
// (`(`, `{`, `!`) are skipped before matching.
//
// Rules are a convenience, not a sandbox: `allow find *` also allows `find . -exec rm {} +`, and `allow echo *` a
// redirection into any file. Allow narrow patterns.

/** A rule's verdict; also what an unmatched command gets (`otherwise`). */
export type Verdict = "allow" | "ask" | "deny";

/** One parsed rule: its verdict, its pattern as written, and its matcher. */
export type Rule = { readonly verdict: Verdict; readonly pattern: string; readonly matches: RegExp };

/** A parsed rules text: its rules in order, the verdict for an unmatched command, and the lines it couldn't read. */
export type Rules = {
	readonly rules: readonly Rule[];
	readonly otherwise: Verdict;
	readonly problems: readonly { readonly line: number; readonly text: string }[];
};

/** What `decide` answers: the verdict, and the rule that gave it (none: `otherwise`, or a command it can't see into). */
export type Decision = { readonly verdict: Verdict; readonly because: string };

/** The rules a new rules thing starts with: read-only commands allowed, the rest asked. */
export const DEFAULT_RULES = `# One rule per line: allow, ask or deny a pattern; * matches anything.
# The strictest rule that matches wins: deny, then ask, then allow.
allow ls *
allow cat *
allow pwd
allow git status *
allow git diff *
allow git log *
allow rg *
ask git push *
deny rm -rf /*
otherwise ask
`;

const VERDICTS: readonly Verdict[] = ["allow", "ask", "deny"];

/** Parses a rules text; a line it can't read is listed in `problems` and otherwise skipped. */
export function parseRules(text: string): Rules {
	const rules: Rule[] = [];
	const problems: { line: number; text: string }[] = [];
	let otherwise: Verdict = "ask";
	text.split("\n").forEach((raw, index) => {
		const line = raw.trim();
		if (line === "" || line.startsWith("#")) return;
		const [word = "", ...rest] = line.split(/\s+/);
		const pattern = rest.join(" ");
		const verdict = VERDICTS.find((each) => each === pattern);
		if (word === "otherwise" && verdict !== undefined) otherwise = verdict;
		else if (isVerdict(word) && pattern !== "") rules.push({ verdict: word, pattern, matches: matcher(pattern) });
		else problems.push({ line: index + 1, text: raw });
	});
	return { rules, otherwise, problems };
}

/** The verdict for `command` under every one of `rules` (a parsed text per rules thing): the strictest. */
export function decide(rules: readonly Rules[], command: string): Decision {
	const [first, ...rest] = rules.map((each) => decideOne(each, command));
	if (first === undefined) return { verdict: "allow", because: "no rules" };
	return rest.reduce((strictest, each) => (rank(each.verdict) > rank(strictest.verdict) ? each : strictest), first);
}

/** The verdict of one rules text for a whole command line: its strictest simple command's. */
function decideOne(rules: Rules, command: string): Decision {
	const opaque = /\$\(|`|<\(|>\(/.test(command);
	let strictest: Decision | undefined = opaque
		? { verdict: rules.otherwise === "deny" ? "deny" : "ask", because: "a command it can't see into ($(…), `…`)" }
		: undefined;
	for (const simple of simpleCommands(command)) {
		const decision = decideSimple(rules, simple);
		if (strictest === undefined || rank(decision.verdict) > rank(strictest.verdict)) strictest = decision;
	}
	return strictest ?? { verdict: rules.otherwise, because: "otherwise" };
}

/** One simple command's verdict: deny patterns first, then ask, then allow, then `otherwise`. */
function decideSimple(rules: Rules, command: string): Decision {
	for (const verdict of ["deny", "ask", "allow"] as const) {
		const rule = rules.rules.find((each) => each.verdict === verdict && each.matches.test(command));
		if (rule !== undefined) return { verdict, because: `${rule.verdict} ${rule.pattern}` };
	}
	return { verdict: rules.otherwise, because: `otherwise ${rules.otherwise}` };
}

/** A command line's simple commands, whitespace collapsed, assignments and grouping in front skipped. */
export function simpleCommands(command: string): string[] {
	return command
		.split(/&&|\|\||[;&|\n]/)
		.map((part) =>
			part
				.replace(/^[\s({!]+/, "")
				.replace(/[\s)}]+$/, "")
				.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "")
				.replace(/\s+/g, " "),
		)
		.filter((part) => part !== "");
}

/** A pattern's matcher over a whole simple command. */
function matcher(pattern: string): RegExp {
	const words = pattern.replace(/\s+/g, " ");
	const open = words.endsWith(" *");
	const body = (open ? words.slice(0, -2) : words)
		.split("*")
		.map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
		.join(".*");
	return new RegExp(`^${body}${open ? "(?: .*)?" : ""}$`, "s");
}

function isVerdict(word: string): word is Verdict {
	return VERDICTS.some((each) => each === word);
}

function rank(verdict: Verdict): number {
	return VERDICTS.indexOf(verdict);
}
