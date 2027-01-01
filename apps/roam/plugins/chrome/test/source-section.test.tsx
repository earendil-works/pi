// The plugin sources on the Plugins page (`source-section.tsx`, `plugins-page.tsx`, the plugin's view `plugin-view.tsx`)
// in a page of its own on the real server, the sources git repositories of the case's (`plugins-case.node.ts`): a plugin's row says
// its source's update; its view's Source section says the source, its version, where it is listed and the other plugins
// it holds, offers Update to what the check found (what it couldn't do a notice, staying after its offer went), and
// Remove (asking first, naming the plugins that stop) only for a source added here; removed from the view, the page goes
// back to the list, where the plugins needing the removed source's stay as a notice until dismissed; What's new says the
// version an update replaced and the CHANGELOG's entries above its heading (all of it, saying so, without one); a
// file's sources say where they are listed, with no Remove (the device policy's: `source-of-policy.test.tsx`); a source with no plugin to show it
// has a row of its own, its sheet offering Retry after a failure, Back closing it; what is asked differs from what runs
// says so; Update all shows while updates exist; Check for updates says its last run and runs one; Check automatically
// turns, and is read only while pi.json sets it.
// roam-test: server plugins/chrome/test/plugins-root.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { back, gone, here, present } from "../../../test/world-page.tsx";
import { callsOf, LIST, pluginNamed, pluginsApp, viewAt } from "./plugins-app.tsx";
import {
	applied,
	checksElsewhere,
	commitOf,
	folderOfFiles,
	folderTakenAway,
	gitGone,
	linksStuck,
	repository,
	repositoryGone,
	repositoryMoves,
	repositoryWaits,
	rootFiles,
	serverAnswers,
	sourceAdded,
	sourceFailed,
} from "./plugins-case.node.ts";
import { manifest, SERVER } from "./plugins-root-files.ts";
import { piJson } from "./policy-page.component.node.ts";

/** Quiz' manifest at `version`, in the repository's folder `quiz`. */
const quiz = (version = "1.2.0") => ({ "quiz/plugin.json": manifest("quiz", { version }) });

/** A repository of two plugins, acme.quiz and acme.stats. */
const QUIZ: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({ chord: { plugins: ["quiz", "stats"] } }),
	...quiz(),
	"quiz/server.ts": "SERVER",
	"stats/plugin.json": manifest("stats"),
	"stats/server.ts": "SERVER",
};

/** Quiz' view. */
const QUIZ_VIEW = viewAt(pluginNamed("acme.quiz"));

/** Waits until what `selector` finds says `words`. */
const says = (selector: string, words: string) =>
	waitFor(async () => {
		const said = (await present(selector)).textContent ?? "";
		assert.ok(said.includes(words), `${selector} says ${words}: ${said}`);
	});

/** The page at `address`, the case's repository added; it asks for updates once `moves` was committed to it. */
async function opened({
	address = QUIZ_VIEW,
	moves,
}: {
	readonly address?: string;
	readonly moves?: Readonly<Record<string, string>>;
} = {}): Promise<{ readonly page: ComponentPage; readonly source: string; readonly next: string }> {
	const source = await repository(QUIZ);
	await sourceAdded(source);
	const next = moves === undefined ? "" : await repositoryMoves(source, moves);
	const page = await pluginsApp({ address: LIST });
	await present("[data-chrome-plugins-check] button");
	if (moves !== undefined) {
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugins-check] button"));
		await present("[data-chrome-plugins-update-all]");
	}
	if (address === QUIZ_VIEW) {
		await page.loaded();
		const row = await waitFor(() => {
			const found = [...document.querySelectorAll("[data-chrome-plugin] , li")].find(
				(each) => each.tagName === "LI" && each.querySelector('[data-chrome-plugin$="/quiz"]') !== null,
			);
			assert.ok(found !== undefined, "quiz' row");
			return found;
		});
		// Its ⋯: the row's press turns its switch.
		await page.user.click(row.querySelector("a")!);
		await present("[data-chrome-source]");
	}
	return { page, source, next };
}

