// An answer's Markdown (Max's Answer spec), drawn by Elanor's (`@earendil-works/elanor-markdown/react`): Elanor maps
// each construct to its component, repairs the end of a text still being written so no Markdown marker shows, and draws
// a block again only when it changes (a growing text's settled blocks keep their objects: the transcript's streaming
// rule). What the answer changes (`COMPONENTS`, one constant, so no block draws again for it): headings a level down
// (`#` a second-level heading at size 4); a single line break breaks the line (chat); pictures as links named by their
// description (nothing loads from where a text says); a link to a page of this Pi's own under the host's link base
// (`addressOf`); a code block in the block still being written plain, colored once it settles (`AnswerCodeBlock`); and
// the answer's mentions (target §18, `answer-mentions.ts`), drawn as chips by `answer-chips.tsx`: the text of each part
// that holds text read as one run (`useChips`: `@` and a known label, full, `~/` and `file://` paths), a code span by
// `codeOf`, a link's target as a path. The block still being written and a link's own words show them as written
// (`AsWritten`). The text is in the UI font (`answer-markdown.module.css`).

import type { UrlTransform } from "@earendil-works/elanor-markdown/core";
import {
	CodeBlock,
	imageLinks,
	MarkdownBlock,
	type MarkdownCodeBlockProps,
	type MarkdownComponents,
	type MarkdownContentProps,
	type MarkdownFileReferenceProps,
	type MarkdownHeadingProps,
	type MarkdownInlineCodeProps,
	type MarkdownLinkProps,
	type MarkdownMentionProps,
	MarkdownRoot,
	markdownComponents,
	useMarkdownBlocks,
} from "@earendil-works/elanor-markdown/react";
import { Heading, InlineCode } from "@earendil-works/elanor-react";
import { useLinkHref } from "@earendil-works/p4/v1/web";
import {
	type ComponentType,
	cloneElement,
	createContext,
	Fragment,
	isValidElement,
	type ReactElement,
	type ReactNode,
	use,
	useCallback,
	useSyncExternalStore,
} from "react";
import { type AnswerMentions, codeOf, KnownMentionsContext, PathChip, runView } from "./answer-chips.tsx";
import styles from "./answer-markdown.module.css";
import { labelOf, NO_LABELS, pathOf, runsOf } from "./answer-mentions.ts";

/** Draws Markdown `text`, `writing` while more of it is on its way, its mentions read against the transcript's. */
export function AnswerMarkdown({ text, writing = false }: { readonly text: string; readonly writing?: boolean }) {
	const href = useLinkHref();
	// A new transform draws every block again: only when the host's link base changes.
	const urlTransform = useCallback<UrlTransform>((url, kind, address) => addressOf(url, kind, address, href), [href]);
	const { settled, open } = useMarkdownBlocks(text);
	const growing = writing ? open.at(-1) : undefined;
	return (
		<div className={styles.markdown} data-transcript-markdown="">
			<MarkdownRoot breaks components={COMPONENTS} urlTransform={urlTransform}>
				{[...settled, ...open].map((block) => (
					<AsWritten key={block.start} value={block === growing}>
						<MarkdownBlock block={block} open={block === growing} />
					</AsWritten>
				))}
			</MarkdownRoot>
		</div>
	);
}

/**
 * Whether the mentions inside show as written: in the block still being written (a path half written asks nothing; its
 * mentions show as chips once a block follows it) and in a link's words (the link names one thing, its target).
 */
const AsWritten = createContext(false);

/** `useLinkHref()`'s function: the `href` of a route of the page's own. */
type LinkHref = (path: string) => string;

/**
 * Where a link or a picture of an answer goes (Elanor's `UrlTransform`, which makes only web and mail addresses links):
 * a web or mail address `address` through `linked`; a link to a `file://` path to `FILE_LINK` and the path, which
 * `AnswerLink` draws as the path's chip or its words; anything else as Elanor has it (a local link's target its own,
 * the rest text).
 */
