// Elanor's Prose spaces its blocks with fourteen selectors in an `@scope`. Safari tries each of them on every element of
// the page and walks up from it to find the scope: a third to half of the time it takes to style the page anew, which
// it does in one go when the cursor changes or memory runs short. Here the same rules without the scope, written from
// Elanor's own as the page starts, before it draws anything, and only in WebKit: Chromium files a scope's rules better
// and takes three times as long for new rows with these. Rules that read otherwise than expected (another Elanor) stay
// as they are. The margins are the same on any blocks with up to two Proses inside each other's UI parts
// (`test/prose-rules.test.tsx`).

/** The element Prose renders, by its class in Elanor's stylesheet. */
const ROOT = /^\.prose-module_root__[\w-]+$/;

const UI = '[data-text-context="ui"]';

/** Rewrites Prose's scoped rules in `sheets` where that pays, in WebKit; answers how many it rewrote. */
export function unscopeProse(sheets: Iterable<CSSStyleSheet>): number {
	// WebKit by its font, as the transcript's list knows it; and a browser without `@scope` read nothing of the block.
	if (!CSS.supports("font", "-apple-system-body") || !("CSSScopeRule" in window)) return 0;
	let count = 0;
	for (const sheet of sheets) if (ours(sheet)) count += unscope(sheet);
	return count;
}

/** Whether the page may read `sheet`: not one of another origin. */
function ours({ href }: CSSStyleSheet): boolean {
	return href === null || new URL(href).origin === location.origin;
}

function unscope(owner: CSSStyleSheet | CSSGroupingRule): number {
	let count = 0;
	for (let index = owner.cssRules.length - 1; index >= 0; index--) {
		const rule = owner.cssRules[index]!;
		if (rule instanceof CSSScopeRule) {
			const plain = plainRules(rule);
			if (plain === undefined) continue;
			owner.deleteRule(index);
			for (const text of plain.toReversed()) owner.insertRule(text, index);
			count += plain.length;
		} else if (rule instanceof CSSLayerBlockRule) count += unscope(rule);
	}
	return count;
}

/**
 * What may be a block in a Prose, by tag. A rule has to end in one: without a class, an id or a tag at its end a rule is
 * tried on every element of the page. Inline elements are none: no margin above shows on them.
 */
const BLOCKS = [
	...["p", "ul", "ol", "dl", "pre", "blockquote", "div", "table", "details", "figure", "img", "picture", "hr"],
	...["h1", "h2", "h3", "h4", "h5", "h6", "section", "span"],
];
/** Those with blocks in them, a heading too. */
const WRAPS = ["div", "blockquote", "details", "section"];

/** A paragraph of one picture, which Elanor's Markdown never makes: it isn't asked for. */
const PICTURE = /^p:has\(> ?img:only-child\)$/;

const HEADS = /^:has\(> ?(?::is\()?(h[1-6](?:, ?h[1-6])*)\)?\)$/;

/** What Elanor's rules name without a tag, with one; `undefined` for what this doesn't know. */
function tagged(part: string): readonly string[] | undefined {
	if (part === "*") return BLOCKS;
	if (/^[a-z]+[1-6]?$/.test(part)) return [part];
	if (/^\[(?:data-code-snippet|role="?separator"?)\]$/.test(part)) return [`div:where(${part})`];
	if (HEADS.test(part)) return WRAPS.map((tag) => `${tag}:where(${part})`);
	return PICTURE.test(part) ? [] : undefined;
}

/**
 * The block above, as Elanor's rules name it. One with a heading in it by a mark on it (`data-heads`, the transcript's
 * `AnswerHeading`): for `:where(:has(> h2)) + *` Safari may ask every element of the page again for each that is put in.
 * Elsewhere nobody marks one; there Markdown has headings in a quote alone, which `afterQuote` names.
 */
function above(part: string): readonly string[] | undefined {
	const heads = HEADS.exec(part)?.[1];
	if (heads !== undefined) return heads.split(/, ?/).map((head) => `[data-heads~="${head}"]`);
	if (PICTURE.test(part)) return [];
	return part === "*" || tagged(part) !== undefined ? [part] : undefined;
}

/** The same of a quote nobody marked, whose `:has()` counts by what it asks for: as all three such rules do. */
const afterQuote = (part: string): readonly string[] =>
	(HEADS.exec(part)?.[1]?.split(/, ?/) ?? []).map((head) => `blockquote:has(> ${head})`);

/** The alternatives of `*` or of a `:where(…)`. */
const listed = (part: string): string[] => (part === "*" ? [part] : selectorsOf(part.slice(":where(".length, -1)));

/** The rules in `scope` with their scope said in each selector; `undefined` when they aren't what this knows. */
function plainRules(scope: CSSScopeRule): string[] | undefined {
	const root = scope.start?.trim() ?? "";
	if (!ROOT.test(root) || scope.end?.replaceAll("'", '"').trim() !== `${UI} > *`) return undefined;
	// In scope is what is below a root with no UI part between: of the list items and quotations, those in a Prose
	// and in no UI part of it, or in a Prose inside (or itself) such a part.
	const inner = `${root} :is(${UI} ${root}, ${root}${UI})`;
	const items = [
		`${root} :is(li, blockquote):not(${UI}, ${root} ${UI} *)`,
		`${inner} :is(li, blockquote):not(${UI}, ${inner} ${UI} *)`,
	].join(", ");
	const plain: string[] = [];
	for (const rule of scope.cssRules) {
		if (!(rule instanceof CSSStyleRule)) return undefined;
		const selectors: string[] = [];
		for (const selector of selectorsOf(rule.selectorText)) {
			const [, parent, before, last] =
				/^(:where\((?::scope, )?li, blockquote\)) > (?:(\*|:where\(.+\)) \+ )?(\*|:where\(.+\))$/.exec(selector) ??
				[];
			if (parent === undefined || last === undefined) return undefined;
			const scoped = parent.includes(":scope");
			const named = before === undefined ? [] : listed(before).map(above);
			const ends = listed(last).map(tagged);
			if (named.includes(undefined) || ends.includes(undefined)) return undefined;
			const next = before === undefined ? "" : `:where(${named.flat().join(", ")}) + `;
			for (const end of ends.flat()) {
				selectors.push(`:where(${scoped ? `${root}, ` : ""}${items}) > ${next}${end}`);
				// A Prose right in a list item or a quotation, wherever that is, is in its own scope.
				if (scoped && end!.startsWith("div"))
					selectors.push(`:where(li, blockquote) > ${next}${end}:where(${root})`);
			}
			const quotes = before === undefined ? [] : listed(before).flatMap(afterQuote);
			for (const quote of quotes)
				// In a list item or a quotation Elanor leaves a span its own.
				for (const end of ends.flat())
					if (end !== "span") selectors.push(`:where(${root}, ${items}) > ${quote} + ${end}`);
		}
		plain.push(`${selectors.join(", ")} { ${rule.style.cssText} }`);
	}
	return plain;
}

/** The selectors of the list `text`: a comma inside brackets or a string divides none. */
function selectorsOf(text: string): string[] {
	const selectors: string[] = [];
	let depth = 0;
	let from = 0;
	for (let at = 0; at < text.length; at++) {
		if (text[at] === "(" || text[at] === "[") depth++;
		else if (text[at] === ")" || text[at] === "]") depth--;
		else if (text[at] === "," && depth === 0) {
			selectors.push(text.slice(from, at).trim());
			from = at + 1;
		}
	}
	selectors.push(text.slice(from).trim());
	return selectors;
}
