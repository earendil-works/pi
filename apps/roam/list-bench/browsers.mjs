// The two engines on slayer: Playwright's own Chromium and its WPE WebKit 27.2 (webkit-on-slayer.md).

import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const WK = "/home/badlogic/scratch/wk-libs";
const playwright = createRequire(import.meta.url)(`${WK}/pw/package`);

export async function browser(which) {
	if (which === "webkit") {
		const root = `${WK}/root/usr`;
		Object.assign(process.env, {
			__EGL_VENDOR_LIBRARY_FILENAMES: `${root}/share/glvnd/egl_vendor.d/50_mesa.json`,
			LIBGL_DRIVERS_PATH: `${root}/lib/x86_64-linux-gnu/dri`,
			LIBGL_ALWAYS_SOFTWARE: "1",
			GALLIUM_DRIVER: "llvmpipe",
			EGL_PLATFORM: "surfaceless",
		});
		const b = await playwright.webkit.launch({ executablePath: `${WK}/wpe/MiniBrowser` });
		// Pi Roam knows WebKit by a font only Apple's has.
		const open = b.newPage.bind(b);
		b.newPage = async (options) => {
			const page = await open(options);
			await page.addInitScript(() => {
				const own = CSS.supports.bind(CSS);
				CSS.supports = (a, v) => (v === "-apple-system-body" ? true : v === undefined ? own(a) : own(a, v));
			});
			return page;
		};
		return b;
	}
	const cache = join(homedir(), ".cache/ms-playwright");
	const folder = readdirSync(cache).find((name) => name.startsWith("chromium-"));
	return playwright.chromium.launch({ executablePath: join(cache, folder, "chrome-linux64/chrome") });
}