describe("the Plugins page's plugin sources", () => {
	it("says a plugin's update on its row, and its source, version, listing and other plugins in its section", async () => {
		const { page, source, next } = await opened({ moves: quiz("1.3.0"), address: LIST });
		await says('li:has([data-chrome-plugin$="/quiz"])', `Update available: ${next}`);
		await page.loaded();
		await page.user.click((await present('[data-chrome-plugin$="/quiz"]')).closest("li")!.querySelector("a")!);
		for (const said of [
			source,
			"Added here",
			"follows its source",
			"Also from this source: Stats",
			`Update available: ${next}`,
		])
			await says("[data-chrome-source]", said);
		await page.loaded();
		await page.user.click(await present('[data-chrome-source-act="update"]'));
		await gone('[data-chrome-source-act="update"]');
		assert.deepEqual(callsOf(page, "update"), [{ method: "update", args: { source } }]);
		await says("[data-chrome-source-label]", next);
		await says("[data-chrome-plugin-view]", "1.3.0");
	});

	it("shows what an update brings along and asks once for all of it; Back updates nothing", async () => {
		const votes = await repository({ "plugin.json": manifest("votes"), "server.ts": "SERVER" });
		const requiresFrom = { "acme.votes": { source: votes } };
		const { page, source, next } = await opened({
			moves: { "quiz/plugin.json": manifest("quiz", { version: "1.3.0", requires: ["acme.votes"], requiresFrom }) },
		});
		const press = async () => {
			await page.loaded();
			await page.user.click(await present('[data-chrome-source-act="update"]'));
			return await present(`[data-chrome-add-plugin-preview="${source}"]`);
		};
		const said = (await press()).textContent ?? "";
		for (const words of [
			"updated from",
			`to ${next}`,
			"Requires acme.votes (installed with it)",
			"Comes with it",
			votes,
		])
			assert.ok(said.includes(words), `${words}: ${said}`);
		await back();
		await gone("[data-chrome-add-plugin-preview]");
		assert.deepEqual(callsOf(page, "install"), []);
		await press();
		const go = await present("[data-chrome-add-plugin-install]");
		assert.equal(go.textContent, "Update");
		await page.user.click(go);
		await gone("[data-chrome-add-plugin-preview]");
		await says("[data-chrome-source-label]", next);
		await says("[data-chrome-plugin-view]", "1.3.0");
	});

	it("says where a missing requirement comes from in the plugin's view, and installs it from there", async () => {
		const votes = await repository({ "plugin.json": manifest("votes"), "server.ts": "SERVER" });
		await rootFiles({
			"charts/plugin.json": manifest("charts", {
				requires: ["acme.votes", "acme.nowhere"],
				requiresFrom: { "acme.votes": { source: votes } },
			}),
			"charts/server.ts": SERVER,
		});
		await applied();
		const page = await pluginsApp({ address: viewAt(pluginNamed("acme.charts")) });
		await says('[data-chrome-plugin-names="missing"]', votes);
		await says('[data-chrome-plugin-names="missing"]', "acme.nowhere");
		assert.equal(
			document.querySelectorAll("[data-chrome-plugin-install]").length,
			1,
			"no source: nothing to install",
		);
		await page.loaded();
		await page.user.click(await present('[data-chrome-plugin-install="acme.votes"]'));
		// Looked up at once, its text in the field.
		await present(`[data-chrome-add-plugin-preview="${votes}"]`);
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		await gone('[data-chrome-plugin-install="acme.votes"]');
		await says('[data-chrome-plugin-names="missing"]', "acme.nowhere");
	});

	it("names an installed plugin's source on its row in Yours, before its description", async () => {
		const { source } = await opened({ address: LIST });
		await says('li:has([data-chrome-plugin$="/quiz"])', `${source} · What quiz does`);
		assert.equal(
			(await present('[data-chrome-plugin$="/quiz"]')).closest<HTMLElement>("[data-chrome-plugins-group]")?.dataset
				.chromePluginsGroup,
			"yours",
		);
	});

	// Astra, ERNDL-1737 final review (10): the update's owed rollout was said under its button, gone with its offer.
	it("keeps what an update couldn't do as a notice once its offer went with the update", async () => {
		const { page } = await opened({ moves: { "quiz/server.ts": "nothing that builds ((" } });
		await page.loaded();
		await page.user.click(await present('[data-chrome-source-act="update"]'));
		await gone('[data-chrome-source-act="update"]');
		await says("[data-chrome-source-notice]", "server facet failed to build");
	});

	it("removes a source added here after asking, naming the plugins that stop; who needed them stays as a notice", async () => {
		const source = await repository(QUIZ);
		await sourceAdded(source);
		// Another of the owner's plugins needs Quiz.
		await rootFiles({
			"charts/plugin.json": manifest("charts", { requires: ["acme.quiz"] }),
			"charts/server.ts": SERVER,
		});
		await applied();
		const page = await pluginsApp({ address: QUIZ_VIEW });
		await present("[data-chrome-source]");
		await page.loaded();
		await page.user.click(await present('[data-chrome-source-act="remove"]'));
		const confirm = await present(`[data-chrome-source-remove-confirm="${source}"]`);
		assert.ok(confirm.textContent?.includes(`Remove ${source}?`), confirm.textContent ?? "");
		assert.match(
			confirm.textContent ?? "",
			/Its plugins stop \(Quiz and Stats\); their data stays\. acme\.charts needs acme\.quiz\./,
			"who needs it, before it goes",
		);
		await page.user.click(await present("[data-things-confirm-go]"));
		await waitFor(() => assert.equal(here(), LIST));
		assert.deepEqual(callsOf(page, "removeSource"), [{ method: "removeSource", args: { source } }]);
		await says("[data-chrome-source-notice]", "acme.charts needs acme.quiz");
		await gone('[data-chrome-plugin$="/quiz"]');
		await page.loaded();
		await page.user.click(await present("[data-chrome-source-notice-dismiss]"));
		await gone("[data-chrome-source-notice]");
	});

	it("says where a pi.json's sources are listed, pinned, and offers no Remove for them", async () => {
		const source = await repository(QUIZ);
		await sourceAdded(source);
		const file = await piJson(JSON.stringify({ plugins: { sources: [`${source}@${await commitOf(source)}`] } }));
		const page = await pluginsApp({ address: QUIZ_VIEW });
		await says("[data-chrome-source]", `Listed in ${file} · also added here`);
		await says("[data-chrome-source]", "pinned");
		await page.loaded();
		assert.ok(document.querySelector('[data-chrome-source-act="remove"]') === null, "the file's to edit");
	});

	it("shows a source with no plugin in a row of its own atop its group, its sheet offering Retry; Back closes it", async () => {
		// A folder that was added and is gone since, and a repository no one reaches.
		const missing = await folderOfFiles("mine", { "plugin.json": manifest("mine"), "server.ts": "SERVER" });
		await sourceAdded(missing);
		await folderTakenAway(missing);
		await applied();
		const away = await repository(QUIZ);
		await repositoryGone(away);
		await piJson(JSON.stringify({ plugins: { sources: [away] } }));
		const page = await pluginsApp();
		const failed = `[data-chrome-source-row="${away}"][data-chrome-source-row-state="failed"]`;
		await says(failed, `Couldn't install: ${away}: git ls-remote https://${away.slice("git:".length)} failed`);
		// Git and an owner's folder alike in Yours: the group their plugins will have.
		const groupOf = async (selector: string) =>
			(await present(selector)).closest<HTMLElement>("[data-chrome-plugins-group]")?.dataset.chromePluginsGroup;
		assert.equal(await groupOf(failed), "yours");
		assert.equal(await groupOf(`[data-chrome-source-row="dir:${missing}"]`), "yours");
		await page.loaded();
		const at = navigation.currentEntry!.index;
		await page.user.click(await present(failed));
		await present(`[data-chrome-source="${away}"]`);
		await page.loaded();
		await page.user.click(await present('[data-chrome-source-act="retry"]'));
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "retrySource"), [{ method: "retrySource", args: { source: away } }]),
		);
		await page.loaded();
		await back();
		await gone("[data-chrome-source]");
		assert.equal(navigation.currentEntry!.index, at);
		await sourceFailed(away, "git ls-remote");
	});

	for (const [what, changelog, shows] of [
		[
			"the CHANGELOG above its heading",
			"# Changelog\n\n## [1.3.0]\n\n- Votes are anonymous\n\n## [1.2.0]\n\n- First release\n",
			true,
		],
		[
			"all of it, saying so, where the CHANGELOG has no such heading",
			"# Changelog\n\n- Votes are anonymous\n",
			false,
		],
	] as const)
		it(`says what's new since the version an update replaced: ${what}`, async () => {
			const { page } = await opened({ moves: { ...quiz("1.3.0"), "quiz/CHANGELOG.md": changelog } });
			await page.loaded();
			await page.user.click(await present('[data-chrome-source-act="update"]'));
			const news = '[data-chrome-source-whats-new="1.2.0"]';
			await says(news, "Updated from 1.2.0");
			await says(news, "Votes are anonymous");
			await page.loaded();
			const text = (await present(news)).textContent ?? "";
			assert.ok(!text.includes("First release"), "only the entries above its heading");
			assert.equal(text.includes("Earlier versions aren't marked in its changelog."), !shows);
		});

	it("says what is asked for when it differs from what runs", async () => {
		const { page, source, next } = await opened({ moves: quiz("1.3.0") });
		const added = (await present("[data-chrome-source-label]")).textContent ?? "";
		const update = await present('[data-chrome-source-act="update"]');
		await page.loaded();
		await linksStuck();
		await page.user.click(update);
		// The newer version is fetched, and can't take the older one's place.
		await present(`[data-chrome-source="${source}"][data-chrome-source-state="pending"]`);
		const said = (await present("[data-chrome-source-wanted]")).textContent ?? "";
		const running = said.split("running ")[1] ?? "";
		assert.equal(said, `Requested ${next}, running ${running}`);
		assert.ok(running.length === 7 && added.endsWith(running), `${running} runs: ${added}`);
		await page.loaded();
	});

	it("offers Update all while updates exist, and says what it couldn't do", async () => {
		const { page, source } = await opened({ moves: quiz("1.3.0"), address: LIST });
		const all = "[data-chrome-plugins-update-all]";
		assert.equal((await present(all)).textContent, "Update all (1)");
		await repositoryGone(source);
		await page.loaded();
		await page.user.click(await present(all));
		await says("[data-chrome-source-notice]", `${source}: git`);
		assert.deepEqual(callsOf(page, "update"), [{ method: "update", args: {} }]);
		// The next check, which can't reach it either, offers no update.
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugins-check] button"));
		await gone(all);
		await page.loaded();
		await sourceFailed(source, "git clone of", "git ls-remote");
	});

	it("links git's own page where an update check finds no git", async () => {
		const { page } = await opened({});
		await gitGone();
		await page.loaded();
		await checksElsewhere();
		await says('[data-chrome-source-update="failed"]', "Couldn't check for updates: a plugin from a git repository");
		const link = await present('[data-chrome-source-update="failed"] [data-chrome-problem-link]');
		assert.match(link.getAttribute("href") ?? "", /^https:\/\/git-scm\.com\/install\/(mac|linux)$/);
	});

	it("keeps a failed check above the automatic switch and clears it on retry", async () => {
		const page = await pluginsApp();
		page.calls.refuse(ControlPlugins, "checkUpdates", new Error("offline"));
		const button = await present("[data-chrome-plugins-check] button");
		await page.loaded();
		await page.user.click(button);
		const error = await present("[data-chrome-plugins-sources] [data-error-line]");
		assert.ok(error.nextElementSibling?.querySelector("[data-chrome-plugins-automatic]"));
		await page.user.click(await present("[data-chrome-plugins-check] button"));
		await waitFor(() => assert.ok(!error.isConnected));
	});

	it("checks for updates by hand, says its last run, and turns the automatic checks unless pi.json sets them", async () => {
		const { page, source } = await opened({ address: LIST });
		const check = await present("[data-chrome-plugins-check]");
		assert.equal(check.tagName, "DIV", "the last check is a status, not a navigation target");
		const before = /Checked .*\d/.exec(check.textContent ?? "")?.[0];
		assert.ok(before !== undefined, `its last run: ${check.textContent}`);
		const button = await present("[data-chrome-plugins-check] button");
		assert.equal(button.textContent, "Check now");
		// A check another page of the owner's runs shows here.
		await repositoryWaits(source);
		await checksElsewhere();
		await says("[data-chrome-plugins-check]", "Checking…");
		assert.equal((await present("[data-chrome-plugins-check] button")).getAttribute("aria-busy"), "true");
		assert.ok(check.textContent?.includes(before), "the last result stays while checking");
		await serverAnswers();
		await waitFor(() => assert.ok(!(check.textContent ?? "").includes("Checking…")));
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugins-check] button"));
		await waitFor(() => assert.deepEqual(callsOf(page, "checkUpdates"), [{ method: "checkUpdates", args: {} }]));
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugins-automatic]"));
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "setAutomatic"), [{ method: "setAutomatic", args: { on: false } }]),
		);
		const file = await piJson(JSON.stringify({ plugins: { updateChecks: true } }));
		await says("[data-chrome-plugins-sources]", `Set in ${file}`);
		await present("[data-chrome-plugins-automatic][data-disabled]");
		await page.loaded();
		await sourceFailed(source, "git ls-remote");
	});
});
