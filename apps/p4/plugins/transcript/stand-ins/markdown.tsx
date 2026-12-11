// STAND-IN for Elanor's Markdown (Max's Markdown spec; replaced by Elanor's component once it has one, which must
// take one block at a time with the same memo: the transcript's streaming rule). A thin mapping of Marked's tokens
// onto Elanor's parts: the text in `Prose` (in the UI font family, not the prose serif); headings a level down (`#`
// a second-level heading at size 4, the Answer spec), paragraphs as `Text` with `Strong`, `Emphasis`, `InlineCode`,
// struck text and links; lists, quotes, code blocks, tables and rules as Elanor's `List`, `Blockquote`,
// `CodeSnippet`, `Table`, `Separator`. Not here (the spec's later parts): maths, diagrams, task lists' checkboxes,
// highlighting. HTML stays text as written; only web and mail addresses are links (a new tab; one to a page of this
// Pi's own under the host's link base); a picture is a link named by its description (pictures from other sites are
// not drawn). An answer's mentions (`answer-chips.tsx`: `@` and a known label, a path in a code span, a link's target
// or in the text) show as the chips of what they name when the transcript gives its `KnownMentions`; a block still
// being written (`writing`) shows them as written until it settles, so a path half-streamed asks nothing. Each block is
// drawn by a component memoized by its source, so a settled block of a streaming answer draws once; it follows the
// known labels only when it may name one by label (`namesByLabel`).

import {
	Blockquote,
	CodeSnippet,
	Emphasis,
	Heading,
	InlineCode,
	Link,
	List,
	Prose,
	Separator,
	Strong,
	Table,
	Text,
} from "@earendil-works/elanor-react";
import { useLinkHref } from "@earendil-works/p4/v1/web";
import type { Token, Tokens } from "marked";
import { Fragment, memo, type ReactNode, useSyncExternalStore } from "react";
import { type AnswerMentions, codeOf, PathChip, wordsOf } from "../answer-chips.tsx";
import { labelOf, NO_LABELS, namesByLabel, pathOf } from "../answer-mentions.ts";
import type { Block } from "../blocks.ts";
import type { KnownMentions } from "../known-mentions.ts";
import styles from "./stand-ins.module.css";

/**
 * Draws Markdown `blocks` (`blocks.ts`: settled ones keep their objects, and their source keeps them drawn once), their
 * mentions read against `mentions` but in `writing`, the block still being written.
 */
export function Markdown(props: {
	readonly blocks: readonly Block[];
	readonly mentions?: KnownMentions | undefined;
	readonly writing?: Block | undefined;
}) {
	const href = useLinkHref();
	return (
		<Prose className={styles.markdown} data-transcript-markdown="">
			{props.blocks.map((block, index) => (
				<BlockView
					block={block}
					href={href}
					// biome-ignore lint/suspicious/noArrayIndexKey: one source's tokens keep their places.
					key={index}
					mentions={block === props.writing ? undefined : props.mentions}
				/>
			))}
		</Prose>
	);
}

/**
 * One block, drawn again only when its source, `href` (`useLinkHref`'s, the same function while the host's link base
 * is) or `mentions` changed, or the known labels changed and it may name one by label.
 */
const BlockView = memo(
	function BlockView(props: {
		readonly block: Block;
		readonly href: LinkHref;
		readonly mentions: KnownMentions | undefined;
	}) {
		const { block, href, mentions } = props;
		const labels = useSyncExternalStore(mentions?.subscribe ?? NOT_FOLLOWED, () =>
			mentions !== undefined && namesByLabel(block.raw) ? mentions.labels() : NO_LABELS,
		);
		return blockOf(block.token, {
			href,
			mentions: mentions === undefined ? undefined : { where: mentions.where, labels },
		});
	},
	(before, after) =>
		before.block.raw === after.block.raw && before.href === after.href && before.mentions === after.mentions,
);

/** The subscription of a block that reads no mentions: nothing to follow. */
const NOT_FOLLOWED = () => () => {};

/** `useLinkHref()`'s function: the `href` of a route of the page's own. */
type LinkHref = (path: string) => string;

/** What a block is drawn with: the links' `href`, and its mentions read, if any. */
type Drawing = { readonly href: LinkHref; readonly mentions: AnswerMentions | undefined };

