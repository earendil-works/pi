// What of a case reaches no other (`test/component-tests.test.ts`): work it left in the test process, what its origin
// stores, files on the server, its document; an error of the server while it ran is its failure. And a press reaches
// what it is meant for, or fails its case.
// roam-test: plugins test/plugins/test-app
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	FilePolicy,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { memo, useEffect } from "react";
import {
	ask,
	askLater,
	leaveFiles,
	leaveWork,
	lockKind,
	port,
	serverError,
	take,
	takeToken,
	useTaken,
} from "./late.node.ts";

/** A hold that reads nothing. */
const NONE = [] as const;

/** What this file's own top level finds stored: nothing of the time it was listed, nor of another case. */
const stored = localStorage.getItem("top level");
localStorage.setItem("top level", "ran");
const entries = navigation.entries().length;
for (const which of ["first", "second"])
	it(`green finds its page new at its top level (${which})`, () => assert.deepEqual([stored, entries], [null, 1]));

it("green leaves work in the test process", async () => {
	await askLater();
});
it("green has its own of the module and server", async () => {
	assert.equal(await ask(), "nothing");
	// Until the work of the case before asked.
	await new Promise((resolve) => setTimeout(resolve, 900));
});

it("green takes its server and its host", async () => {
	console.log(`taken ${await take()}`);
});
it("green has the same server, which refuses what the case before took", async () => {
	console.log(`next ${await port()}`);
	const ended = 'the case "green takes its server and its host" has ended';
	assert.deepEqual(await useTaken(), [
		`server.errors: ${ended}`,
		`server.host: ${ended}`,
		`server.apply: ${ended}`,
		`server.host.root: ${ended}`,
	]);
});
for (const which of ["first", "second", "third"]) {
	/** A button where every case puts it. */
	const button = () => {
		const made = document.body.appendChild(document.createElement("button"));
		made.style.cssText = "position: fixed; left: 230px; top: 270px; width: 40px; height: 40px";
		return made;
	};
	it(`green leaves the mouse on a button (${which})`, async () => {
		const page = await componentPage({ builtIns: [] });
		const made = button();
		await page.user.hover(made);
		assert.ok(made.matches(":hover"));
	});
	it(`green has no mouse on its own (${which})`, async () => {
		const made = button();
		for (let frames = 0; frames < 3; frames++) await new Promise((resolve) => requestAnimationFrame(resolve));
		assert.ok(!made.matches(":hover"));
	});
}

it("green gives a token out", takeToken);
it("green leaves work on the server", leaveWork);

it("green shows a dark phone", async () => {
	window.name = "changed";
	await componentPage({ builtIns: [], viewport: PHONE, colorScheme: "dark" });
	assert.ok(matchMedia("(prefers-color-scheme: dark)").matches && innerWidth === PHONE.width);
});
it("green starts light and wide", () => {
	assert.deepEqual(
		[innerWidth, matchMedia("(prefers-color-scheme: dark)").matches, window.name],
		[DESKTOP.width, false, ""],
	);
});

it("green changes the document", () => {
	document.title = "changed";
	document.body.append("changed");
	document.documentElement.dataset.changed = "";
	history.pushState(null, "", "/changed");
	(window as unknown as { changed: boolean }).changed = true;
	addEventListener("click", () => {
		throw new Error("heard in another case");
	});
});
it("green finds it new", async () => {
	document.body.click();
	const { changed } = window as unknown as { changed?: boolean };
	assert.deepEqual([document.title, document.body.innerText, changed], ["Component tests", "", undefined]);
	assert.equal(document.documentElement.dataset.changed, undefined);
	await componentPage({ builtIns: [] });
	assert.equal(navigation.entries().length, 1);
});

