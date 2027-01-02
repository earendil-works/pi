// Safari's paint groups (`row-groups.ts`) are not parents of the rows. A plugin walks from an answer to a tool call
// by previousElementSibling, or looks for the last message by :last-child. Keep all the rows in the column, in order,
// and give WebKit the groups by putting slots for those rows in its shadow root. No plugin content goes in the shadow.

import styles from "./plain-list.module.css";
import type { Batches } from "./row-groups.ts";

type Order = { readonly groups: Batches; readonly edge: boolean };

// Walk the column once in document order. Only rows count towards a sheet; a plugin's own
// element stays beside the row before it, or with the edge if it comes before every row.
type Cursor = { next: Element | null; readonly mixed: boolean; readonly added: Element[] };

function pluginChild(cursor: Cursor): boolean {
	return cursor.mixed && cursor.next !== null && !cursor.next.classList.contains(styles.row!);
}

// A sheet is a div containing one slot for each child. The range is in the rows, not their slots.
function selected(sheet: Element, range: Range | undefined): boolean {
	if (!range) return false;
	for (const slot of sheet.children as HTMLCollectionOf<HTMLSlotElement>) {
		if (slot.assignedElements().some((row) => range.intersectsNode(row))) return true;
	}
	return false;
}

/** Paint groups for one WebKit column, updated before layout reads the rows. */
export class RowSheets {
	#column: HTMLElement | undefined;
	#order: Order | undefined;
	readonly #bundles = new Map<number, HTMLDivElement>();
	readonly #sheets = new Map<number, HTMLDivElement>();
	readonly #slots = new Map<Element, HTMLSlotElement>();
	// A plugin can append to the column without the list rendering, e.g. starter buttons in an empty chat.
	readonly #children = new MutationObserver(() => this.#paint());
	readonly #pending = new Map<Element, boolean>();
	// 2048 on the Mac; 1280 on iPhone, 1024 when short of memory.
	readonly #limit = matchMedia("(any-pointer: coarse)").matches ? 980 : 1980;
	readonly #size = new ResizeObserver((entries) => {
		const selection = document.getSelection();
		const range = selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
		for (const { target, contentRect } of entries) {
			const split = target.childElementCount > 1 && contentRect.height > this.#limit;
			if (selected(target, range)) this.#pending.set(target, split);
			else {
				this.#pending.delete(target);
				target.toggleAttribute("data-split", split);
			}
		}
	});

	selection(range: Range | undefined) {
		for (const [sheet, split] of this.#pending) {
			if (selected(sheet, range)) continue;
			this.#pending.delete(sheet);
			sheet.toggleAttribute("data-split", split);
		}
	}

	attach(column: HTMLElement) {
		this.#column = column;
		if (!column.shadowRoot) {
			const shadow = column.attachShadow({ mode: "open", slotAssignment: "manual" });
			const style = new CSSStyleSheet();
			style.replaceSync(`
				div:not([data-row-popup]),
				div[data-split] > slot::slotted(:not([data-row-popup])) { will-change: opacity; }
			`);
			shadow.adoptedStyleSheets = [style];
			// A direct child added to or removed from the shadow root makes WebKit restyle
			// the entire column (ShadowRoot::childrenChanged). Change bundles one level down.
			const root = document.createElement("span");
			root.style.display = "contents";
			shadow.append(root);
		}
		this.#children.observe(column, { childList: true });
		for (const sheet of this.#sheets.values()) this.#size.observe(sheet);
		this.#paint();
		return () => {
			this.#column = undefined;
			this.#children.disconnect();
			this.#size.disconnect();
			this.#pending.clear();
		};
	}

	order(groups: Batches, edge: boolean) {
		this.#order = { groups, edge };
		this.#paint();
	}

	#paint() {
		const box = this.#column;
		if (!box || !this.#order) return;
		// A commit of the list already accounts for all the column's children.
		this.#children.takeRecords();
		const { groups, edge } = this.#order;
		const root = box.shadowRoot!.firstElementChild!;
		const cursor: Cursor = {
			next: box.firstElementChild,
			added: [],
			mixed: box.childElementCount > groups.sheets.of.size + (edge ? 1 : 0),
		};
		const head = edge || pluginChild(cursor);
		// Remove only what left, so even after a trim we never move a surviving slot.
		for (const [row, slot] of this.#slots) {
			if (row.parentElement === box) continue;
			slot.remove();
			this.#slots.delete(row);
		}
		for (const [id, sheet] of this.#sheets) {
			if (id === -1 ? head : groups.pages.of.has(id)) continue;
			this.#pending.delete(sheet);
			this.#size.unobserve(sheet);
			sheet.remove();
			this.#sheets.delete(id);
		}
		for (const [id, bundle] of this.#bundles) {
			if (!bundle.firstElementChild) {
				bundle.remove();
				this.#bundles.delete(id);
			}
		}
		let next = root.firstElementChild;
		if (head) {
			const top = this.#sheet(-1, edge ? 1 : 0, cursor);
			if (top !== next) root.insertBefore(top, next);
			next = top.nextElementSibling;
		}
		for (const group of groups.bundles) {
			let bundle = this.#bundles.get(group.id);
			if (!bundle) {
				bundle = document.createElement("div");
				this.#bundles.set(group.id, bundle);
			}
			let at = bundle.firstElementChild;
			for (const sheet of group.items) {
				const element = this.#sheet(sheet.id, sheet.items.length, cursor);
				if (element !== at) bundle.insertBefore(element, at);
				at = element.nextElementSibling;
			}
			if (bundle !== next) root.insertBefore(bundle, next);
			next = bundle.nextElementSibling;
		}
		// Older engines can miss an assignment made before the first sheet went in. Repeating
		// the same assign() is a no-op there. Clear and retry only a missing one, never a live one.
		for (const row of cursor.added) {
			const slot = this.#slots.get(row)!;
			if (row.assignedSlot === slot) continue;
			slot.assign();
			slot.assign(row);
		}
	}

	#sheet(id: number, count: number, cursor: Cursor) {
		let sheet = this.#sheets.get(id);
		if (!sheet) {
			sheet = document.createElement("div");
			this.#sheets.set(id, sheet);
			this.#size.observe(sheet);
		}
		let next = sheet.firstElementChild;
		while (cursor.next) {
			if (!pluginChild(cursor)) {
				if (count === 0) break;
				count--;
			}
			const row = cursor.next;
			cursor.next = row.nextElementSibling;
			let slot = this.#slots.get(row);
			if (!slot) {
				// Even a single assign() on a connected slot makes WebKit tear down all the
				// column's renderers and can reset the scroll position. Assign once, before insertion.
				slot = document.createElement("slot");
				slot.assign(row);
				this.#slots.set(row, slot);
				cursor.added.push(row);
			}
			if (slot !== next) sheet.insertBefore(slot, next);
			next = slot.nextElementSibling;
		}
		return sheet;
	}
}
