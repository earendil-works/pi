// Transcript Markdown resolves mentions and paths inside Elanor’s blocks, and draws GitHub's HTML (pictures as links).

import type { MarkdownBlock as Block, UrlTransform } from "@earendil-works/elanor-markdown/core";
import {
	imageLinks,
	Markdown,
	MarkdownBlock,
	type MarkdownComponents,
	type MarkdownContentProps,
	type MarkdownFileReferenceProps,
	type MarkdownHeadingProps,
	type MarkdownInlineCodeProps,
	type MarkdownLinkProps,
	type MarkdownMentionProps,
	MarkdownRoot,
	markdownComponents,
	useMarkdownBlockOpen,
	useMarkdownBlocks,
} from "@earendil-works/elanor-markdown/react";
import { Heading, InlineCode, Prose } from "@earendil-works/elanor-react";
import { useLinkHref } from "@earendil-works/pi-roam/v1/web";
import {
	type ComponentProps,
	type ComponentType,
	cloneElement,
	createContext,
	Fragment,
	type FunctionComponent,
	isValidElement,
	memo,
	type ReactElement,
	type ReactNode,
	use,
	useCallback,
	useRef,
	useSyncExternalStore,
} from "react";
import { type AnswerMentions, codeOf, KnownMentionsContext, runView } from "./answer-chips.tsx";
import { AnswerCodeBlock } from "./answer-code.tsx";
import styles from "./answer-markdown.module.css";
import { NO_LABELS, runsOf } from "./answer-mentions.ts";
import { isLong, isTallCode, partsOf, type Spaced } from "./answer-parts.ts";
import { type AnswerReveal, useReveal } from "./answer-reveal.ts";
import { useFarAway } from "./list/layered-rows.ts";
import { ANSWER_TAGS } from "./rows.ts";

/** Draws text an agent wrote, GitHub's HTML among it. */
export function AnswerMarkdown({ text }: { readonly text: string }) {
	const urlTransform = useAddresses();
	return (
		<div className={styles.markdown} data-transcript-markdown="">
			<AnswerText value={text}>
				<Markdown
					allowedTags={ANSWER_TAGS}
					breaks
					components={COMPONENTS}
					text={text}
					urlTransform={urlTransform}
				/>
			</AnswerText>
		</div>
	);
}

/** A new transform draws every block again: only when the host's link base changes. */
function useAddresses(): UrlTransform {
	const href = useLinkHref();
	return useCallback<UrlTransform>((url, kind, address) => addressOf(url, kind, address, href), [href]);
}

/** What `AnswerParts` takes. */
type AnswerPartsProps = {
	readonly text: string;
	/** More of the text is on its way: the block it grows in shows its mentions as written. */
	readonly writing: boolean;
	/** Writes the text in; none: it shows as it is. */
	readonly reveal: AnswerReveal | undefined;
	/** From how many lines on a part is full (`partsOf`'s own measure). */
	readonly full?: number;
};

/**
 * Draws an answer as `AnswerMarkdown` does, a long one in parts (`answer-parts.ts`). One tree while it is written and
 * once it is done, so finishing keeps what the reader did (a scrolled code block, an open `<details>`).
 */
export function AnswerParts(props: AnswerPartsProps) {
	const urlTransform = useAddresses();
	return (
		// While written, no text: every code span would draw again per delta for folders a press can wait for.
		<AnswerText value={props.writing ? undefined : props.text}>
			<MarkdownRoot allowedTags={ANSWER_TAGS} breaks components={ANSWER_COMPONENTS} urlTransform={urlTransform}>
				<Parts {...props} />
			</MarkdownRoot>
		</AnswerText>
	);
}

/** An answer's one element, whatever its parts: Elanor's, without its prose, which each part is. */
function AnswerRoot({ children, onCopy }: ComponentProps<MarkdownComponents["root"]>) {
	return (
		<div className={styles.markdown} data-transcript-markdown="" onCopy={onCopy}>
			{children}
		</div>
	);
}

function Parts({ text, writing, reveal, full }: AnswerPartsProps) {
	const { settled, open, growing } = useMarkdownBlocks(text, { writing });
	const parts = partsOf([...settled, ...open], growing, full);
	// The list leaves a long answer's row as it is, also where all of it is one part (`isLong`).
	const long = parts.length > 1 || (!writing && isLong(text));
	return parts.map(({ blocks, after }, at) => (
		<Part
			after={after}
			blocks={blocks}
			// What a further text may still change stays drawn.
			far={long && (!writing || at < parts.length - 1)}
			growing={at === parts.length - 1 ? growing : undefined}
			key={blocks[0]!.start}
			reveal={reveal}
			long={long}
		/>
	));
}