it("green leaves what an origin stores", async () => {
	await componentPage({ builtIns: [], address: "/inner/view" });
	// biome-ignore lint/suspicious/noDocumentCookie: the plain cookies a view may leave
	document.cookie = "left=1; path=/";
	// biome-ignore lint/suspicious/noDocumentCookie: as above, one of a path (the page was loaded below it)
	document.cookie = "leftBelow=1; path=/_pi-roam";
	assert.deepEqual(document.cookie.split("; ").sort(), ["left=1", "leftBelow=1"]);
	await caches.open("left");
	localStorage.setItem("left", "1");
	await new Promise<void>((resolve) => {
		const opening = indexedDB.open("left");
		opening.onsuccess = () => {
			opening.result.close();
			resolve();
		};
	});
});
it("green finds none of it", async () => {
	await componentPage({ builtIns: [], address: "/inner/view" });
	assert.deepEqual(
		[
			document.cookie,
			await caches.keys(),
			Object.keys(localStorage).filter((key) => key !== "top level").length,
			(await indexedDB.databases()).length,
		],
		["", [], 0, 0],
	);
});

it("green leaves files on the server", async () => {
	console.log(`left on ${await leaveFiles()}`);
});
it("green gets another server", async () => {
	console.log(`left on ${await port()}`);
});

it("red by an error of the server", async () => {
	await serverError();
});
it("green after it", () => {});

const clock = { now: () => 1 };
it("green mocks a method as node:test does", (t) => {
	const mocked = t.mock.method(clock, "now", () => 2);
	assert.deepEqual([clock.now(), mocked.mock.calls.length], [2, 1]);
	assert.equal(mocked(), 2, "the mock itself is answered");
	t.mock.restoreAll();
	assert.equal(clock.now(), 1);
	const spied = t.mock.method(clock, "now");
	assert.deepEqual([clock.now(), spied.mock.callCount()], [1, 1]);
	spied.mock.restore();
	class Fake {
		readonly made = "by the fake";
	}
	t.mock.method(window, "ResizeObserver", Fake);
	const made: unknown = new ResizeObserver(() => {});
	assert.ok(made instanceof Fake && made.made === "by the fake");
	t.mock.method(clock, "now", () => 3);
	t.after(() => assert.equal(clock.now(), 3, "until the case ends"));
});

it("green has its own timers in a wait's callback", async () => {
	const own = window.setTimeout;
	const answered = await waitFor(() => {
		assert.equal(window.setTimeout, own);
		return new Promise((resolve) => setTimeout(resolve, 0, "yes"));
	});
	assert.equal(answered, "yes");
});

it("green presses keys by their code, and says a code it doesn't know", async () => {
	const page = await componentPage({ builtIns: [] });
	const pressed: string[] = [];
	const heard = (event: KeyboardEvent) =>
		pressed.push(`${event.ctrlKey ? "ctrl+" : ""}${event.key} ${event.code} ${event.keyCode}`);
	addEventListener("keydown", heard);
	const field = document.body.appendChild(document.createElement("input"));
	await page.user.click(field);
	await page.user.keyboard("[KeyA][Digit1][Period]{Control>}[Semicolon]{/Control}");
	removeEventListener("keydown", heard);
	assert.deepEqual(pressed, [
		"a KeyA 65",
		"1 Digit1 49",
		". Period 190",
		"ctrl+Control ControlLeft 17",
		"ctrl+; Semicolon 186",
	]);
	assert.equal(field.value, "a1.");
	await assert.rejects(page.user.keyboard("[Nowhere]"), /no key \[Nowhere\]/);
});

it("green has all its page asked for once loaded, what an answer asks for too", async () => {
	const page = await componentPage({ builtIns: ["preferences"] });
	const theme = await page.host.get(MyPreferences, { key: Theme.name }, context);
	const [first, second] = [page.calls.hold(MyPreferences, "set"), page.calls.hold(MyPreferences, "set")];
	const answered: string[] = [];
	const set = (value: string) => theme.set({ version: Theme.version, value }, context);
	void set("dark").then(() => {
		answered.push("first");
		void set("light").then(() => answered.push("second"));
	});
	const loaded = page.loaded().then(() => answered.push("loaded"));
	await first.made;
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.deepEqual(answered, []);
	first.release();
	await second.made;
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.deepEqual(answered, ["first"]);
	second.release();
	await loaded;
	assert.deepEqual(answered, ["first", "second", "loaded"]);
	theme.release();
});

