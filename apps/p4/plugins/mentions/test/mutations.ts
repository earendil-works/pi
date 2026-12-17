// The mutation check (testing.md rule 12; `test/mutate.ts`) for the mentions plugin's rules (ERNDL-1496, ERNDL-1547): a
// mention the agents can't open carries its ids and no content; the check opens the thing as the agents, a refusal is no error; the
// session's own agent from its workspace; the composer asks per subject without an answer, a recheck about every chip
// and owed when cut short, an answer dropped with its subject's leaving the draft; Things here without a thing hidden
// here; a document's expansion says what it left; the input's mention count bound; each mention's share of the input's
// bytes, the blocks' own text counted; a type's error gives a fixed reason, its forbidden unavailable; a subject
// nothing checked is not stored; no lines left keeps nothing; the composer's check is a person's; the feed empties the
// expansions; on the page, obsolete reports are dropped, a late check rechecks, a draft's subject is checked, the
// groups keep their fixed order, the things list is split once, punctuation matches no words; the `@` query holds two
// spaces, and words matching nothing after it show no list (ERNDL-1612); a space after a mention's text makes its chip,
// and a changed query cancels its running search (ERNDL-1768); the list while a search is out: nothing found yet
// answers nothing (the earlier items stay, stale, disabled rows), the last list stays until an item is found, what is
// found comes before the stale, a group back in the list joins below, another component under a source's key starts
// with nothing and so does a source rendered again after it left (also where a queued report is replayed after it
// came back), the groups that stay keep their order when a source is gone, only the current query's failures show, a
// search starting over says so before the page's effects, and Go to opens no stale row. Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/mentions/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const M = "plugins/mentions";
const WORKER = [`${M}/test/worker.test.ts`];
const THINGS = [`${M}/test/things-type.test.ts`];
// The page's rules on page stand-ins (`web.stand-ins.test.tsx`; ERNDL-1768): each `fails` is what the rule's failure prints,
// never a case's title: an assertion's message, an error the page reported (the case's teardown asserts them), or a
// wait a mutant hangs, printed at the case's timeout by its line's source (`testing/page/waits.ts`). Without the
// `@` entry's two spaces the probe's `@` entry no longer merges with it: the conflict is the rule's failure.
const PAGE = [`${M}/test/web.stand-ins.test.tsx`];
const MARKS = ["plugins/transcript/test/mention-marks.test.ts"];
// The list's rules its probe shows (`reported-list.test.tsx`), a source's own (`sources.test.tsx`), and Go to's.
const LIST = [`${M}/test/reported-list.test.tsx`];
const SOURCES = [`${M}/test/sources.test.tsx`];
const MENU = ["plugins/commands/test/menu.stand-ins.test.tsx"];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1612: the @ query holds two spaces, so a name of words completes",
		file: `${M}/web.tsx`,
		find: 'trigger: { character: "@", spaces: 2 },',
		replace: 'trigger: { character: "@" },',
		tests: PAGE,
		fails: 'triggers on "@" as p4-test-mention-probe.plans does',
	},
	{
		rule: "ERNDL-1612: words matching nothing after an @ show no list",
		file: "plugins/transcript/suggestions.tsx",
		find: 'const quiet = match.query.includes(" ");',
		replace: "const quiet = false;",
		tests: PAGE,
		fails: "no list for words that match nothing",
	},
	{
		rule: "a space typed after a mention's text makes its chip",
		file: "plugins/transcript/suggestions.tsx",
		find: "if (spaced === undefined) return;",
		replace: "return;",
		tests: PAGE,
		fails: `shows('[data-message] [data-mention-type="pi.mentions.party"]')`,
	},
	{
		rule: "a changed query cancels its running search",
		file: `${M}/mention-search.ts`,
		find: "\t\t\tclearTimeout(timer);\n\t\t\tabort.abort();",
		replace: "\t\t\tclearTimeout(timer);",
		tests: PAGE,
		fails: "the old search cancelled",
	},
	{
		rule: "a thing the agents can't open is unavailable: its ids, no content",
		file: `${M}/things-type.ts`,
		find: 'if (ref === undefined) return { kind: "unavailable" };',
		replace: "",
		tests: THINGS,
		fails: "the missing thing is unavailable",
	},
	{
		rule: "the check opens the thing as the agents: unavailable once they are taken out",
		file: `${M}/things-type.ts`,
		find: "available: async (subject, _at, ctx) => ((await opened(subject, ctx)) === undefined ? UNAVAILABLE : READABLE),",
		replace: "available: async () => READABLE,",
		tests: THINGS,
		fails: "the check: unavailable once taken out",
	},
	{
		rule: "a thing out of the agents' reach is no error: its refusal is not reported",
		file: `${M}/things-type.ts`,
		find: 'if (isChordError(error, "forbidden")) return undefined;',
		replace: "",
		tests: THINGS,
		fails: "a thing out of reach is no error",
	},
	{
		rule: "the session's own agent is told it is the one meant (the session from its workspace)",
		file: `${M}/party.ts`,
		find: "const own = subject.session === sessionOf(at.objects.here.info.value.workspace);",
		replace: "const own = subject.session === at.conversation;",
		tests: WORKER,
		fails: "You: this session's agent.",
	},
	{
		rule: "the composer asks only about the subjects with no answer, once per subject",
		file: "plugins/transcript/mention-marks.ts",
		find: "if (all || !known.has(key)) questions.set(key, chip);",
		replace: "questions.set(key, chip);",
		tests: MARKS,
		fails: "the new subject alone, once",
	},
	{
		rule: "the composer's recheck asks about every chip",
		file: "plugins/transcript/mention-marks.ts",
		find: "everyChip = true;\n\t\t\task();",
		replace: "ask();",
		tests: MARKS,
		fails: "the focus asks about every chip",
	},
	{
		rule: "a recheck cut short by a newer ask is owed to it",
		file: "plugins/transcript/mention-marks.ts",
		find: "const all = everyChip;",
		replace: "const all = everyChip;\n\t\teveryChip = false;",
		tests: MARKS,
		fails: "the cut-short recheck is owed",
	},
	{
		rule: "the composer drops the answers of subjects that leave the draft (a chip deleted, the draft sent)",
		file: "plugins/transcript/mention-marks.ts",
		find: "\t\t\t// A subject that left the draft (a chip deleted, the draft sent) is asked about again when it comes back.\n\t\t\tkeep();\n",
		replace: "",
		tests: MARKS,
		fails: "a deleted chip's subject asked again",
	},
	{
		rule: "an ask under way is dropped when the chips change (a chip removed and put back is asked about again)",
		file: "plugins/transcript/mention-marks.ts",
		find: "\t\t\t// meanwhile is asked about again): the ask under way is dropped at once, not at the next ask.\n\t\t\tasking?.cancel();",
		replace: "\t\t\t// meanwhile is asked about again): the ask under way is dropped at once, not at the next ask.",
		tests: MARKS,
		fails: "an answer about the chips before the change answers none now",
	},
	{
		rule: "Things here leaves out a thing hidden here (a Hide holder's row of it)",
		file: `${M}/things-web.ts`,
		find: 'if (!row.letIn || row.hidden || row.name === "") continue;',
		replace: 'if (!row.letIn || row.name === "") continue;',
		tests: [`${M}/test/things-web.test.ts`],
		fails: "a thing hidden here is not offered",
	},
	{
		rule: "a mentioned document says what it left past its budget",
		file: "plugins/markdown-documents/worker.ts",
		find: 'if (kept.length === lines.length) return { kind: "expanded", content } as const;',
		replace: 'return { kind: "expanded", content } as const;',
		tests: ["plugins/markdown-documents/test/worker.test.ts"],
		fails: "The input did not match the regular expression /^\\d+ more lines;",
	},
	{
		rule: "an input expands 20 mentions, the rest are over",
		file: `${M}/expansion.ts`,
		find: "const read = Math.min(mentions.length, INPUT_BUDGET.mentions);",
		replace: "const read = mentions.length;",
		tests: WORKER,
		fails: "the 21st not read",
	},
	{
		rule: "each mention read gets its share of the input's bytes",
		file: `${M}/expansion.ts`,
		find: "bytes: Math.min(MENTION_BUDGET.bytes, Math.floor(INPUT_BUDGET.bytes / read)),",
		replace: "bytes: MENTION_BUDGET.bytes,",
		tests: WORKER,
		fails: "within its share",
	},
	{
		rule: "a mention's own block text counts in the input's bytes",
		file: `${M}/expansion.ts`,
		find: "Math.max(head(result.cut), head(TEXT_CUT))",
		replace: "0",
		tests: WORKER,
		fails: "inside the input's budget",
	},
	{
		rule: "a type's error gives the model a fixed reason, never its words",
		file: `${M}/expansion.ts`,
		find: 'return { kind: "failed", reason: BROKEN };',
		replace: 'return { kind: "failed", reason: String(error) };',
		tests: WORKER,
		fails: "an error: a fixed reason",
	},
	{
		rule: "a type's forbidden is unavailable, not a failure",
		file: `${M}/expansion.ts`,
		find: 'if (isChordError(error, "forbidden")) return { kind: "unavailable" };',
		replace: "",
		tests: WORKER,
		fails: "a forbidden: unavailable",
	},
	{
		rule: "a subject of a type the worker doesn't have is not stored",
		file: `${M}/expansion.ts`,
		find: "const sent = entry === undefined ? { ...mention, subject: null } : mention;",
		replace: "const sent = mention;",
		tests: WORKER,
		fails: "a subject nothing checked is not stored",
	},
	{
		rule: "no lines left keeps nothing of a text",
		file: `${M}/expansion.ts`,
		find: 'if (lines <= 0) return { text: "", bytes: 0, lines: 0 };',
		replace: "",
		tests: WORKER,
		fails: "no lines: nothing",
	},
	{
		rule: "the composer's check is a person's",
		file: `${M}/mentions-object.ts`,
		find: 'if (ctx.principal?.kind !== "person")',
		replace: "if (false)",
		tests: WORKER,
		fails: "a worker refused",
	},
	{
		rule: "the feed empties an input's expansion blocks in place",
		file: "plugins/sessions/image-references.ts",
		find: "const emptied = expansions(entry);",
		replace: "const emptied = 0;",
		tests: ["plugins/sessions/test/image-references.test.ts"],
		fails: "the expansion's blocks, image included, emptied",
	},
	{
		rule: "a late report for an older query, or from a retired source, is dropped",
		file: `${M}/reported-list.ts`,
		find: "\t\t\tif (report.query !== query || !lives) return before;\n",
		replace: "",
		tests: PAGE,
		fails: `shows('[data-suggestion="X now"]')`,
	},
	{
		rule: "a report of nothing found yet answers nothing: what its source found before stays, stale",
		file: `${M}/reported-list.ts`,
		find: "const answer = report.done || report.items.length > 0 ? report : before.reports.get(by)?.answer;",
		replace: "const answer = report;",
		tests: PAGE,
		fails: "the search's earlier item stays, disabled",
	},
	{
		rule: "a stale item beside what is found for the query is a disabled row",
		file: "plugins/transcript/suggestions.tsx",
		find: "disabled={disabled.has(item)}",
		replace: "disabled={false}",
		tests: PAGE,
		fails: "the search's earlier item stays, disabled",
	},
	{
		rule: "until an item is found for the query the last list stays, never Searching… between two keys",
		file: `${M}/reported-list.ts`,
		find: "if (!left && found.length === 0 && searching && last !== undefined && last.groups.length > 0)",
		replace: "if (false)",
		tests: PAGE,
		fails: "the last list stays, stale whole",
	},
	{
		rule: "a group that left the list and comes back joins below the ones shown",
		file: `${M}/reported-list.ts`,
		find: "\t\t...first.map((group) => group.key).filter((key) => found.includes(key)),\n",
		replace: "",
		tests: PAGE,
		fails: "X back, below Y",
	},
	{
		rule: "what was found for the query comes before its group's stale items",
		file: `${M}/reported-list.ts`,
		find: "items: [...found, ...rest], found: found.length });",
		replace: "items: [...rest, ...found], found: found.length });",
		tests: LIST,
		fails: "what was found first, the stale in the room left",
	},
	{
		rule: "another component under a source's key starts with nothing: what the gone one reported leaves at once",
		file: `${M}/reported-list.ts`,
		find: "return stood?.component === source.component ? stood : source;",
		replace: "return stood ?? source;",
		tests: LIST,
		fails: "the gone source's row left with it, before the new one reported",
	},
	{
		rule: "a source rendered again after it left starts with nothing",
		file: `${M}/reported-list.ts`,
		find: '\tuseLayoutEffect(() => dispatch({ kind: "sources", sources }), [sources]);\n',
		replace: "",
		tests: LIST,
		fails: "what the source that left found stays away",
	},
	{
		rule: "the sources rendered are told in the queue's order: a replayed report misses no source that left",
		file: `${M}/reported-list.ts`,
		find: 'useLayoutEffect(() => dispatch({ kind: "sources", sources }), [sources]);',
		replace: 'if (facts.sources !== sources) dispatch({ kind: "sources", sources });',
		tests: LIST,
		fails: "what the source that left found stays away after the replay",
	},
	{
		rule: "a source's report in the commit that first renders it is taken",
		file: `${M}/reported-list.ts`,
		find: "const lives = before.standing.get(by.key) === by || sources.includes(by);",
		replace: "const lives = before.standing.get(by.key) === by;",
		tests: LIST,
		fails: "its report in the commit that first held it is taken",
	},
	{
		rule: "the groups that stay keep the order shown when a source is gone",
		file: `${M}/reported-list.ts`,
		find: "const first = last?.asked.query === asked.query ? last.groups.filter((group) => group.found > 0) : [];",
		replace:
			"const first = !left && last?.asked.query === asked.query ? last.groups.filter((group) => group.found > 0) : [];",
		tests: LIST,
		fails: "the order shown stays: what Enter picks is Y's still",
	},
	{
		rule: "only the current query's failures show, whatever stays of the last list",
		file: `${M}/reported-list.ts`,
		find: "return { asked: last.asked, groups: last.groups.map((group) => ({ ...group, found: 0 })), errors };",
		replace:
			"return { asked: last.asked, groups: last.groups.map((group) => ({ ...group, found: 0 })), errors: last.errors };",
		tests: LIST,
		fails: "the earlier query's failure is gone",
	},
	{
		rule: "a search that starts over says nothing found yet before the page's effects",
		file: `${M}/mention-search.ts`,
		find: 'import { useLayoutEffect } from "react";',
		replace: 'import { useEffect as useLayoutEffect } from "react";',
		tests: SOURCES,
		fails: "reported before the page's effects",
	},
	{
		rule: "Go to opens no row found for an earlier query or stale",
		file: "plugins/commands/menu.tsx",
		find: "stale={!answers || at >= group.found}",
		replace: "stale={false}",
		tests: MENU,
		fails: "the earlier query's row stays, disabled",
	},
	{
		rule: "a composer whose check comes or changes checks its chips again",
		file: "plugins/transcript/composer.tsx",
		find: "useEffect(() => marks.recheck(), [check, marks]);",
		replace: "",
		tests: PAGE,
		fails: 'shows("[data-message] [data-mention-unavailable]")',
	},
	{
		rule: "a draft's subject is checked before its type's describe",
		file: "plugins/transcript/composer.tsx",
		find: "if (entry === undefined || checkValue(entry.type.subject, chip.subject) !== undefined) return chip.label;",
		replace: "if (entry === undefined) return chip.label;",
		tests: PAGE,
		fails: "reading 'kind'",
	},
	{
		rule: "a source whose list loads reports nothing yet: the groups keep their fixed order",
		file: `${M}/things-web.ts`,
		find: 'if (list.kind !== "loading") report({ query, items: [], done: true });',
		replace: "report({ query, items: [], done: true });",
		tests: PAGE,
		fails: "in the fixed order",
	},
	{
		rule: "the things list is split by kind once per list value",
		file: `${M}/things-web.ts`,
		find: "byKind.set(rows, split);",
		replace: "",
		tests: [`${M}/test/things-web.test.ts`],
		fails: "the same split for the same list",
	},
	{
		rule: "a query of punctuation alone matches no label's words",
		file: `${M}/rank.ts`,
		find: "if (query.words.length > 0) {",
		replace: "{",
		tests: [`${M}/test/rank.test.ts`],
		fails: "no words: no word match",
	},
	{
		rule: "every word of a query matches",
		file: `${M}/rank.ts`,
		find: 'if (each.every((how) => how !== "none")) return 55;',
		replace: 'if (each.some((how) => how !== "none")) return 55;',
		tests: [`${M}/test/rank.test.ts`],
		fails: "a word matching nowhere: no match",
	},
	{
		rule: "a query and a label fold as names are",
		file: `${M}/rank.ts`,
		find: 'return text.normalize("NFKD").replace(/\\p{M}/gu, "").toLowerCase();',
		replace: "return text.toLowerCase();",
		tests: [`${M}/test/rank.test.ts`],
		fails: "case and accents folded",
	},
	{
		rule: "characters in order score where they land best",
		file: `${M}/rank.ts`,
		find: "for (let i = 0; i < n; i++) best = Math.max(best, before[i]!);",
		replace: "for (let i = 0; i < n && best === Number.NEGATIVE_INFINITY; i++) best = before[i]!;",
		tests: [`${M}/test/rank.test.ts`],
		fails: "as without the scatter",
	},
	{
		rule: "a context label narrows by a word, never matching the whole query as the item",
		file: `${M}/rank.ts`,
		find: 'if (query.path && !labels.some((label) => label.text.includes("/"))) return 0;',
		replace: 'if (query.path && ![...labels, ...context].some((label) => label.text.includes("/"))) return 0;',
		tests: [`${M}/test/rank.test.ts`],
		fails: "a context is no path",
	},
	{
		rule: "ERNDL-1793: a new query's search never waits on the old one (overlap, never busy)",
		file: `${M}/mention-search.ts`,
		find: "const { overlap } = useAction();",
		replace: "const { run: overlap } = useAction();",
		tests: PAGE,
		fails: "probeSearches?.pla",
	},
];

await mutate(MUTATIONS);