type PartProps = {
	readonly blocks: readonly Block[];
	readonly after: Spaced | undefined;
	readonly growing: Block | undefined;
	readonly reveal: AnswerReveal | undefined;
	/** Of a long answer: a picture of its own in Safari. */
	readonly long: boolean;
	/** The list may let go of it far from the reader. */
	readonly far: boolean;
};

/** A part of an answer: Elanor's prose around its blocks. */
const Part = memo(
	function Part({ blocks, after, growing, reveal, long, far }: PartProps) {
		const root = useRef<HTMLDivElement>(null);
		useReveal(reveal, blocks[0]!.start, root);
		// A tall code's pieces are pictures of their own. Were the part one too, prose beside the code would have all of the
		// code's room in that picture.
		const layered = blocks.some(isTallCode) ? "blocks" : long ? "whole" : undefined;
		const away = useFarAway(root, blocks, { layered, far });
		const className = [ELANOR_MARKDOWN, after === undefined ? "" : styles.further, away.className];
		return (
			<Prose
				className={className.filter((name) => name !== "").join(" ")}
				data-spare={away.text === undefined ? undefined : ""}
				ref={root}
			>
				{away.text ?? (
					<>
						{after === undefined ? null : <Above block={after} />}
						{blocks.map((block) => (
							<MarkdownBlock block={block} key={block.start} open={block === growing} />
						))}
					</>
				)}
			</Prose>
		);
	},
	(before, now) =>
		before.after === now.after &&
		before.growing === now.growing &&
		before.reveal === now.reveal &&
		before.long === now.long &&
		before.far === now.far &&
		before.blocks.length === now.blocks.length &&
		before.blocks.every((block, at) => block === now.blocks[at]),
);

/**
 * What stands above a part's first block for the rules that space blocks (Elanor's, a plugin's): the block before it, in
 * the part above, by its element, never drawn.
 */
function Above({ block }: { readonly block: Spaced }) {
	const Element = block === "separator" ? "div" : block;
	return <Element hidden role={block === "separator" ? "separator" : undefined} />;
}

// The answer's text once written, for the folders it names near a relative path (`foldersNear`).
const AnswerText = createContext<string | undefined>(undefined);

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

function addressOf(_url: string, _kind: "link" | "image", address: string | null, href: LinkHref): string | null {
	// Only a web or mail address links; a `file:` link stays its words (an answer's paths are its code spans').
	return address === null ? null : linked(address, href);
}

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

/** Tells the block a heading stands in which ones it holds, for the room around that block (`src/web/prose-rules.ts`). */
function markHolder(heading: HTMLElement | null): (() => void) | undefined {
	const holder = heading?.parentElement;
	if (heading === null || holder == null) return undefined;
	const mark = (but?: HTMLElement) => {
		const held = [...holder.children].filter((child) => child !== but && /^h[1-6]$/.test(child.localName));
		if (held.length === 0) delete holder.dataset.heads;
		else holder.dataset.heads = [...new Set(held.map((child) => child.localName))].join(" ");
	};
	mark();
	// What looks like a heading while it is written (`- ` under a line) can become something else.
	return () => mark(heading);
}

function AnswerHeading({ depth, children }: MarkdownHeadingProps) {
	const drawnChildren = useChips(children);
	return (
		<Heading level={LEVEL[depth]} ref={markHolder} size={SIZE[depth]} dir="auto">
			{drawnChildren}
		</Heading>
	);
}

/** A web or mail address as Elanor's link; a local one (a path, a `#fragment`) as its words: no link to a file. */
function AnswerLink(props: MarkdownLinkProps) {
	const words = <InLinkWords value={true}>{props.children}</InLinkWords>;
	return props.target.kind === "web" ? <ElanorLink {...props}>{words}</ElanorLink> : words;
}

const ElanorLink = markdownComponents.link;

function AnswerCode({ code }: MarkdownInlineCodeProps) {
	const mentions = use(KnownMentionsContext);
	const reads = useAsWritten() ? undefined : mentions;
	const labels = useSyncExternalStore(reads?.subscribe ?? NOT_FOLLOWED, () => reads?.labels() ?? NO_LABELS);
	const text = use(AnswerText);
	return reads === undefined ? <InlineCode>{code}</InlineCode> : codeOf(code, { where: reads.where, labels }, text);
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
	// answer-markdown.component.test.tsx pins matching a label across this boundary.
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

const ANSWER_COMPONENTS: Partial<MarkdownComponents> = { ...COMPONENTS, root: AnswerRoot };

/** The class Elanor's Markdown gives its prose (its lists' gutters, its headings' typeface), read off its own root. */
const ELANOR_MARKDOWN = (
	(markdownComponents.root as FunctionComponent<{ readonly children: null }>)({ children: null }) as ReactElement<{
		readonly className: string;
	}>
).props.className;
