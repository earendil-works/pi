// The base's host-name rule (`hostNameOf`, `/v1`): what is typed as a host name, made the one a browser sends in `Host`
// through the URL parser, one rule for the public address's field and tools and the command's `--public-host`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hostNameOf } from "@earendil-works/pi-roam/v1";

describe("a host name as a browser sends it (`hostNameOf`)", () => {
	it("is the URL parser's: lowercase, in punycode, its port without leading zeros or https's own", () => {
		const made: readonly (readonly [string, string])[] = [
			["P4.Example.com", "p4.example.com"],
			["münchen.example", "xn--mnchen-3ya.example"],
			["pi.example.com:08443", "pi.example.com:8443"],
			["p4.example.com.:0443", "p4.example.com"],
			["pi.local:8443", "pi.local:8443"],
			["  pi.example.com  ", "pi.example.com"],
		];
		for (const [typed, host] of made) assert.equal(hostNameOf(typed), host, typed);
	});

	it("cuts a URL to its host", () => {
		assert.equal(hostNameOf("https://P4.example.com:443/x?y#z"), "p4.example.com");
		assert.equal(hostNameOf("https://pi.example.com:8443/"), "pi.example.com:8443");
		assert.equal(hostNameOf("pi.example.com/x"), "pi.example.com");
	});

	it("is none for what names no host name: a sign-in before it, a port past 65535, IPv6, what the parser refuses", () => {
		for (const typed of [
			"",
			"  ",
			"a@b",
			"user:secret@pi.example.com",
			"pi.example.com:99999",
			"[::1]",
			"pi_x.com",
			"a b",
		])
			assert.equal(hostNameOf(typed), undefined, typed);
	});
});
