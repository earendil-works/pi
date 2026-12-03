import { type ComponentType, memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { markdownComponents } from "./markdown-components.tsx";
import { type MarkdownOptions, renderMarkdown, splitMarkdown } from "./markdown-tokens.tsx";

export type MarkdownHeadingDepth = 1 | 2 | 3 | 4 | 5 | 6;
export type MarkdownAlign = "start" | "center" | "end";

/**
 * A table's column, as its cells know it: its index, and how long its longest text is (in characters, as read: a
 * link's words, not its address), header included. For column widths that follow what is in them.
 */
export type MarkdownColumn = { readonly index: number; readonly chars: number };

interface Content {
	readonly children?: ReactNode;
}

/**
 * What each Markdown construct renders as. Every entry gets the construct's content as `children` (except
 * `codeBlock` and `thematicBreak`) and the listed props, nothing else.
 */
export interface MarkdownComponents {
	/** Wraps the whole text; it spaces the blocks inside. */
	readonly root: ComponentType<Content>;
	readonly paragraph: ComponentType<Content>;
	/** `depth` is the number of `#`. The component chooses the heading level and size for its place on the page. */
	readonly heading: ComponentType<Content & { readonly depth: MarkdownHeadingDepth }>;
	readonly strong: ComponentType<Content>;
	readonly emphasis: ComponentType<Content>;
	readonly strikethrough: ComponentType<Content>;
	readonly inlineCode: ComponentType<Content>;
	/** A link to a web or mail address (others stay text). Images are links too: remote images are not loaded. */
	readonly link: ComponentType<Content & { readonly href: string; readonly title?: string | undefined }>;
	/** `start` is set when a numbered list does not start at 1. */
	readonly list: ComponentType<Content & { readonly ordered: boolean; readonly start?: number | undefined }>;
	/** `checked` is set for a task item (`- [x]`). */
	readonly listItem: ComponentType<Content & { readonly checked?: boolean | undefined }>;
	readonly blockquote: ComponentType<Content>;
	readonly thematicBreak: ComponentType;
	/** A fenced or indented code block: its text, and the language its fence names. */
	readonly codeBlock: ComponentType<{ readonly code: string; readonly language?: string | undefined }>;
	/** Contains a `tableHead` and a `tableBody`. */
	readonly table: ComponentType<Content>;
	readonly tableHead: ComponentType<Content>;
	readonly tableBody: ComponentType<Content>;
	readonly tableRow: ComponentType<Content>;
	/** `column`: the cell's column (see `MarkdownColumn`). */
	readonly tableHeaderCell: ComponentType<
		Content & { readonly align: MarkdownAlign; readonly column: MarkdownColumn }
	>;
	readonly tableCell: ComponentType<Content & { readonly align: MarkdownAlign; readonly column: MarkdownColumn }>;
}

export interface MarkdownProps {
	/** The Markdown source: CommonMark with GitHub's tables, strikethrough, task lists and autolinks. */
	readonly text: string;
	/**
	 * Components to use in place of the defaults (`markdownComponents`: Elanor's, inside `Prose`), by construct. Pass
	 * the same object on every render (define it outside the component): a new one renders the whole text again.
	 */
	readonly components?: Partial<MarkdownComponents> | undefined;
	/** Single line breaks inside a paragraph break the line, as in chat messages. Off: they are spaces, as in files. */
	readonly breaks?: boolean | undefined;
}

interface BlockProps {
	readonly source: string;
	readonly breaks: boolean;
	readonly components: MarkdownComponents;
	readonly together: boolean;
}

/**
 * One top-level block, parsed and rendered only when its source changes: while a text streams in, only its last
 * block does.
 */
const Block = memo(function MarkdownBlock({ source, breaks, components, together }: BlockProps) {
	return renderMarkdown(source, { gfm: true, breaks }, components, together);
});

/** A text that grew is taken to be growing still (streaming in) until it has not grown for this long (ms). */
const GROWN = 600;

/** Whether `text` is growing: it got longer at its end, a moment ago. */
function useGrowing(text: string): boolean {
	const [growing, setGrowing] = useState(false);
	const previous = useRef(text);
	const grew = text.length > previous.current.length && previous.current !== "" && text.startsWith(previous.current);
	useEffect(() => {
		previous.current = text;
		if (!grew) return;
		setGrowing(true);
		const timer = setTimeout(() => setGrowing(false), GROWN);
		return () => clearTimeout(timer);
	}, [text, grew]);
	return growing || grew;
}

/**
 * Markdown text as components: each construct renders as the component `components` names for it, Elanor's by
 * default, inside `Prose`, which spaces the blocks. Raw HTML is shown as text and nothing is loaded from other
 * sites, so the text may come from anyone. Text that grows (a streaming answer) only renders its last block again.
 *
 * A paragraph's last two words stay on one line, so its last word is not alone on a line; in the last block of a
 * text that is growing only once it has stopped, since there the last words change with every word that arrives.
 */
export const Markdown = memo(function Markdown({ text, components, breaks = false }: MarkdownProps) {
	const all = useMemo(
		() => (components ? { ...markdownComponents, ...components } : markdownComponents),
		[components],
	);
	const blocks = useMemo(() => {
		const options: MarkdownOptions = { gfm: true, breaks };
		return splitMarkdown(text, options);
	}, [text, breaks]);
	const growing = useGrowing(text);
	const Root = all.root;
	return (
		<Root>
			{blocks.map((source, index) => (
				<Block
					// biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end while a text streams in.
					key={index}
					source={source}
					breaks={breaks}
					components={all}
					together={!(growing && index === blocks.length - 1)}
				/>
			))}
		</Root>
	);
});