it("green refuses the page's holds while it says so, and no other", async () => {
	const page = await componentPage({ builtIns: ["preferences"] });
	function Shown() {
		const held = useHeld(MyPreferences, { key: Theme.name }, NONE);
		const place = useWorkspace(page.team, NONE);
		return <p>{`${held.kind === "failed" ? held.error : held.kind} ${place.kind}`}</p>;
	}
	page.calls.refuseHolds(MyPreferences, "The preferences are down.");
	page.render(<Shown key="refused" />);
	await page.screen.findByText("The preferences are down. ready");
	page.calls.refuseHolds(MyPreferences, null);
	page.render(<Shown key="held" />);
	await page.screen.findByText("ready ready");
});

it("green holds a key, and presses the keypad's and a shifted one", async () => {
	const page = await componentPage({ builtIns: [] });
	const pressed: string[] = [];
	const heard = ({ type, key, code, repeat, location, ctrlKey }: KeyboardEvent) =>
		pressed.push(
			`${type === "keyup" ? "up " : ""}${ctrlKey ? "ctrl+" : ""}${key} ${code}${repeat ? " again" : ""}${location === 3 ? " keypad" : ""}`,
		);
	for (const type of ["keydown", "keyup"] as const) document.addEventListener(type, heard);
	const field = document.body.appendChild(document.createElement("input"));
	await page.user.click(field);
	await page.user.keyboard("{a>3/}");
	assert.deepEqual(pressed.splice(0), ["a KeyA", "a KeyA again", "a KeyA again", "up a KeyA"]);
	await page.user.keyboard("{b>}{/b}[NumpadAdd]{{[[/?");
	assert.deepEqual(
		pressed.splice(0).filter((each) => !each.startsWith("up ")),
		["b KeyB", "+ NumpadAdd keypad", "{ BracketLeft", "[ BracketLeft", "/ Slash", "? Slash"],
	);
	assert.equal(field.value, "aaab+{[/?");
	await page.user.keyboard("{Control>}{Shift>}+{/Shift}{/Control}");
	assert.ok(pressed.includes("ctrl++ Equal"), pressed.join(", "));
	field.value = "";
	await page.user.keyboard("{Shift>}ab[Minus]1{/Shift}c");
	assert.equal(field.value, "AB_!c");
	await page.user.keyboard("é🚀");
	assert.equal(field.value, "AB_!cé🚀");
	await assert.rejects(page.user.keyboard("{Nowhere}"), /no key \{Nowhere\}/);
});

it("green collects what nothing holds, and only that", async () => {
	const page = await componentPage({ builtIns: [] });
	const made = () => {
		const [kept, gone] = [document.createElement("p"), document.createElement("p")];
		return { kept, refs: [new WeakRef(kept), new WeakRef(gone)] };
	};
	const { kept, refs } = made();
	await page.collectGarbage();
	assert.deepEqual(
		refs.map((ref) => ref.deref() !== undefined),
		[true, false],
	);
	assert.equal(kept.tagName, "P");
});

/** What the server's config files say of the AGENTS.md files: who locks them. */
async function lockedBy(page: ComponentPage, wanted: string): Promise<void> {
	const policy = await page.host.get(FilePolicy, {}, context);
	const of = (kinds: readonly { readonly kind: string; readonly lock: { readonly by: string } | null }[]) =>
		kinds.find(({ kind }) => kind === AgentsFilesKind.name)?.lock?.by;
	await until(policy.kinds, (kinds) => of(kinds) === wanted, context);
	policy.release();
}
it("green has a device policy", async () => {
	const page = await componentPage({ builtIns: [] });
	await lockKind(AgentsFilesKind.name, { serverGlobal: false });
	await lockedBy(page, "admin");
});
it("green has none of the case before", async () => {
	const page = await componentPage({ builtIns: [] });
	const policy = await page.host.get(FilePolicy, {}, context);
	assert.deepEqual(policy.kinds.value, []);
	policy.release();
});

it("green turns the wheel over what scrolls under the mouse", async () => {
	const page = await componentPage({ builtIns: [] });
	const list = document.body.appendChild(document.createElement("div"));
	list.style.cssText = "position: relative; inset: 2000px 0; height: 100px; width: 100px; overflow: auto";
	list.appendChild(document.createElement("p")).style.height = "1000px";
	const trusted: boolean[] = [];
	list.addEventListener("wheel", (event) => trusted.push(event.isTrusted), { passive: true });
	await assert.rejects(page.user.mouse.move(list), /<div.* is not in view/);
	list.style.position = "fixed";
	list.style.inset = "0 auto auto 0";
	await page.user.mouse.move(list);
	await page.user.mouse.wheel(300);
	await waitFor(() => assert.equal(list.scrollTop, 300));
	assert.deepEqual(trusted, [true]);
});