function addressOf(url: string, kind: "link" | "image", address: string | null, href: LinkHref): string | null {
	if (address !== null) {
		const to = linked(address, href);
		// Never a web address taken for a file's path.
		return to.startsWith(FILE_LINK) ? null : to;
	}
	const path = kind === "link" && url.startsWith("file://") ? pathOf(url) : undefined;
	return path === undefined ? null : `${FILE_LINK}${encodeURIComponent(path)}`;
}

/**
 * A `file://` link's path as Elanor carries it: Elanor makes a `file:` link text but lets through a path of the page's
 * own site, and `AnswerLink` takes this one first, so no link to it is ever drawn. Goes once Elanor hands a `file://`
 * link over as a local link (an Elanor follow-up).
 */
const FILE_LINK = "/_p4/answer-file/";

/**
 * Where a link to `address` goes: one to a page of this Pi's own (the page's origin) takes its path and query through
 * `href`, the fragment dropped, so it opens the host's page of it; while there is no link base, `href` answers the
 * path itself, and the link keeps `address` as written, as does one to another origin. Only the origin is checked
 * here: the host checks the route key on its side.
 */
function linked(address: string, href: LinkHref): string {
	const url = URL.parse(address);
	if (url?.origin !== location.origin) return address;
	const path = url.pathname + url.search;
	const under = href(path);
	return under === path ? address : under;
}

/** Each depth's heading level, below the page's title (the Answer spec). */
const LEVEL = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 6 } as const;

/** Each depth's heading size (the Answer spec): `#` at 4, `##` at 5, deeper at 6. */
const SIZE = { 1: 4, 2: 5, 3: 6, 4: 6, 5: 6, 6: 6 } as const;

/** A heading below the page's title, its mentions drawn. */
function AnswerHeading({ depth, children }: MarkdownHeadingProps) {
	const drawnChildren = useChips(children);
	return (
		<Heading level={LEVEL[depth]} size={SIZE[depth]} dir="auto">
			{drawnChildren}
		</Heading>
	);
}

/**
 * A link: to a path (a local target, or `FILE_LINK`'s) the chip of what it names once its type read it (`PathChip`),
 * its words as written meanwhile, in the block still being written and outside a transcript; to a web or mail address
 * Elanor's link. Its words show their mentions as written.
 */
function AnswerLink(props: MarkdownLinkProps) {
	const mentions = use(KnownMentionsContext);
	const asWritten = use(AsWritten);
	const { target, children } = props;
	const words = <AsWritten value={true}>{children}</AsWritten>;
	if (target.kind === "web" && !target.href.startsWith(FILE_LINK)) return <ElanorLink {...props}>{words}</ElanorLink>;
	const path = target.kind === "local" ? pathOf(target.raw) : decodeURIComponent(target.href.slice(FILE_LINK.length));
	if (mentions === undefined || asWritten || path === undefined) return words;
	return <PathChip label={labelOf(textOf(children), path)} path={path} where={mentions.where} written={words} />;
}

/** Elanor's link, for web and mail addresses. */
const ElanorLink = markdownComponents.link;

/** A code span: a known mention's or a path's chip (`codeOf`), else as written. */
function AnswerCode({ code }: MarkdownInlineCodeProps) {
	const mentions = use(KnownMentionsContext);
	const reads = use(AsWritten) ? undefined : mentions;
	const labels = useSyncExternalStore(reads?.subscribe ?? NOT_FOLLOWED, () => reads?.labels() ?? NO_LABELS);
	return reads === undefined ? <InlineCode>{code}</InlineCode> : codeOf(code, { where: reads.where, labels });
}

/**
 * A code block, highlighted once it settled: in the block still being written (`AsWritten`) it shows plain, with no
 * language for Elanor's highlighter, and takes its colours once, when a block follows it or the answer is committed.
 */
