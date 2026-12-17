// Transcript Markdown resolves mentions and paths inside Elanor’s blocks, and draws GitHub's HTML (pictures as links).

import type { UrlTransform } from "@earendil-works/elanor-markdown/core";
import {
	CodeBlock,
	imageLinks,
	Markdown,
	type MarkdownCodeBlockProps,
	type MarkdownComponents,
	type MarkdownContentProps,
	type MarkdownFileReferenceProps,
	type MarkdownHeadingProps,
	type MarkdownImageProps,
	type MarkdownInlineCodeProps,
	type MarkdownLinkProps,
	type MarkdownMentionProps,
	markdownComponents,
	useMarkdownBlockOpen,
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
import { ANSWER_TAGS } from "./rows.ts";

/**
 * Draws an answer, GitHub's HTML among it; while streaming, only the block it grows in is treated as growing. One tree
 * while it is written and once it is done, so finishing keeps what the reader did (a scrolled code block, an open
 * `<details>`).
 */
export function AnswerMarkdown({ text, writing = false }: { readonly text: string; readonly writing?: boolean }) {
	const href = useLinkHref();
	// A new transform draws every block again: only when the host's link base changes.
	const urlTransform = useCallback<UrlTransform>((url, kind, address) => addressOf(url, kind, address, href), [href]);
	return (
		<div className={styles.markdown} data-transcript-markdown="">
			<Markdown
				allowedTags={ANSWER_TAGS}
				breaks
				components={COMPONENTS}
				text={text}
				urlTransform={urlTransform}
				writing={writing}
			/>
		</div>
	);
}

// A link's words keep mentions and paths literal: the link is what they name.
const InLinkWords = createContext(false);

/**
 * Whether mentions and paths show as written here: in the block still growing (`@Anna` may become `@Anna Lee`), or in
 * a link's words.
 */
function useAsWritten(): boolean {
	const growing = useMarkdownBlockOpen();
	const inLink = use(InLinkWords);
	return growing || inLink;
}

type LinkHref = (path: string) => string;

function addressOf(url: string, kind: "link" | "image", address: string | null, href: LinkHref): string | null {
	if (address !== null) {
		const to = linked(address, href);
		// Only a file:// link may produce the reserved prefix.
		return to.startsWith(FILE_LINK) ? null : to;
	}
	const path = kind === "link" && url.startsWith("file://") ? pathOf(url) : undefined;
	return path === undefined ? null : `${FILE_LINK}${encodeURIComponent(path)}`;
}

// Elanor accepts same-site paths but not file: links. Carry the encoded file path here until AnswerLink
// consumes it as a chip or literal text; never render the reserved path as an href.
const FILE_LINK = "/_pi-roam/answer-file/";

// A framing host takes the path and query, not the fragment. Without a link base, keep the original address.
function linked(address: string, href: LinkHref): string {
	const url = URL.parse(address);
	if (url?.origin !== location.origin) return address;
	const path = url.pathname + url.search;
	const under = href(path);
	return under === path ? address : under;
}

/** Start below the page title and stop at h6. */
const LEVEL = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 6 } as const;

const SIZE = { 1: 4, 2: 5, 3: 6, 4: 6, 5: 6, 6: 6 } as const;

function AnswerHeading({ depth, children }: MarkdownHeadingProps) {
	const drawnChildren = useChips(children);
	return (
		<Heading level={LEVEL[depth]} size={SIZE[depth]} dir="auto">
			{drawnChildren}
		</Heading>
	);
}

function AnswerLink(props: MarkdownLinkProps) {
	const mentions = use(KnownMentionsContext);
	const asWritten = useAsWritten();
	const { target, children } = props;
	const words = <InLinkWords value={true}>{children}</InLinkWords>;
	if (target.kind === "web" && !target.href.startsWith(FILE_LINK)) return <ElanorLink {...props}>{words}</ElanorLink>;
	const path = target.kind === "local" ? pathOf(target.raw) : decodeURIComponent(target.href.slice(FILE_LINK.length));
	if (mentions === undefined || asWritten || path === undefined) return words;
	return <PathChip label={labelOf(textOf(children), path)} path={path} where={mentions.where} written={words} />;
}

