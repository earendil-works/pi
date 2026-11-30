import {
	Blockquote,
	Checkbox,
	CopyButton,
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
import type { ReactNode } from "react";
import { CodeSnippet } from "../code-snippet/code-snippet.tsx";
import { classes } from "../utils/class-names.ts";
import styles from "./markdown.module.css";
import type { MarkdownColumn, MarkdownComponents } from "./markdown.tsx";

/**
 * Markdown's constructs as Elanor's components, inside `Prose`: the defaults of `Markdown`. A heading's level and
 * size are its depth (`#` is the page's title), as in a document; where the text is part of a page (a message),
 * replace `heading`.
 */
export const markdownComponents: MarkdownComponents = {
	root: ({ children }) => <Prose>{children}</Prose>,
	paragraph: ({ children }) => <Text>{children}</Text>,
	heading: ({ depth, children }) => (
		<Heading level={depth} size={depth}>
			{children}
		</Heading>
	),
	strong: ({ children }) => <Strong>{children}</Strong>,
	emphasis: ({ children }) => <Emphasis>{children}</Emphasis>,
	strikethrough: ({ children }) => <del>{children}</del>,
	inlineCode: ({ children }) => <InlineCode>{children}</InlineCode>,
	link: ({ href, title, children }) => (
		<Link href={href} title={title} target="_blank" rel="noreferrer">
			{children}
		</Link>
	),
	list: ({ ordered, start, children }) =>
		ordered ? <List.Root render={<ol start={start} />}>{children}</List.Root> : <List.Root>{children}</List.Root>,
	// A task item's checkbox shows its state and takes the marker's place; it is not a control here. It comes after the
	// content, so Prose's space between an item's blocks does not open above the item's first one.
	listItem: ({ checked, children }) => (
		<List.Item className={classes(checked !== undefined && styles.task)}>
			{children}
			{checked !== undefined && (
				<Checkbox.Root
					className={styles.checkbox}
					checked={checked}
					readOnly
					tabIndex={-1}
					aria-label={checked ? "Done" : "Not done"}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
			)}
		</List.Item>
	),
	blockquote: ({ children }) => <Blockquote>{children}</Blockquote>,
	thematicBreak: () => <Separator />,
	codeBlock: ({ code, language }) => (
		<CodeSnippet language={language} actions={<CopyButton value={code} aria-label="Copy code" />}>
			{code}
		</CodeSnippet>
	),
	table: ({ children }) => (
		<Table.Container className={styles.tableScroll}>
			<Table.Root>{children}</Table.Root>
		</Table.Container>
	),
	tableHead: ({ children }) => <Table.Head>{children}</Table.Head>,
	tableBody: ({ children }) => <Table.Body>{children}</Table.Body>,
	tableRow: ({ children }) => <Table.Row>{children}</Table.Row>,
	tableHeaderCell: ({ align, column, children }) => (
		<Table.HeaderCell scope="col" align={align}>
			<CellText column={column}>{children}</CellText>
		</Table.HeaderCell>
	),
	tableCell: ({ align, column, children }) => (
		<Table.Cell align={align}>
			<CellText column={column}>{children}</CellText>
		</Table.Cell>
	),
};

/**
 * The most characters a column keeps on one line (the first column: the rows' names, more); a column with longer
 * text wraps, but no narrower than that. Where the columns do not fit, the table scrolls sideways (Elanor's
 * container) rather than squeezing one.
 */
const FIRST_COLUMN = 24;
const COLUMN = 16;

/**
 * A cell's text, its column's width following what is in the column: a browser shares a table's width by how much
 * text each column has, and squeezed a column of short names (the first, typically) down to its longest word, a word
 * a line, beside a column of sentences. A column whose texts are all short does not wrap; a longer one wraps, at no
 * less than that many characters.
 */
function CellText({ column, children }: { column: MarkdownColumn; children: ReactNode }) {
	const most = column.index === 0 ? FIRST_COLUMN : COLUMN;
	return column.chars <= most ? (
		<span className={styles.oneLine}>{children}</span>
	) : (
		<span className={styles.wraps} style={{ minInlineSize: `${most}ch` }}>
			{children}
		</span>
	);
}
