// Quotes in a person's message, as a chat shows them: not as an article's blockquote (a large quotation mark, the
// quoted Markdown rendered whole), but as a short reference to what the message answers: plain text, cut to a line or
// two. The message's text keeps its quotes as Markdown blockquotes (chips.ts writes them so): the agent reads them
// whole; only the page shows them short.
import { plainText } from "./quote-text.ts";
import styles from "./quotes.module.css";

/** One quote as a reference: an inset in the bubble, the quoted words in plain text, cut short (CSS) after two lines. */
export function QuoteReference({ text }: { text: string }) {
	return <blockquote className={styles.reference}>{plainText(text)}</blockquote>;
}
