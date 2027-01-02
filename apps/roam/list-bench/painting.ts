// Whether WebKit has to paint the scroller itself, tiles as large as the view and more, or may leave it to the layers in it. It may only if the
// scroller, and each layer in it that holds rows, has nothing of its own: no background, no row or word that isn't in a layer further in.
// WebKit looks at 200 elements and no more: with more in one layer, each a layer itself or not, it takes it that there is something
// (`determineNonLayerDescendantsPaintedContent` in `RenderLayer.cpp`, read in safari-7626.1.17.11; the limit shown by astra-1 in its LayerTree, 2
// January). Here the same walk over the page's elements, so it is a reading of WebKit's rule, not a measurement.

/** WebKit's `maxRendererTraversalCount`. */
const LOOKS = 200;

/** Up to this size a layer is painted whole, not in tiles (`GraphicsLayerCA.cpp`; less on iOS): a group no larger may paint its rows itself. */
const WHOLE = matchMedia("(any-pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches ? 1280 : 2048;

/** One layer that holds rows (the scroller, its column, a group). */
export type Level = {
	readonly what: string;
	/** Elements WebKit would count in it, up to where it stops. */
	readonly counted: number;
	/** Its size, in layout px. */
	readonly width: number;
	readonly height: number;
	/** Its rows, and how many of them have no layer of their own. */
	readonly rows: number;
	readonly bare: number;
	/** Why it paints; `undefined`: it needn't. A group small enough to be painted whole may. */
	readonly paints: string | undefined;
};

export type Painting = {
	/** Why the scroller, or a layer in it that holds rows, paints for itself in tiles; `undefined`: none does. */
	readonly why: string | undefined;
	readonly levels: readonly Level[];
};

export function painting(scroller: HTMLElement): Painting {
	const levels: Level[] = [];
	const open = [scroller];
	for (let layer = open.shift(); layer !== undefined; layer = open.shift()) levels.push(look(layer, layer === scroller, open));
	// The scroller's own picture is as large as all that is in it, whatever its box.
	const first = levels.find(({ what, paints, width, height }) => paints !== undefined && (what === "scroller" || width > WHOLE || height > WHOLE));
	return { why: first === undefined ? undefined : `${first.what}: ${first.paints}`, levels };
}

/** Looks at `layer` as WebKit does, and adds the layers right in it that hold rows to `inner`. */
function look(layer: HTMLElement, outermost: boolean, inner: HTMLElement[]): Level {
	let counted = 0;
	let rows = 0;
	let bare = 0;
	let paints = decorated(getComputedStyle(layer));
	const visit = (parent: Element): void => {
		for (const child of drawnIn(parent)) {
			if (child instanceof Text) {
				if (child.data.trim() === "" || paints !== undefined) continue;
				counted += 1;
				paints = `words in ${rowOf(child.parentElement!)}`;
			}
			if (!(child instanceof HTMLElement || child instanceof SVGElement)) continue;
			const style = getComputedStyle(child);
			if (style.display === "none") continue;
			const row = child instanceof HTMLElement && (child.dataset.blockKey ?? (child.dataset.blocks === undefined ? child.dataset.rowKey : undefined)) !== undefined;
			if (style.display !== "contents") counted += 1;
			if (counted > LOOKS) paints ??= `more than ${LOOKS} elements in one layer`;
			if (row) rows += 1;
			if (layered(style)) {
				if (!row && child instanceof HTMLElement && holdsRows(child)) inner.push(child);
				continue;
			}
			if (row) {
				bare += 1;
				paints ??= `${rowOf(child)} has no layer`;
				// What is in it changes nothing any more.
				continue;
			}
			paints ??= decorated(style);
			visit(child);
		}
	};
	visit(layer);
	const what = outermost ? "scroller" : layer.dataset.selectable !== undefined ? "column" : "group";
	return { what, width: layer.offsetWidth, height: layer.offsetHeight, counted: Math.min(counted, LOOKS + 1), rows, bare, paints };
}

/** What is drawn in `parent`: its shadow's nodes where it has one, in a slot what is put there (the app's rows lie in their groups so). */
function drawnIn(parent: Element): Iterable<Node> {
	if (parent.shadowRoot !== null) return parent.shadowRoot.childNodes;
	if (parent instanceof HTMLSlotElement) {
		const put = parent.assignedNodes();
		if (put.length > 0) return put;
	}
	return parent.childNodes;
}

function holdsRows(element: Element): boolean {
	const of = "[data-row-key], [data-block-key]";
	if (element.querySelector(of) !== null) return true;
	return [...element.querySelectorAll("slot")].some((slot) => slot.assignedElements().some((each) => each.matches(of) || each.querySelector(of) !== null));
}

/** Whether an element of this style is a layer with a picture of its own in WebKit, as far as its style says. */
function layered(style: CSSStyleDeclaration): boolean {
	return (
		/\b(transform|translate|rotate|scale|opacity|filter|backdrop-filter)\b/.test(style.willChange) ||
		style.transform.startsWith("matrix3d") ||
		style.backfaceVisibility === "hidden"
	);
}

/** What of its own an element of this style shows: a fill, a picture, an edge, a shadow. */
function decorated(style: CSSStyleDeclaration): string | undefined {
	if (style.visibility === "hidden") return undefined;
	if (!/^(transparent|rgba\(.*, 0\)|.*\/ 0\))$/.test(style.backgroundColor) || style.backgroundImage !== "none") return "has a background";
	if (style.boxShadow !== "none") return "has a shadow";
	const edges = ["Top", "Right", "Bottom", "Left"] as const;
	if (edges.some((edge) => style[`border${edge}Style`] !== "none" && Number.parseFloat(style[`border${edge}Width`]) > 0)) return "has a border";
	if (style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0) return "has an outline";
	return undefined;
}

function rowOf(element: Element): string {
	const near = element.closest<HTMLElement>("[data-block-key], [data-row-key]");
	const key = near?.dataset.blockKey ?? near?.dataset.rowKey;
	return key === undefined ? `<${element.nodeName.toLowerCase()}>` : `row ${key}`;
}
