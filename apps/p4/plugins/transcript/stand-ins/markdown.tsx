// STAND-IN for Elanor's Markdown (Max's Markdown spec; replaced by Elanor's component once it has one, which must take
// one block at a time with the same memo: the transcript's streaming rule). A thin mapping of Marked's tokens onto
// Elanor's parts: the text in `Prose`; headings a level down (`#` a second-level heading at size 4, the Answer spec),
// paragraphs as `Text` with `Strong`, `Emphasis`, `InlineCode`, struck text and links; lists, quotes, code blocks,
// tables and rules as Elanor's `List`, `Blockquote`, `CodeSnippet`, `Table`, `Separator`. Not here (the spec's later
// parts): maths, diagrams, task lists' checkboxes, highlighting. HTML stays text as written; only web and mail
// addresses are links (a new tab); a picture is a link named by its description (pictures from other sites are not
// drawn). Each block is drawn by a component memoized by its source, so a settled block of a streaming answer draws once.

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
import type { Token, Tokens } from "marked";
import { Fragment, memo, type ReactNode } from "react";
import type { Block } from "../blocks.ts";

/** Draws Markdown `blocks` (`blocks.ts`: settled ones keep their objects, and their source keeps them drawn once). */
export function Markdown({ blocks }: { readonly blocks: readonly Block[] }) {
	return (
		<Prose data-transcript-markdown="">
			{blocks.map((block, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a block's parts are its tokens in their place; the same source has the same parts.
				<BlockView key={index} block={block} />
			))}
		</Prose>
	);
}

/** One block, drawn again only when its source changed. */
const BlockView = memo(
	function BlockView({ block }: { readonly block: Block }) {
		return blockOf(block.token);
	},
	(before, after) => before.block.raw === after.block.raw,
);

/** A block token as Elanor's part. */
function blockOf(token: Token): ReactNode {
	switch (token.type) {
		case "heading": {
			const { depth, tokens } = token as Tokens.Heading;
			const level = Math.min(depth + 1, 6) as 2 | 3 | 4 | 5 | 6;
			return (
				<Heading level={level} size={depth === 1 ? 4 : depth === 2 ? 5 : 6}>
					{inlinesOf(tokens)}
				</Heading>
			);
		}
		case "paragraph":
			return <Text>{inlinesOf((token as Tokens.Paragraph).tokens)}</Text>;
		case "text": {
			const text = token as Tokens.Text;
			return text.tokens === undefined ? text.text : inlinesOf(text.tokens);
		}
		case "list": {
			const list = token as Tokens.List;
			return (
				<List.Root
					render={list.ordered ? <ol start={list.start === "" ? undefined : Number(list.start)} /> : undefined}
				>
					{list.items.map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a block's parts are its tokens in their place; the same source has the same parts.
						<List.Item key={index}>{item.tokens.map((child, at) => keyed(blockOf(child), at))}</List.Item>
					))}
				</List.Root>
			);
		}
		case "blockquote":
			return (
				<Blockquote>
					{(token as Tokens.Blockquote).tokens.map((child, index) => keyed(blockOf(child), index))}
				</Blockquote>
			);
		case "code":
			return (
				<CodeSnippet data-language={(token as Tokens.Code).lang || undefined}>
					{(token as Tokens.Code).text}
				</CodeSnippet>
			);
		case "table":
			return tableOf(token as Tokens.Table);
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
function tableOf(table: Tokens.Table): ReactNode {
	const align = (index: number) => table.align[index] ?? undefined;
	return (
		<Table.Container>
			<Table.Root>
				<Table.Head>
					<Table.Row>
						{table.header.map((cell, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a block's parts are its tokens in their place; the same source has the same parts.
							<Table.HeaderCell key={index} style={{ textAlign: align(index) }}>
								{inlinesOf(cell.tokens)}
							</Table.HeaderCell>
						))}
					</Table.Row>
				</Table.Head>
				<Table.Body>
					{table.rows.map((row, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a block's parts are its tokens in their place; the same source has the same parts.
						<Table.Row key={at}>
							{row.map((cell, index) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: a block's parts are its tokens in their place; the same source has the same parts.
								<Table.Cell key={index} style={{ textAlign: align(index) }}>
									{inlinesOf(cell.tokens)}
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
function inlinesOf(tokens: readonly Token[] | undefined): ReactNode {
	return tokens?.map((token, index) => keyed(inlineOf(token), index));
}

/** One inline token. */
function inlineOf(token: Token): ReactNode {
	switch (token.type) {
		case "text": {
			const text = token as Tokens.Text;
			return text.tokens === undefined ? text.text : inlinesOf(text.tokens);
		}
		case "escape":
			return (token as Tokens.Escape).text;
		case "strong":
			return <Strong>{inlinesOf((token as Tokens.Strong).tokens)}</Strong>;
		case "em":
			return <Emphasis>{inlinesOf((token as Tokens.Em).tokens)}</Emphasis>;
		case "codespan":
			return <InlineCode>{(token as Tokens.Codespan).text}</InlineCode>;
		case "del":
			return <del>{inlinesOf((token as Tokens.Del).tokens)}</del>;
		case "br":
			return <br />;
		case "link": {
			const link = token as Tokens.Link;
			return WEB.test(link.href) ? (
				<Link href={link.href} target="_blank" rel="noreferrer noopener">
					{inlinesOf(link.tokens)}
				</Link>
			) : (
				inlinesOf(link.tokens)
			);
		}
		case "image": {
			const image = token as Tokens.Image;
			const name = image.text || image.href;
			return WEB.test(image.href) ? (
				<Link href={image.href} target="_blank" rel="noreferrer noopener">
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

/** `node` keyed in a list (React's list rule). */
function keyed(node: ReactNode, key: number): ReactNode {
	return <Fragment key={key}>{node}</Fragment>;
}
