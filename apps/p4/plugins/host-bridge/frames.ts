// When a page is on screen, for its `ready` (ERNDL-1474, section 4): its first frame with content shown, and a number
// of frames painted since a change. Both the page's bridge (`page-bridge.ts`) and the signed-out page's
// (`signed-out.ts`) answer by it.

/**
 * Calls `done` once the page's first frame with content is on screen (a frame later when it already was: a bridge
 * started on a rendered page, an apply of the plugin); the function it returns cancels. Events only, never a wait of a
 * set time: the first contentful paint was reported, which Chromium (WebView2) does only once that frame is on screen;
 * then the next frame began, which WebKit does only once the app took the frame before (a message sent right after a
 * paint can reach the app before that frame does: measured, 7 starts in 10 on macOS). The base's page template has
 * only the root, empty until the base renders into it (`src/web/page.tsx`): the plugins' page, or its signed-out view,
 * so the first contentful paint is that. A browser that does not report paints (WebKit as Playwright ships it, where
 * Radius's tests run) gives the render instead (`whenRendered`); the macOS app's WKWebView reports them.
 */
export function whenShown(done: () => void): () => void {
	// Feature detection: paint timing is missing in some engines, and observing a type an engine lacks reports nothing.
	if (!PerformanceObserver.supportedEntryTypes.includes("paint")) return whenRendered(done);
	let cancelFrames = (): void => {};
	// Buffered: a paint before the caller started (an apply of the plugin) is reported too.
	const paints = new PerformanceObserver((list, observer) => {
		if (list.getEntriesByName("first-contentful-paint").length === 0) return;
		observer.disconnect();
		cancelFrames = afterFrames(1, done);
	});
	paints.observe({ type: "paint", buffered: true });
	return () => {
		paints.disconnect();
		cancelFrames();
	};
}

/**
 * `whenShown` without paint timing: once the page's root has content, two frames, the first painting it and the
 * second beginning after that paint, as a reported paint and the next frame are; the function it returns cancels. A
 * caller started in the page's head, before the root is parsed (the signed-out page's script), waits for the
 * document's parse first.
 */
function whenRendered(done: () => void): () => void {
	let cancel = (): void => {};
	const parsed = (): void => {
		// The base's page template has the root (`src/server.ts`), which the page renders into (`src/web/page.tsx`).
		cancel = whenRootRendered(document.getElementById("root")!, done);
	};
	if (document.readyState !== "loading") parsed();
	else {
		document.addEventListener("DOMContentLoaded", parsed, { once: true });
		cancel = () => document.removeEventListener("DOMContentLoaded", parsed);
	}
	return () => cancel();
}

/** Calls `done` two frames after `root` has content (see `whenRendered`); the function it returns cancels. */
function whenRootRendered(root: HTMLElement, done: () => void): () => void {
	let cancelFrames = (): void => {};
	const rendered = new MutationObserver(() => {
		if (root.firstChild === null) return;
		rendered.disconnect();
		cancelFrames = afterFrames(2, done);
	});
	if (root.firstChild === null) rendered.observe(root, { childList: true });
	else cancelFrames = afterFrames(2, done);
	return () => {
		rendered.disconnect();
		cancelFrames();
	};
}

/**
 * Calls `done` in a task after `count` frames began, each after the paint of the one before (a task queued from an
 * animation frame runs after that frame's paint); the function it returns cancels.
 */
export function afterFrames(count: number, done: () => void): () => void {
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const step = (left: number) => {
		frame = requestAnimationFrame(() => {
			timer = setTimeout(() => (left > 1 ? step(left - 1) : done()), 0);
		});
	};
	step(count);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(timer);
	};
}
