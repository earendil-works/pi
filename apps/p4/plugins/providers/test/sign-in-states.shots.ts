// Shots of every sign-in state on a phone (not a test of record: the builder's look at them), over the flows probe's
// scripted flow in place of GitHub Copilot's.

import { it } from "node:test";
import { pageWorld } from "../../things/test/page-world.ts";

const KIND = "p4.providers.github-copilot";
const DIR = "/tmp/rework/rail-simple/shots/signin/";

for (const width of [360, 400]) {
	it(`sign-in states at ${width}px`, async () => {
		const w = await pageWorld({
			viewport: { width, height: 800, phone: true },
			plugins: ["test/plugins/things-probe", "test/plugins/flows-probe"],
		});
		const b = w.page.browser;
		const shot = async (name: string) => {
			await new Promise((r) => setTimeout(r, 400));
			await b.screenshot(`${DIR}${name}-${width}.png`);
			const over = await b.evaluate(
				"document.querySelector('[data-things-make-step]').scrollWidth > document.querySelector('[data-things-make-step]').clientWidth || document.documentElement.scrollWidth > innerWidth",
			);
			console.log(name, width, "overflow:", over);
		};
		const pick = async (method: string) => {
			await w.probe("add");
			await w.shows("[data-things-add-thing]");
			await b.type("[data-things-add-query]", "copilot");
			await w.shows(`[data-things-make="${KIND}"]`);
			await b.click(`[data-things-make="${KIND}"]`);
			await w.shows(`[data-providers-method-item="${method}"]`);
			await b.click(`[data-providers-method-item="${method}"]`);
		};
		try {
			await pick("browser");
			await w.shows("[data-providers-prompt]");
			await shot("1-browser-question");
			await b.type("[data-providers-prompt]", "bad");
			await b.click("[data-providers-submit]");
			await w.shows("[data-providers-retry]");
			await shot("2-browser-error");
			await b.click("[data-providers-retry]");
			await w.shows("[data-providers-prompt]");
			await b.type("[data-providers-prompt]", "good");
			await b.click("[data-providers-submit]");
			await w.shows("[data-providers-done]");
			await shot("3-browser-done");
			await pick("device");
			await w.shows("[data-providers-device-code]");
			await shot("4-device-waiting");
			await pick("key");
			await w.shows(`[data-providers-prompt="secret"]`);
			await b.type("[data-providers-prompt]", "sk-test-1234567890");
			await shot("5-key-secret");
		} finally {
			await w.close();
		}
	});
}
