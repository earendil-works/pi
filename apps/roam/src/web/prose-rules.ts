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
			const [, parent, rest] = /^(:where\((?::scope, )?li, blockquote\)) > (.+)$/.exec(selector) ?? [];
			if (parent === undefined || rest === undefined) return undefined;
			const scoped = parent.includes(":scope");
			selectors.push(`:where(${scoped ? `${root}, ` : ""}${items}) > ${rest}`);
			// A Prose right in a list item or a quotation, wherever that is, is in its own scope.
			if (scoped) selectors.push(`:where(li, blockquote) > ${rest}:where(${root})`);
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
