// An answer's mentions drawn as chips (`answer-mentions.ts` reads them); what names nothing known stays as written.
// A path's chip draws from its form alone and asks its machine only when pressed (`PathChip`). Outside a transcript (a
// row drawn alone) an answer's words stay as written.

import { InlineCode } from "@earendil-works/elanor-react";
import { isFullPath } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { createContext, type ReactNode, use, useMemo } from "react";
import { codeMention, foldersNear, type Known, type KnownLabels, type Run } from "./answer-mentions.ts";
import type { PathChipProps } from "./contract.web.ts";
import type { KnownMentions } from "./known-mentions.ts";
import { MentionChipView } from "./mention-chip.tsx";
import { checked, usePathShown } from "./path-mentions.ts";

/** The mentions a transcript's answers know by label; none outside a transcript. */
export const KnownMentionsContext = createContext<KnownMentions | undefined>(undefined);

/** What an answer's mentions are read against and shown at: where the conversation shows, and the labels known. */
export type AnswerMentions = { readonly where: MentionWhere; readonly labels: KnownLabels };

/** Draws a run as text or as the chip for its mention. */
export function runView(run: Run, mentions: AnswerMentions): ReactNode {
	switch (run.kind) {
		case "words":
			return run.text;
		case "mention":
			return <KnownChip known={run.known} where={mentions.where} />;
	}
}

/**
 * Code span `code` of answer `text` (none while it is written): a known mention's chip, a path through its type (a
 * relative one with the folders the answer names near it), else the code as written.
 */
export function codeOf(code: string, mentions: AnswerMentions, text: string | undefined): ReactNode {
	const written = <InlineCode>{code}</InlineCode>;
	const found = codeMention(code, mentions.labels);
	if (found === undefined) return written;
	if (found.kind === "mention") return <KnownChip known={found.known} where={mentions.where} />;
	return (
		<PathChip
			code={code}
			inAnswer
			label={found.label}
			path={found.path}
			text={text}
			where={mentions.where}
			written={written}
		/>
	);
}

/** A known mention's chip in the transcript. */
function KnownChip({ known, where }: { readonly known: Known; readonly where: MentionWhere }) {
	return (
		<MentionChipView
			inAnswer
			label={known.label}
			place="transcript"
			subject={known.subject}
			type={known.type}
			where={where}
		/>
	);
}

/**
 * Path `path`, its chip labelled `label` as its reader labels what it names (`PathFound.label`), drawn from its form
 * alone, asking nothing (`path-mentions.ts`): a press asks what it names now and opens that, or says at the chip what to
 * choose from or that nothing was found. `written` where no reader places it and outside a transcript.
 */
export function PathChip(props: {
	readonly path: string;
	readonly label: string;
	readonly written: ReactNode;
	readonly where: MentionWhere;
	/** The answer writing it (none: a path no answer wrote, or one still written) and its code span there. */
	readonly text?: string;
	readonly code?: string;
	/** In an answer's text, which holds many (`MentionChipViewProps.inAnswer`); none: in a card. */
	readonly inAnswer?: true;
}) {
	const { path, label, written, where, text, code = path, inAnswer } = props;
	const relative = !isFullPath(path) && !path.startsWith("~");
	const folders = useMemo(
		() => (text === undefined || !relative ? undefined : foldersNear(text, code)),
		[text, code, relative],
	);
	const chip = usePathShown(path, folders);
	if (chip === undefined) return written;
	const { found } = chip.shown;
	return (
		<MentionChipView
			check={chip.shown.kind === "placed" ? checked(chip.check, label) : undefined}
			inAnswer={inAnswer}
			label={found.label(label)}
			place="transcript"
			subject={found.subject}
			type={found.type}
			where={where}
		/>
	);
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
