// The code probe's page (`test/code-lines.test.ts`): the page's one slot filled with code the base's code colors draw,
// by the address's `?probe=`: `scroll` (1,536 lines of TypeScript in a box that scrolls, through `useCodeColors` and
// `CodeLines`, each render's first colored token in `window.currentToken`), `mount` (a button mounting 64 lines of
// TypeScript as `CodeText`, the view warming the code colors as a view showing code does with `?warm`), `json` (JSON
// as `CodeText`, short and in one line past Shiki's length limit). Test code: plain elements where Elanor's would add
// nothing to what is tested.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CodeLines, CodeText, type ShownLines, useCodeColors, useWarmCodeColors } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, CodeProbe);
});

/** Lines of TypeScript, one constant each. */
const LINES = Array.from({ length: 64 * 24 }, (_, line) => `export const v${line} = ${line};`);
const CODE = LINES.join("\n");

/** The probe the address asks for. */
function CodeProbe() {
	const query = new URLSearchParams(location.search);
	const probe = query.get("probe");
	if (probe === "mount") return <Mount warm={query.has("warm")} />;
	return probe === "json" ? <Json /> : <Scroll />;
}

/** A box of code that scrolls, its colors gathered by hand. */
function Scroll() {
	const [shown, setShown] = useState<ShownLines>();
	const colors = useCodeColors(CODE, "ts", shown);
	(window as unknown as { currentToken: unknown }).currentToken = colors.lines[0]?.[0];
	return (
		<pre data-code-probe="scroll" style={BOX}>
			<CodeLines lines={LINES} colors={colors} onShown={setShown} />
		</pre>
	);
}

const BOX = { blockSize: 350, overflow: "auto", margin: 0 } as const;

/** A button mounting code; the code colors warmed first with `warm`. */
function Mount({ warm }: { readonly warm: boolean }) {
	const [mounted, setMounted] = useState(false);
	return (
		<>
			{warm ? <Warm /> : null}
			<button type="button" data-code-probe="mount" onClick={() => setMounted(true)}>
				Mount
			</button>
			{mounted ? (
				<pre data-code-probe="mounted">
					<CodeText code={LINES.slice(0, 64).join("\n")} language="ts" />
				</pre>
			) : null}
		</>
	);
}

/** Warms the code colors, as a view showing code does. */
function Warm() {
	useWarmCodeColors();
	return null;
}

/** JSON short, and in one line longer than Shiki colors (1,000 characters): one token without a color. */
function Json() {
	return (
		<>
			<pre data-code-probe="short">
				<CodeText code={'{"name":"abcd"}'} language="json" />
			</pre>
			<pre data-code-probe="long">
				<CodeText code={JSON.stringify({ name: "abcd", source: "1".repeat(1000) })} language="json" />
			</pre>
		</>
	);
}