const ElanorLink = markdownComponents.link;

function AnswerCode({ code }: MarkdownInlineCodeProps) {
	const mentions = use(KnownMentionsContext);
	const reads = useAsWritten() ? undefined : mentions;
	const labels = useSyncExternalStore(reads?.subscribe ?? NOT_FOLLOWED, () => reads?.labels() ?? NO_LABELS);
	return reads === undefined ? <InlineCode>{code}</InlineCode> : codeOf(code, { where: reads.where, labels });
}

// Highlight only after the block settles or the answer is committed. Highlighting complete lines in the
// growing block would repeat work on every delta until Elanor can color them incrementally.
function AnswerCodeBlock(props: MarkdownCodeBlockProps) {
	return <CodeBlock {...props} language={useMarkdownBlockOpen() ? null : props.language} />;
}

function AnswerMention({ name }: MarkdownMentionProps) {
	return `@${name}`;
}

function AnswerFileReference({ place, path }: MarkdownFileReferenceProps) {
	return `@${place}:${path}`;
}

const NOT_FOLLOWED = () => () => {};

function withChips<Props extends MarkdownContentProps>(Part: ComponentType<Props>): ComponentType<Props> {
	return function WithChips(props: Props) {
		const children = useChips(props.children);
		return <Part {...props}>{children}</Part>;
	};
}

// A label can cross Elanor’s inline boundaries: in @Anna Lee, the mention node may end at Anna.
// Read adjacent text as one run, but never cross code, links or other nodes. Only @ text follows label changes.
function useChips(children: ReactNode): ReactNode {
	const mentions = use(KnownMentionsContext);
	const asWritten = useAsWritten();
	const pieces = mentions === undefined || asWritten ? undefined : piecesOf(children, []);
	const byLabel = pieces?.some((piece) => piece.kind !== "node" && piece.text.includes("@")) === true;
	const follows = byLabel ? mentions : undefined;
	const labels = useSyncExternalStore(follows?.subscribe ?? NOT_FOLLOWED, () => follows?.labels() ?? NO_LABELS);
	if (pieces === undefined || mentions === undefined) return children;
	return drawn(pieces, { where: mentions.where, labels }) ?? children;
}

type Piece =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "together"; readonly text: string; readonly element: ReactElement }
	| { readonly kind: "node"; readonly node: ReactNode };

function piecesOf(node: ReactNode, into: Piece[]): Piece[] {
	if (typeof node === "string" || typeof node === "number") into.push({ kind: "text", text: String(node) });
	else if (Array.isArray(node)) for (const child of node) piecesOf(child, into);
	else if (isValidElement(node)) into.push(elementPiece(node));
	else if (node !== null && node !== undefined && typeof node !== "boolean") into.push({ kind: "node", node });
	return into;
}

function elementPiece(element: ReactElement): Piece {
	const written = writtenOf(element);
	if (written !== undefined) return { kind: "text", text: written };
	// Elanor keeps the last two words in a span keyed `together` with a string child.
	// answer-markdown.stand-ins.test.tsx pins matching a label across this boundary.
	if (element.type === "span" && element.key === "together") {
		const { children } = element.props as { readonly children: string };
		return { kind: "together", text: children, element };
	}
	return { kind: "node", node: element };
}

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
	// A picture in a link is its description: Elanor hands it to `image` with `inLink`, not as text.
	// SAFETY: an element of the answer's picture has its props.
	if (node.type === imageLinks.image) return (node.props as MarkdownImageProps).alt;
	return writtenOf(node) ?? textOf((node.props as { readonly children?: ReactNode }).children);
}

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

type TextPiece = Exclude<Piece, { readonly kind: "node" }>;

// Split words at the start of Elanor’s last-two-words span. Keep each chip intact on the side where its text starts.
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