/** A block token as Elanor's part, its links to the Pi's own pages through `href`. */
function blockOf(token: Token, drawing: Drawing): ReactNode {
	switch (token.type) {
		case "heading": {
			const { depth, tokens } = token as Tokens.Heading;
			const level = Math.min(depth + 1, 6) as 2 | 3 | 4 | 5 | 6;
			return (
				<Heading level={level} size={depth === 1 ? 4 : depth === 2 ? 5 : 6}>
					{inlinesOf(tokens, drawing)}
				</Heading>
			);
		}
		case "paragraph":
			return <Text>{inlinesOf((token as Tokens.Paragraph).tokens, drawing)}</Text>;
		case "text":
			// A tight list item's text: inline content, its mentions read as a paragraph's.
			return inlineOf(token, drawing);
		case "list": {
			const list = token as Tokens.List;
			return (
				<List.Root
					render={list.ordered ? <ol start={list.start === "" ? undefined : Number(list.start)} /> : undefined}
				>
					{list.items.map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: one source's tokens keep their places.
						<List.Item key={index}>
							{item.tokens.map((child, at) => keyed(blockOf(child, drawing), at))}
						</List.Item>
					))}
				</List.Root>
			);
		}
		case "blockquote":
			return (
				<Blockquote>
					{(token as Tokens.Blockquote).tokens.map((child, index) => keyed(blockOf(child, drawing), index))}
				</Blockquote>
			);
		case "code":
			return (
				<CodeSnippet data-language={(token as Tokens.Code).lang || undefined}>
					{(token as Tokens.Code).text}
				</CodeSnippet>
			);
		case "table":
			return tableOf(token as Tokens.Table, drawing);
		case "hr":
			return <Separator />;
		case "html":
			return <Text>{(token as Tokens.HTML).raw}</Text>;
		case "space":
			return null;
		default:
			return <Text>{token.raw}</Text>;
	}
}

/** A GitHub table as Elanor's `Table`, its columns aligned as written. */
function tableOf(table: Tokens.Table, drawing: Drawing): ReactNode {
	const align = (index: number) => table.align[index] ?? undefined;
	return (
		<Table.Container>
			<Table.Root>
				<Table.Head>
					<Table.Row>
						{table.header.map((cell, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: one source's tokens keep their places.
							<Table.HeaderCell key={index} style={{ textAlign: align(index) }}>
								{inlinesOf(cell.tokens, drawing)}
							</Table.HeaderCell>
						))}
					</Table.Row>
				</Table.Head>
				<Table.Body>
					{table.rows.map((row, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: one source's tokens keep their places.
						<Table.Row key={at}>
							{row.map((cell, index) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: one source's tokens keep their places.
								<Table.Cell key={index} style={{ textAlign: align(index) }}>
									{inlinesOf(cell.tokens, drawing)}
								</Table.Cell>
							))}
						</Table.Row>
					))}
				</Table.Body>
			</Table.Root>
		</Table.Container>
	);
}

/** Inline tokens as Elanor's parts. */
function inlinesOf(tokens: readonly Token[] | undefined, drawing: Drawing): ReactNode {
	return tokens?.map((token, index) => keyed(inlineOf(token, drawing), index));
}

/** One inline token. */
function inlineOf(token: Token, drawing: Drawing): ReactNode {
	const { href, mentions } = drawing;
	switch (token.type) {
		case "text": {
			const text = token as Tokens.Text;
			if (text.tokens !== undefined) return inlinesOf(text.tokens, drawing);
			return mentions === undefined ? text.text : wordsOf(text.text, mentions);
		}
		case "escape":
			return (token as Tokens.Escape).text;
		case "strong":
			return <Strong>{inlinesOf((token as Tokens.Strong).tokens, drawing)}</Strong>;
		case "em":
			return <Emphasis>{inlinesOf((token as Tokens.Em).tokens, drawing)}</Emphasis>;
		case "codespan": {
			const { text } = token as Tokens.Codespan;
			return mentions === undefined ? <InlineCode>{text}</InlineCode> : codeOf(text, mentions);
		}
		case "del":
			return <del>{inlinesOf((token as Tokens.Del).tokens, drawing)}</del>;
		case "br":
			return <br />;
		case "link": {
			const link = token as Tokens.Link;
			if (WEB.test(link.href))
				return (
					<Link href={linked(link.href, href)} target="_blank" rel="noreferrer noopener">
						{inlinesOf(link.tokens, drawing)}
					</Link>
				);
			// The link's words, without the mentions read inside them: the link names one thing, its target.
			const words = inlinesOf(link.tokens, { href, mentions: undefined });
			const path = mentions === undefined ? undefined : pathOf(link.href);
			if (mentions === undefined || path === undefined) return words;
			return <PathChip label={labelOf(link.text, path)} path={path} where={mentions.where} written={words} />;
		}
		case "image": {
			const image = token as Tokens.Image;
			const name = image.text || image.href;
			return WEB.test(image.href) ? (
				<Link href={linked(image.href, href)} target="_blank" rel="noreferrer noopener">
					{name}
				</Link>
			) : (
				name
			);
		}
		default:
			return token.raw;
	}
}

/** The addresses that are links: the web's and mail. */
const WEB = /^(https?:|mailto:)/i;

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

/** `node` keyed in a list (React's list rule). */
function keyed(node: ReactNode, key: number): ReactNode {
	return <Fragment key={key}>{node}</Fragment>;
}
