// How Pi goes onto a device by what its browser says of itself (`this-device.ts`, `deviceWay`): pure.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type DeviceWay, deviceWay } from "../this-device.ts";

const WEBKIT = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0";

/** Each browser: its name, what it says, how many fingers its screen takes, the way. */
const BROWSERS: readonly (readonly [string, string, number, DeviceWay | undefined])[] = [
	[
		"Safari on an iPhone",
		`(iPhone; CPU iPhone OS 26_5 like Mac OS X) ${WEBKIT} Version/26.5 Mobile/15E148 Safari/604.1`,
		5,
		"iphone",
	],
	[
		"Chrome on an iPhone",
		`(iPhone; CPU iPhone OS 26_5 like Mac OS X) ${WEBKIT} CriOS/149.0 Mobile/15E148 Safari/604.1`,
		5,
		"iphone",
	],
	["Safari on an iPad", `(Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} Version/26.5 Safari/605.1.15`, 5, "iphone"],
	["Safari on a Mac", `(Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} Version/26.5 Safari/605.1.15`, 0, undefined],
	["Chrome on Android", `(Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`, 5, "android"],
	["Firefox on Android", "(Android 16; Mobile; rv:149.0) Gecko/149.0 Firefox/149.0", 5, "android"],
	["Chrome on a Mac", `(Macintosh; Intel Mac OS X 10_15_7) ${CHROME} Safari/537.36`, 0, "chrome"],
	["Chrome on a laptop with a touch screen", `(Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36`, 10, "chrome"],
	["Edge on Windows", `(Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 Edg/149.0.0.0`, 0, "edge"],
	["Opera on Windows", `(Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 OPR/120.0.0.0`, 0, undefined],
	["Firefox on Linux", "(X11; Linux x86_64; rv:149.0) Gecko/20100101 Firefox/149.0", 0, undefined],
];

for (const [name, userAgent, maxTouchPoints, way] of BROWSERS)
	it(`${name}: ${way}`, () =>
		assert.equal(deviceWay({ userAgent: `Mozilla/5.0 ${userAgent}`, maxTouchPoints, platform: "" }), way));

it("Chrome on Android with Desktop site on, by its platform alone: android", () => {
	const userAgent = `Mozilla/5.0 (X11; Linux x86_64) ${CHROME} Safari/537.36`;
	assert.equal(deviceWay({ userAgent, maxTouchPoints: 5, platform: "Linux armv81" }), "android");
	assert.equal(deviceWay({ userAgent, maxTouchPoints: 5, platform: "Linux x86_64" }), "chrome");
});
