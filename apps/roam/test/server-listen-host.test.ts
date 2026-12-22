// Where the server listens, the server options `host` and `publicHosts` (`src/server.ts`): on loopback alone by
// default; on `0.0.0.0` it is reached on the machine's other addresses too, where only an allowed host name is admitted
// (a start's `publicHosts` among them, forwarded headers and all, its WebSocket upgrade too) and a loopback `Host`, the
// address itself or a name nobody allowed never is, while loopback answers as before; the server says where it listens.
// The requests on another address need one: a machine with loopback alone skips those assertions only.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OTHER_ADDRESS, starting, statusAt } from "./support.ts";

const other = OTHER_ADDRESS;

/** The status of a WebSocket upgrade of `/chord` sent to `address`:`port` with `Host: host` and `Origin: origin`. */
function upgradeStatus(address: string, port: number, host: string, origin: string): Promise<string> {
	const headers = {
		connection: "Upgrade",
		upgrade: "websocket",
		"sec-websocket-version": "13",
		"sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
		origin,
	};
	return statusAt(address, port, host, { headers, path: "/chord" });
}

describe("Where the server listens (the server options `host` and `publicHosts`)", () => {
	it("is loopback alone by default", async (t) => {
		const { started } = await starting(t, [], {}, undefined, 0, { publicHosts: ["pi.example.com"] });
		const { port, host } = await started;
		assert.equal(host, "127.0.0.1");
		assert.equal(await statusAt("127.0.0.1", port, `localhost:${port}`), "200", "loopback answers");
		assert.equal(await statusAt("127.0.0.1", port, "pi.example.com"), "200", "the start's host name is admitted");
		if (other === undefined) return;
		assert.equal(await statusAt(other, port, "pi.example.com"), "ECONNREFUSED", "another address is not listened on");
	});

	it("on 0.0.0.0 admits only allowed host names on another address, and loopback as before", async (t) => {
		const { started } = await starting(t, [], {}, undefined, 0, {
			host: "0.0.0.0",
			publicHosts: ["pi.example.com"],
		});
		const { port, host } = await started;
		assert.equal(host, "0.0.0.0", "it listens on every interface");
		assert.equal(await statusAt("127.0.0.1", port, `localhost:${port}`), "200", "loopback answers as before");
		assert.equal(await statusAt("127.0.0.1", port, "other.example"), "403", "a name nobody allowed, on loopback too");
		if (other === undefined) return;
		assert.equal(await statusAt(other, port, "pi.example.com"), "200", "the start's host name is admitted");
		const forwarded = { "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" };
		const proxied = await statusAt(other, port, "pi.example.com", { headers: forwarded });
		assert.equal(proxied, "200", "as a proxy forwards it");
		assert.equal(await statusAt(other, port, `localhost:${port}`), "403", "a loopback name is never local there");
		assert.equal(await statusAt(other, port, `127.0.0.1:${port}`), "403", "nor a loopback address");
		assert.equal(await statusAt(other, port, `${other}:${port}`), "403", "nor the address itself");
		assert.equal(await statusAt(other, port, "other.example"), "403", "nor a name nobody allowed");
		// The links endpoint: admitted as https at the start's host name (no token: 401), refused for a loopback name.
		const https = "https://pi.example.com";
		assert.equal(await upgradeStatus(other, port, "pi.example.com", https), "401", "the upgrade is admitted");
		assert.equal(await upgradeStatus(other, port, "pi.example.com", "http://pi.example.com"), "403", "not as http");
		const local = `localhost:${port}`;
		assert.equal(await upgradeStatus(other, port, local, `http://${local}`), "403", "nor as local");
	});
});