function AnswerCodeBlock(props: MarkdownCodeBlockProps) {
	// Goes once Elanor colours an open block's completed lines incrementally (an Elanor follow-up).
	return <CodeBlock {...props} language={use(AsWritten) ? null : props.language} />;
}

/** `@name` as written: the part holding it reads it with the words around it (`useChips`). */
function AnswerMention({ name }: MarkdownMentionProps) {
	return `@${name}`;
}

/** `@place:path` as written: the part holding it reads it with the words around it (`useChips`). */
function AnswerFileReference({ place, path }: MarkdownFileReferenceProps) {
	return `@${place}:${path}`;
}

/** The subscription of a part that reads no labels: nothing to follow. */
const NOT_FOLLOWED = () => () => {};

/** Elanor's `Part`, a part that holds text, with the mentions in that text drawn (`useChips`). */
function withChips<Props extends MarkdownContentProps>(Part: ComponentType<Props>): ComponentType<Props> {
	return function WithChips(props: Props) {
		const children = useChips(props.children);
		return <Part {...props}>{children}</Part>;
	};
}

/**
 * `children`, the content of a part that holds text, with the mentions its text names drawn: each run of its text
 * (Elanor's strings, the mentions and file references it read, as written, and its last two words) read as one
 * (`runsOf`), so a label goes on past the name Elanor read (`@Anna Lee`), and a path past an `@` in it; the rest (code,
 * links, the held end's marker) as it is. `children` itself when the text names nothing, in the block still being
 * written, in a link's words and outside a transcript. Follows the known labels only when its text has an `@`, so a
 * change of them draws again only the parts that may name one.
 */
function useChips(children: ReactNode): ReactNode {
	const mentions = use(KnownMentionsContext);
	const asWritten = use(AsWritten);
	const pieces = mentions === undefined || asWritten ? undefined : piecesOf(children, []);
	const byLabel = pieces?.some((piece) => piece.kind !== "node" && piece.text.includes("@")) === true;
	const follows = byLabel ? mentions : undefined;
	const labels = useSyncExternalStore(follows?.subscribe ?? NOT_FOLLOWED, () => follows?.labels() ?? NO_LABELS);
	if (pieces === undefined || mentions === undefined) return children;
	return drawn(pieces, { where: mentions.where, labels }) ?? children;
}

/**
 * A piece of a part's content: text (a mention as written too), Elanor's last two words (`together`), or anything
 * else.
 */
type Piece =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "together"; readonly text: string; readonly element: ReactElement }
	| { readonly kind: "node"; readonly node: ReactNode };

/** `node`'s pieces, its arrays flattened, added to `into`. */
function piecesOf(node: ReactNode, into: Piece[]): Piece[] {
	if (typeof node === "string" || typeof node === "number") into.push({ kind: "text", text: String(node) });
	else if (Array.isArray(node)) for (const child of node) piecesOf(child, into);
	else if (isValidElement(node)) into.push(elementPiece(node));
	else if (node !== null && node !== undefined && typeof node !== "boolean") into.push({ kind: "node", node });
	return into;
}

/** An element of a part's content as a piece. */
function elementPiece(element: ReactElement): Piece {
	const written = writtenOf(element);
	if (written !== undefined) return { kind: "text", text: written };
	// Elanor's last two words of a paragraph or a list item, kept on one line: its span keyed `together`, its words
	// text. Elanor internals p4 leans on (tested: answer-markdown.test.ts); goes once Elanor hands a part's text over
	// as one run (an Elanor follow-up).
	if (element.type === "span" && element.key === "together") {
		const { children } = element.props as { readonly children: string };
		return { kind: "together", text: children, element };
	}
	return { kind: "node", node: element };
}

/** What a mention's or a file reference's element (the answer's own) shows as written; `undefined` for another. */
function writtenOf(element: ReactElement): string | undefined {
	// SAFETY: an element of one of the answer's components has that component's props.
	if (element.type === AnswerMention) return AnswerMention(element.props as MarkdownMentionProps);
	if (element.type === AnswerFileReference) return AnswerFileReference(element.props as MarkdownFileReferenceProps);
	return undefined;
}