it("green presses what slides in where it comes to rest", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	const slide = button.animate([{ transform: "translateX(600px)" }, { transform: "none" }], {
		duration: 400,
		easing: "steps(4)",
	});
	const pressed: string[] = [];
	button.addEventListener("click", () => pressed.push(slide.playState));
	await page.user.click(button);
	button.remove();
	assert.deepEqual(pressed, ["finished"]);
});
it("green clicks twice in one place as a double click, its second press counted", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	const heard: string[] = [];
	for (const type of ["mousedown", "click", "dblclick"] as const)
		button.addEventListener(type, ({ detail }) => heard.push(`${type} ${detail}`));
	await page.user.dblClick(button);
	button.remove();
	assert.deepEqual(heard, ["mousedown 1", "click 1", "mousedown 2", "click 2", "dblclick 2"]);
});
it("red by a double click whose second press lands elsewhere", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	button.addEventListener("click", () => button.remove(), { once: true });
	await page.user.dblClick(button);
});
it("red by a press that lands elsewhere", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	// Away as the press comes: at the first sign of the mouse.
	window.addEventListener("pointermove", () => button.style.setProperty("translate", "500px 300px"), { once: true });
	try {
		await page.user.click(button);
	} finally {
		button.remove();
	}
});
it("green says a release that lands elsewhere, the button gone from under the mouse; not one its press took away", async () => {
	const page = await componentPage({ builtIns: [] });
	const button = document.body.appendChild(document.createElement("button"));
	button.style.cssText = "position: fixed; inset: 0 auto auto 0";
	const slides = () => button.style.setProperty("translate", "500px 300px");
	window.addEventListener("pointerdown", slides, { once: true });
	await assert.rejects(page.user.click(button), /the release meant for <button.* landed on/);
	window.addEventListener("pointerdown", () => button.remove(), { once: true });
	await page.user.click(button);
});

