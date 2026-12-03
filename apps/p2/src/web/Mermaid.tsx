// Mermaid diagrams in Markdown: a ```mermaid block drawn as SVG. Mermaid is loaded only when a page has such a block, as
// a script of its own (src/runtime/mermaid-script.ts), never in the base bundle. Strict: mermaid's securityLevel
// `strict` (its labels sanitized, no click handlers or scripts from the text), no HTML labels. A block shows its code
// until the drawing is ready; a diagram that does not parse keeps the code with a short error line below it.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { MERMAID_SCRIPT } from "../runtime/mermaid-script.ts";

/** The part of mermaid's API this uses (its global `mermaid`). */
type MermaidApi = {
	initialize(config: Record<string, unknown>): void;
	parse(text: string): Promise<unknown>;
	render(id: string, text: string): Promise<{ readonly svg: string }>;
};

/** A drawing's outcome: the SVG, or why there is none. */
type Drawn = { readonly svg: string } | { readonly error: string };

/** A ```mermaid block: its drawing once mermaid drew `code`; meanwhile, and with an error, `fallback` (the code block). */
export function MermaidBlock({ code, fallback }: { code: string; fallback: ReactNode }) {
	const scheme = useScheme();
	const key = `${scheme}\n${code}`;
	// A text drawn before (a new version re-rendering the block) shows at once: the reader's place holds.
	const [shown, setShown] = useState<{ readonly key: string; readonly drawn?: Drawn }>(() => ({
		key,
		...(drawings.has(key) ? { drawn: drawings.get(key) } : {}),
	}));
	useEffect(() => {
		let current = true;
		void draw(code, key).then((drawn) => {
			if (current) setShown({ key, drawn });
		});
		return () => {
			current = false;
		};
	}, [code, key]);
	const box = useRef<HTMLDivElement>(null);
	const svg = shown.drawn && "svg" in shown.drawn ? shown.drawn.svg : undefined;
	// Drawn at its own size: a wide diagram scrolls inside its block instead of shrinking to the width.
	useLayoutEffect(() => {
		const element = svg === undefined ? undefined : box.current?.querySelector("svg");
		if (!element) return;
		const { width, height } = element.viewBox.baseVal;
		if (width > 0 && height > 0) {
			element.setAttribute("width", String(width));
			element.setAttribute("height", String(height));
		}
		element.style.maxWidth = "none";
	}, [svg]);
	// The drawing shown last stays while a new text draws (a new version: no blank, no jump).
	if (svg !== undefined)
		return (
			// biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid's output under securityLevel strict (DOMPurify-sanitized, no HTML labels).
			<div className="mermaid-diagram" ref={box} data-testid="mermaid" dangerouslySetInnerHTML={{ __html: svg }} />
		);
	if (shown.key === key && shown.drawn && "error" in shown.drawn)
		return (
			<>
				{fallback}
				<p className="mermaid-error">Diagram not drawn: {shown.drawn.error}</p>
			</>
		);
	return fallback;
}

/** Drawings by scheme and text, the newest last; a few, so a page re-rendering its blocks redraws nothing. */
const drawings = new Map<string, Drawn>();
const KEPT_DRAWINGS = 32;

/** One drawing at a time: mermaid's configuration is global, and each drawing sets the page's colours first. */
let line: Promise<unknown> = Promise.resolve();
let serial = 0;

/** `code` drawn by mermaid in the page's current colours (`key` names it in `drawings`). */
function draw(code: string, key: string): Promise<Drawn> {
	const kept = drawings.get(key);
	if (kept) return Promise.resolve(kept);
	const next = line.then(async (): Promise<Drawn> => {
		try {
			const mermaid = await loadMermaid();
			mermaid.initialize(configuration());
			// Parsed first: a bad diagram throws here instead of leaving mermaid's error drawing in the page.
			await mermaid.parse(code);
			const { svg } = await mermaid.render(`p2-mermaid-${++serial}`, code);
			return { svg };
		} catch (error) {
			return { error: firstLine(error) };
		}
	});
	line = next;
	return next.then((drawn) => {
		drawings.delete(key);
		drawings.set(key, drawn);
		if (drawings.size > KEPT_DRAWINGS) drawings.delete(drawings.keys().next().value ?? "");
		return drawn;
	});
}

/** The first line of an error's message, at most 200 characters. */
function firstLine(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const line = message.split("\n").find((each) => each.trim() !== "") ?? "invalid diagram";
	return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

let loading: Promise<MermaidApi> | undefined;

/** Mermaid, loaded once (its script appended to the page); a failed load is tried again by the next drawing. */
function loadMermaid(): Promise<MermaidApi> {
	loading ??= new Promise<MermaidApi>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = MERMAID_SCRIPT;
		script.async = true;
		script.onload = () => {
			// The script's global: its only output.
			const api = (globalThis as { mermaid?: MermaidApi }).mermaid;
			if (api) resolve(api);
			else reject(new Error("mermaid did not load"));
		};
		script.onerror = () => reject(new Error("mermaid could not be loaded"));
		document.head.append(script);
	}).catch((error: unknown) => {
		loading = undefined;
		throw error;
	});
	return loading;
}

/** Mermaid's configuration: strict, no HTML labels, p2's colours and type (its theme `base` with p2's tokens). */
function configuration(): Record<string, unknown> {
	const style = getComputedStyle(document.documentElement);
	const token = (name: string) => style.getPropertyValue(name).trim();
	const [bg, text, muted, faint, line, hover, user] = [
		"--bg",
		"--text",
		"--muted",
		"--faint",
		"--line",
		"--hover",
		"--user",
	].map(token);
	return {
		startOnLoad: false,
		securityLevel: "strict",
		htmlLabels: false,
		flowchart: { htmlLabels: false },
		suppressErrorRendering: true,
		// Flat shapes: no shadows or hand-drawn strokes.
		look: "classic",
		theme: "base",
		fontFamily: style.fontFamily,
		themeVariables: {
			darkMode: document.documentElement.dataset.theme === "dark",
			fontFamily: style.fontFamily,
			fontSize: "14px",
			background: bg,
			textColor: text,
			primaryColor: hover,
			primaryTextColor: text,
			primaryBorderColor: faint,
			secondaryColor: user,
			secondaryTextColor: text,
			secondaryBorderColor: faint,
			tertiaryColor: bg,
			tertiaryTextColor: text,
			tertiaryBorderColor: line,
			lineColor: muted,
			mainBkg: hover,
			nodeBorder: faint,
			clusterBkg: user,
			clusterBorder: line,
			edgeLabelBackground: bg,
			titleColor: text,
			noteBkgColor: user,
			noteTextColor: text,
			noteBorderColor: line,
		},
	};
}

/** The page's colour scheme (`<html data-theme>`, src/web/theme.ts), re-rendering when it changes. */
function useScheme(): string {
	return useSyncExternalStore(
		subscribeScheme,
		() => document.documentElement.dataset.theme ?? "",
		() => "",
	);
}

function subscribeScheme(changed: () => void): () => void {
	const observer = new MutationObserver(changed);
	observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
	return () => observer.disconnect();
}