/** A link's words as written (a code span's code, a mention's `@` and name), for its chip's label. */
function textOf(node: ReactNode): string {
	if (typeof node === "string" || typeof node === "number") return String(node);
	if (Array.isArray(node)) return node.map(textOf).join("");
	if (!isValidElement(node)) return "";
	// SAFETY: an element of the answer's code span has its props; any other part's content is its children.
	if (node.type === AnswerCode) return (node.props as MarkdownInlineCodeProps).code;
	return writtenOf(node) ?? textOf((node.props as { readonly children?: ReactNode }).children);
}

/**
 * `pieces` with the mentions each run of text names drawn as their chips (`runView`), Elanor's last two words kept on
 * one line still; `undefined` when no run names one.
 */
function drawn(pieces: readonly Piece[], mentions: AnswerMentions): ReactNode[] | undefined {
	const out: ReactNode[] = [];
	let found = false;
	let run: TextPiece[] = [];
	for (const [index, piece] of pieces.entries()) {
		if (piece.kind !== "node") {
			run.push(piece);
			continue;
		}
		found = drawRun(run, mentions, out) || found;
		run = [];
		out.push(<Fragment key={`n${index}`}>{piece.node}</Fragment>);
	}
	found = drawRun(run, mentions, out) || found;
	return found ? out : undefined;
}

/** A piece of text: Elanor's, or its last two words. */
type TextPiece = Exclude<Piece, { readonly kind: "node" }>;

/**
 * Adds run of text `run` to `out`, the mentions it names drawn; its last two words (a `together` piece, the run's
 * last) stay in their span, with a chip that starts in them. Whether it named one.
 */
function drawRun(run: readonly TextPiece[], mentions: AnswerMentions, out: ReactNode[]): boolean {
	const text = run.map((piece) => piece.text).join("");
	const runs = runsOf(text, mentions.labels);
	if (runs.every((part) => part.kind === "words")) {
		for (const piece of run)
			out.push(piece.kind === "text" ? piece.text : cloneElement(piece.element, { key: `t${out.length}` }));
		return false;
	}
	const last = run.at(-1);
	const together = last?.kind === "together" ? last : undefined;
	const at = text.length - (together?.text.length ?? 0);
	const inside: ReactNode[] = [];
	let from = 0;
	for (const part of runs) {
		const to = from + part.text.length;
		if (part.kind === "words" && from < at && to > at) {
			out.push(text.slice(from, at));
			inside.push(text.slice(at, to));
		} else {
			(from < at ? out : inside).push(
				<Fragment key={`c${out.length}.${inside.length}`}>{runView(part, mentions)}</Fragment>,
			);
		}
		from = to;
	}
	if (together !== undefined && inside.length > 0)
		out.push(cloneElement(together.element, { key: `t${out.length}` }, ...inside));
	return true;
}

/** What the answer draws differently from Elanor's defaults; a constant, so no block draws again for it. */
const COMPONENTS: Partial<MarkdownComponents> = {
	...imageLinks,
	heading: AnswerHeading,
	paragraph: withChips(markdownComponents.paragraph),
	listItem: withChips(markdownComponents.listItem),
	tableCell: withChips(markdownComponents.tableCell),
	strong: withChips(markdownComponents.strong),
	emphasis: withChips(markdownComponents.emphasis),
	strikethrough: withChips(markdownComponents.strikethrough),
	subscript: withChips(markdownComponents.subscript),
	superscript: withChips(markdownComponents.superscript),
	underline: withChips(markdownComponents.underline),
	highlight: withChips(markdownComponents.highlight),
	small: withChips(markdownComponents.small),
	link: AnswerLink,
	codeBlock: AnswerCodeBlock,
	inlineCode: AnswerCode,
	mention: AnswerMention,
	fileReference: AnswerFileReference,
};