/** A place's name once its hold is ready, else how it stands; and how many places are below it. */
function PlaceShown({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	return <p data-place={workspace}>{held.kind === "ready" ? held.held.data.info.name : held.kind}</p>;
}
function Below({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, CHILDREN);
	return <p data-below="">{held.kind === "ready" ? held.held.data.children.rows.length : held.kind}</p>;
}
const INFO = ["info"] as const;
const CHILDREN = ["children"] as const;
const shownAt = (workspace: WorkspaceId) => document.querySelector(`[data-place="${workspace}"]`)?.textContent;

it("green records a hold with its contract and params, and a follow of its id when a reader of more joins it", async () => {
	const page = await componentPage({ builtIns: [] });
	const { frames, team } = page;
	const holds = () => frames.holds().filter(({ params }) => params.includes(team));
	page.render(<PlaceShown workspace={team} />);
	await waitFor(() => assert.equal(shownAt(team), "Team"));
	assert.deepEqual(
		holds().map(({ contract }) => contract),
		["pi.things.workspace"],
	);
	const id = holds()[0]?.id;
	page.render(
		<>
			<PlaceShown workspace={team} />
			<Below workspace={team} />
		</>,
	);
	await waitFor(() => assert.equal(document.querySelector("[data-below]")?.textContent, "0"));
	assert.ok(
		frames.sent().some((frame) => frame.kind === "follow" && frame.id === id),
		"a follow of the place's hold",
	);
	assert.equal(holds().length, 1, "no second hold");
});

it("green holds back every frame from the first naming the gate's text on, and sends them in order, some or all", async () => {
	const page = await componentPage({ as: "owner", builtIns: [] });
	const { frames, team, pi } = page;
	frames.gate(team);
	page.render(
		<>
			<PlaceShown workspace={team} />
			<PlaceShown workspace={pi} />
		</>,
	);
	const held = () => frames.held().filter((frame) => frame.kind === "hold").length;
	await waitFor(() => assert.ok(held() >= 1));
	const [first] = frames.held();
	assert.ok(first?.kind === "hold" && first.params.includes(team), "the place's hold held back");
	assert.ok(!frames.holds().some(({ params }) => params.includes(team)), "not sent while held");
	assert.deepEqual([shownAt(team), shownAt(pi)], ["loading", "loading"]);
	const count = frames.held().length;
	frames.release(1);
	assert.equal(frames.held().length, count - 1, "one sent, the rest still held");
	frames.release();
	await waitFor(() => assert.deepEqual([shownAt(team), shownAt(pi)], ["Team", "Root"]));
	assert.deepEqual(frames.held(), [], "nothing held once released");
});

it("green counts a render once under StrictMode, a memo's under its key, also around another with a comparison", async () => {
	const page = await componentPage({ builtIns: [] });
	const steps: string[] = [];
	function Leaky() {
		steps.push("render");
		useEffect(() => {
			steps.push("effect");
			return () => void steps.push("cleanup");
		}, []);
		return <p>leaky</p>;
	}
	page.render(<Leaky />);
	await waitFor(() => assert.equal(steps.join(" "), "render render effect cleanup effect"));
	assert.deepEqual(page.rendered("Leaky"), [null], "one commit, one render counted");
	const own = () => true;
	const Compared = memo(function Compared() {
		return <p>compared</p>;
	}, own);
	const Around = memo(
		memo(function Around() {
			return <p>around</p>;
		}, own),
	);
	page.render([<Compared key="c" />, <Around key="a" />]);
	await page.screen.findByText("around");
	assert.deepEqual([page.rendered("Compared"), page.rendered("Around")], [["c"], ["a"]]);
});

it("green takes the browser's note of a size changed while sizes were told for no failure", async () => {
	const page = await componentPage({ builtIns: [] });
	page.render(<div data-sized="" style={{ width: 10, height: 10 }} />);
	const sized = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-sized]");
		assert.ok(found !== null);
		return found;
	});
	const noted = new Promise<string>((resolve) =>
		window.addEventListener("error", ({ message }) => resolve(message), { once: true }),
	);
	const observer = new ResizeObserver(() => {
		if (sized.offsetWidth < 13) sized.style.width = `${sized.offsetWidth + 1}px`;
	});
	observer.observe(sized);
	assert.match(await noted, /^ResizeObserver loop/);
	observer.disconnect();
});

it("green holds back what the server answered, not what was asked: it is done meanwhile, also where the answer is lost", async () => {
	const page = await componentPage({ as: "admin", builtIns: [] });
	const held = withTicks(await page.host.get(Workspace, { workspace: page.team }, context), "rename");
	assert.ok(held !== undefined);
	const nameNow = async () => (await page.things.workspace(page.team))?.name;
	const late = page.calls.holdAnswer(Workspace, "setName");
	let answered = false;
	const first = held.setName({ name: "Late" }, context).then(() => {
		answered = true;
	});
	assert.deepEqual((await late.made).args, [{ name: "Late" }]);
	await late.answered;
	assert.deepEqual([await nameNow(), answered], ["Late", false], "done, its answer on the way");
	late.release();
	await first;
	const lost = page.calls.holdAnswer(Workspace, "setName");
	const second = held.setName({ name: "Lost" }, context);
	await lost.answered;
	lost.refuse(new Error("the link went"));
	await assert.rejects(second, /the link went/);
	assert.equal(await nameNow(), "Lost");
});

it("green keeps a key held over a click, a hover and what is typed, until it is let go", async () => {
	const page = await componentPage({ builtIns: [] });
	const field = document.body.appendChild(document.createElement("input"));
	const heard: string[] = [];
	for (const type of ["click", "keydown"] as const)
		field.addEventListener(type, (event) => {
			const { shiftKey, ctrlKey } = event as MouseEvent & KeyboardEvent;
			heard.push(`${type}${shiftKey ? " shift" : ""}${ctrlKey ? " ctrl" : ""}`);
		});
	await page.user.keyboard("{Shift>}");
	await page.user.click(field);
	await page.user.keyboard("a{Control>}b{/Control}{/Shift}c");
	await page.user.click(field);
	const { value } = field;
	field.remove();
	assert.deepEqual(heard, [
		"click shift",
		"keydown shift",
		"keydown shift ctrl",
		"keydown shift ctrl",
		"keydown",
		"click",
	]);
	assert.equal(value, "Ac");
});
