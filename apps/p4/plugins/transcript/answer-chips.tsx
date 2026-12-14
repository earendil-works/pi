// An answer's mentions drawn (`answer-mentions.ts` reads them): a mention known by label as its chip, a path as the
// chip of what the conversation's path reader found it names (`path-mentions.ts`; the words as written until then),
// the rest as written. A transcript gives its answers its conversation's `KnownMentions` (`KnownMentionsContext`) and
// `PathMentions`; outside one (a row drawn alone) an answer's words stay as written. The chips show in the
// transcript's place: a click opens what they name. The contract's `PathChip` draws a path the same way for what
// other plugins draw in a transcript (the write tool's result).

import { InlineCode } from "@earendil-works/elanor-react";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { createContext, type ReactNode, use, useCallback, useSyncExternalStore } from "react";
import { codeMention, type Known, type KnownLabels, type Run } from "./answer-mentions.ts";
import type { PathChipProps } from "./contract.web.ts";
import type { KnownMentions } from "./known-mentions.ts";
import { MentionChipView } from "./mention-chip.tsx";
import { PathMentionsContext } from "./path-mentions.ts";

/** The mentions a transcript's answers know by label; none outside a transcript. */
export const KnownMentionsContext = createContext<KnownMentions | undefined>(undefined);

/** What an answer's mentions are read against and shown at: where the conversation shows, and the labels known. */
export type AnswerMentions = { readonly where: MentionWhere; readonly labels: KnownLabels };

/** Draws a run as text or as the chip for its mention or path. */
export function runView(run: Run, mentions: AnswerMentions): ReactNode {
	switch (run.kind) {
		case "words":
			return run.text;
		case "mention":
			return <KnownChip known={run.known} where={mentions.where} />;
		case "path":
			return <PathChip path={run.path} label={run.label} written={run.text} where={mentions.where} />;
	}
}

/** Code span `code`: a known mention's chip, a path through its type, else the code as written. */
export function codeOf(code: string, mentions: AnswerMentions): ReactNode {
	const written = <InlineCode>{code}</InlineCode>;
	const found = codeMention(code, mentions.labels);
	if (found === undefined) return written;
	if (found.kind === "mention") return <KnownChip known={found.known} where={mentions.where} />;
	return <PathChip path={found.path} label={found.label} written={written} where={mentions.where} />;
}

/** A known mention's chip in the transcript. */
function KnownChip({ known, where }: { readonly known: Known; readonly where: MentionWhere }) {
	return (
		<MentionChipView label={known.label} place="transcript" subject={known.subject} type={known.type} where={where} />
	);
}

/**
 * Path `path`, its chip labelled `label`: the chip of what the conversation's path reader found it names
 * (`PathMentions`), else `written`, also while it is read and outside a transcript.
 */
export function PathChip(props: {
	readonly path: string;
	readonly label: string;
	readonly written: ReactNode;
	readonly where: MentionWhere;
}) {
	const paths = use(PathMentionsContext);
	const { path, label, written, where } = props;
	const follow = useCallback(
		(changed: () => void) => (paths === undefined ? NOT_FOLLOWED : paths.follow(path, changed)),
		[paths, path],
	);
	const found = useSyncExternalStore(follow, () => paths?.found(path));
	if (found === undefined) return written;
	return <MentionChipView label={label} place="transcript" subject={found.subject} type={found.type} where={where} />;
}

/**
 * `PathChip`'s implementation: path `path` labelled `label` (the path by default) as an answer's path in this
 * transcript; outside one, its words.
 */
export function PathChipPart({ path, label = path }: PathChipProps) {
	const mentions = use(KnownMentionsContext);
	const written = <span data-path-written="">{label}</span>;
	if (mentions === undefined) return written;
	return <PathChip label={label} path={path} where={mentions.where} written={written} />;
}

/** The end of no following. */
const NOT_FOLLOWED = () => {};
