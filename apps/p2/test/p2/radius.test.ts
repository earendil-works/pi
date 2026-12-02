import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { type TestContext, test } from "node:test";
import { BACKGROUND_CONTEXT, statusOf, whenLive } from "@p2/app/v1";
import { WebSocket, WebSocketServer } from "ws";
import { CHAT_PARTICIPANT, Chat } from "../../plugins/chat/contract.ts";
import { Devices } from "../../plugins/devices/contract.ts";
import { ProviderLogin } from "../../plugins/login/contract.ts";
import { currentShellPage, RadiusBrain, type RadiusStatus } from "../../plugins/radius/brain.ts";
import {
	encodeRelayHeader,
	RELAY_GUEST_HEADER,
	RELAY_ORIGIN_HEADER,
	RELAY_SECRET_HEADER,
	RELAY_SHELL_HEADER,
	RELAY_USER_HEADER,
	RelayAccess,
} from "../../plugins/radius/relay-access.ts";
import { radiusStatusText } from "../../plugins/radius/server.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import { GuestPresence, ShareInvite, Sharing } from "../../plugins/sharing/contract.ts";
import { Terminals } from "../../plugins/terminals/contract.ts";
import { radiusTransport } from "../../src/hosts/tui-radius.ts";
import { Access } from "../../src/runtime/access.ts";
import { readRadiusConfig, writeRadiusConfig } from "../../src/runtime/radius-config.ts";
import { ServerNameSettings } from "../../src/runtime/server-name.ts";
import { clientHost, expectChord, holdWith, http, localOwner, poll, until } from "./helpers.ts";
import { radiusFixture as fixture, OWNER, PUBLIC_ORIGIN } from "./radius-fixture.ts";

test(
	"Radius plugin admits its authenticated remote owner including provider login, without local cookies",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t);
		const id = f.open("/probe");
		const response = await f.radius.response(id);
		assert.equal(response.status, 200);
		const access = JSON.parse((await f.radius.body(id)).toString());
		assert.deepEqual(access.principal, { kind: "owner", access: "relay" });
		assert.deepEqual(access.origin, {
			origin: PUBLIC_ORIGIN,
			remote: true,
			port: f.server.port,
			relayShellOrigin: "https://radius.earendil.com",
		});
		// Only the Radius shell may frame the relayed UI (X-Frame-Options cannot name it, so it is left out).
		const header = (name: string) =>
			(response.headers as [string, string][]).find(([key]) => key.toLowerCase() === name)?.[1];
		assert.match(String(header("content-security-policy")), /frame-ancestors https:\/\/radius\.earendil\.com$/);
		assert.equal(header("x-frame-options"), undefined);
		assert.equal(
			(response.headers as [string, string][]).some(([name]) => name.toLowerCase() === "set-cookie"),
			false,
		);
		assert.equal(f.forwards.radiusOrigin, PUBLIC_ORIGIN);
		await poll(async () => (await readRadiusConfig(f.directory))?.publicOrigin === PUBLIC_ORIGIN);
		for (const rejected of [
			f.open("/probe", { anonymous: true }),
			f.open("/probe", { principal: { ...OWNER, id: "someone-else", organization_id: "org_2" } }),
			f.open("/probe", { principal: { ...OWNER, kind: "service_account", id: "sa_1" } }),
			f.open("/probe", { principal: { ...OWNER, id: "usr_2" }, forward: "abc" }),
			f.open("/probe", { kind: "stream" }),
		])
			await poll(() =>
				f.radius.controls.some(
					(message) => message.type === "connection_close" && message.connection_id === rejected,
				),
			);
		const marked = {
			[RELAY_SECRET_HEADER]: f.relay.secret,
			[RELAY_ORIGIN_HEADER]: PUBLIC_ORIGIN,
			[RELAY_SHELL_HEADER]: "https://radius.earendil.com",
			Origin: PUBLIC_ORIGIN,
		};
		const socket = new WebSocket(`ws://127.0.0.1:${f.server.port}/chord`, { headers: marked });
		const browser = clientHost(socket);
		t.after(() => browser.close(BACKGROUND_CONTEXT));
		await holdWith(browser, Access, {});
		const login = browser.hold(ProviderLogin, {}, BACKGROUND_CONTEXT);
		await whenLive(login);
		assert.equal(login.state.value.kind, "live");
		const devices = browser.hold(Devices, {}, BACKGROUND_CONTEXT);
		await expectChord(devices.token(BACKGROUND_CONTEXT), "forbidden");
		assert.equal((await http(f.server.port, "/owner-token", { headers: marked })).status, 403);
		// The shell frames the relayed UI (a cross-site iframe load): Radius authenticates it, not a browser cookie, so the
		// foreign-request rule leaves it the owner.
		const framed = await http(f.server.port, "/probe", {
			headers: {
				...marked,
				"Sec-Fetch-Site": "cross-site",
				"Sec-Fetch-Mode": "navigate",
				"Sec-Fetch-Dest": "iframe",
			},
		});
		assert.deepEqual(JSON.parse(framed.body).principal, { kind: "owner", access: "relay" });
		assert.equal(
			(await http(f.server.port, "/probe", { headers: { ...marked, Origin: "https://foreign.example" } })).status,
			403,
		);
		assert.equal(
			(await http(f.server.port, "/probe", { headers: { ...marked, [RELAY_SECRET_HEADER]: "forged" } })).status,
			403,
		);
		// Radius needs no local credential, and loopback alone is nobody.
		assert.equal((await http(f.server.port, "/probe")).status, 403);
		// A plugin's own WebSocket upgrade (a terminal's byte channel) admits the relayed owner too.
		const session = await (await holdWith(browser, Sessions, {}, ...SESSIONS_OWNER)).create(
			{ cwd: f.directory },
			BACKGROUND_CONTEXT,
		);
		const view = browser.hold(Terminals, { session: session.id, view: randomUUID() }, BACKGROUND_CONTEXT);
		const { token } = await view.channel({}, BACKGROUND_CONTEXT);
		const channel = (headers: Record<string, string>) =>
			new Promise<number>((resolve) => {
				const socket = new WebSocket(`ws://127.0.0.1:${f.server.port}/terminal?${new URLSearchParams({ token })}`, {
					headers,
				});
				socket.on("open", () => {
					socket.terminate();
					resolve(101);
				});
				socket.on("unexpected-response", (_request, response) => {
					response.resume();
					resolve(response.statusCode ?? 0);
				});
				socket.on("error", () => {});
			});
		assert.equal(await channel({}), 403, "not without Radius or a local credential");
		assert.equal(await channel(marked), 101);
		view.release();
	},
);

test("Radius-relayed artifact previews may sit below the Radius shell's frame", { timeout: 30_000 }, async (t) => {
	const f = await fixture(t);
	const owner = clientHost(await localOwner(f.server));
	t.after(() => owner.close(BACKGROUND_CONTEXT));
	const session = (
		await (await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER)).create({ cwd: f.directory }, BACKGROUND_CONTEXT)
	).id;
	const chat = await holdWith(owner, Chat, { session, conversation: 1 }, ...CHAT_PARTICIPANT);
	await chat.send({ text: "artifact", requestId: "artifact" }, BACKGROUND_CONTEXT);
	await until(chat.view, (view) =>
		(view?.entries ?? []).some((entry) =>
			(entry.model ?? []).some((message) => message.role === "toolResult" && message.toolName === "codemode"),
		),
	);
	chat.release();
	// The relayed app is framed by the shell, and `frame-ancestors` checks every ancestor: `'self'` alone showed
	// Chrome's blocked-frame page instead of every inline preview.
	const id = f.open(`/artifact-frame?${new URLSearchParams({ session, id: "demo", version: "1" })}`);
	const response = await f.radius.response(id);
	assert.equal(response.status, 200);
	const csp = (response.headers as [string, string][]).find(
		([key]) => key.toLowerCase() === "content-security-policy",
	);
	assert.match(String(csp?.[1]), /; frame-ancestors 'self' https:\/\/radius\.earendil\.com$/);
});

test(
	"a relayed session file opens in a tab of its own, but no other site's page reads it",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t);
		const owner = clientHost(await localOwner(f.server));
		t.after(() => owner.close(BACKGROUND_CONTEXT));
		const session = (
			await (await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER)).create({ cwd: f.directory }, BACKGROUND_CONTEXT)
		).id;
		await writeFile(join(f.directory, "note.txt"), "hello");
		const path = `/workspace-file?${new URLSearchParams({ session, conversation: "1", path: "note.txt" })}`;
		const status = async (headers: [string, string][]) =>
			(
				await f.radius.response(
					f.open(path, { headers: [["x-radius-shell-origin", "https://radius.earendil.com"], ...headers] }),
				)
			).status;
		// Opened in a new tab without the tab's Radius cookie, the request passes Radius sign-in and comes back cross-site.
		const tab: [string, string][] = [
			["sec-fetch-site", "cross-site"],
			["sec-fetch-mode", "navigate"],
		];
		assert.equal(await status([...tab, ["sec-fetch-dest", "document"]]), 200);
		assert.equal(await status([...tab, ["sec-fetch-dest", "iframe"]]), 403, "another site's frame");
		assert.equal(
			await status([
				["sec-fetch-site", "cross-site"],
				["sec-fetch-mode", "no-cors"],
				["sec-fetch-dest", "image"],
			]),
			403,
			"another site's subresource",
		);
		assert.equal(
			await status([
				["sec-fetch-site", "same-origin"],
				["sec-fetch-mode", "no-cors"],
				["sec-fetch-dest", "image"],
			]),
			200,
		);
	},
);

test("the relayed app page names the Radius shell that frames it", { timeout: 60_000 }, async (t) => {
	const f = await fixture(t, undefined, {}, { web: true });
	const id = f.open("/s/0b0e6f1c-1d2e-4f00-9a7a-3c1e2f1a0b0c");
	assert.equal((await f.radius.response(id)).status, 200);
	const html = (await f.radius.body(id)).toString();
	// The shell bridge (src/web/shell-bridge.ts) posts only to this origin.
	assert.match(html, /<meta name="p2-shell-origin" content="https:\/\/radius\.earendil\.com" \/>/);
});

test("a shell page saved before the shell's URLs dropped /brains is read in the current form", () => {
	const server = randomUUID();
	assert.equal(
		currentShellPage(`https://radius.earendil.com/pi/brains/org_1/${server}`),
		`https://radius.earendil.com/pi/org_1/${server}`,
	);
	assert.equal(
		currentShellPage(`https://radius.earendil.com/pi/org_1/${server}`),
		`https://radius.earendil.com/pi/org_1/${server}`,
	);
});

test("Radius admits people sessions are shared with by email, across organizations", { timeout: 30_000 }, async (t) => {
	const f = await fixture(t);
	// The owner's relayed request names the shell, so people get links into it.
	assert.equal((await f.radius.response(f.open("/probe"))).status, 200);
	const config = await readRadiusConfig(f.directory);
	assert(config);
	const owner = clientHost(await localOwner(f.server));
	t.after(() => owner.close(BACKGROUND_CONTEXT));
	const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
	const first = await sessions.create({ cwd: f.directory, title: "First" }, BACKGROUND_CONTEXT);
	const second = await sessions.create({ cwd: f.directory, title: "Second" }, BACKGROUND_CONTEXT);
	const sharing = owner.hold(Sharing, { session: first.id }, BACKGROUND_CONTEXT);
	await whenLive(sharing);
	await poll(() => f.radius.shares.length > 0);
	assert.deepEqual(f.radius.shares.at(-1), [], "the brain reports its shares when it connects");
	await sharing.share({ email: " Ann.Example@GoogleMail.com ", mode: "view" }, BACKGROUND_CONTEXT);
	const people = await until(sharing.people, (value) => value?.length === 1);
	assert.deepEqual(
		people?.map(({ name, mode }) => ({ name, mode })),
		[{ name: "Ann.Example@GoogleMail.com", mode: "view" }],
		"people are listed as the owner wrote them",
	);
	assert.equal(
		await until(sharing.peopleUrl, Boolean),
		`https://radius.earendil.com/pi/org_1/${config.serverId}/s/${first.id}`,
	);
	await poll(() => f.radius.shares.at(-1)?.[0] === "annexample@gmail.com", 10_000, "Radius learns the email");
	const secondSharing = owner.hold(Sharing, { session: second.id }, BACKGROUND_CONTEXT);
	await secondSharing.share({ email: "annexample@gmail.com", mode: "full" }, BACKGROUND_CONTEXT);

	// Radius admits Ann, of another organization, with her verified email; the brain decides what she sees.
	const ann = { id: "usr_2", email: "annexample@gmail.com" };
	assert.equal(
		(await f.radius.response(f.open("/probe", { principal: { ...OWNER, ...ann, organization_id: "org_9" } }))).status,
		403,
		"admitted, but not the owner",
	);
	const withoutEmail = f.open("/probe", { principal: { ...OWNER, id: "usr_3" } });
	await poll(() =>
		f.radius.controls.some(
			(message) => message.type === "connection_close" && message.connection_id === withoutEmail,
		),
	);
	const as = (user: { id: string; email: string }) => ({
		[RELAY_SECRET_HEADER]: f.relay.secret,
		[RELAY_ORIGIN_HEADER]: PUBLIC_ORIGIN,
		[RELAY_SHELL_HEADER]: "https://radius.earendil.com",
		[RELAY_USER_HEADER]: encodeRelayHeader(user),
		Origin: PUBLIC_ORIGIN,
	});
	const socket = new WebSocket(`ws://127.0.0.1:${f.server.port}/chord`, { headers: as(ann) });
	const browser = clientHost(socket);
	t.after(() => browser.close(BACKGROUND_CONTEXT));
	const access = await holdWith(browser, Access, {}, "grant");
	const grant = await until(access.grant, Boolean);
	assert.deepEqual(grant?.sessions, { [first.id]: "view", [second.id]: "full" });
	assert.equal(grant?.session, second.id, "she lands in the session shared last");
	assert.equal(grant?.email, "annexample@gmail.com");
	const listed = await until(
		(await holdWith(browser, Sessions, {}, "sessions")).sessions,
		(value) => value?.length === 2,
	);
	assert.deepEqual(listed?.map((session) => session.id).sort(), [first.id, second.id].sort());
	await assert.rejects(whenLive(browser.hold(Sharing, { session: first.id }, BACKGROUND_CONTEXT)), /owner-only/);
	// Links are for browsers on this device or a tunnel; Radius users have no cookie to join with.
	await sharing.link({ mode: "view" }, BACKGROUND_CONTEXT);
	const token = (await until(sharing.links, (links) => links?.length === 1))?.[0]?.token ?? "";
	assert.equal((await http(f.server.port, `/join/${token}`, { headers: as(ann) })).status, 403);
	const stranger = await http(f.server.port, "/", { headers: as({ id: "usr_4", email: "bob@example.com" }) });
	assert.equal(stranger.status, 403);
	assert.match(stranger.body, /Nothing on this brain is shared with you/);

	// Removing her from one session ends her old principal; the brain keeps reporting her while one remains.
	await sharing.remove({ guestId: grant?.id ?? "" }, BACKGROUND_CONTEXT);
	await poll(() => socket.readyState === WebSocket.CLOSED, 10_000, "her old principal ended");
	assert.deepEqual(await until(sharing.people, (people) => people?.length === 0), []);
	await secondSharing.remove({ guestId: grant?.id ?? "" }, BACKGROUND_CONTEXT);
	await poll(() => f.radius.shares.at(-1)?.length === 0, 10_000, "Radius forgets her");
});

test(
	"Radius admits link holders through invites while the brain renews their admissions",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t);
		const owner = clientHost(await localOwner(f.server));
		t.after(() => owner.close(BACKGROUND_CONTEXT));
		const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
		const session = await sessions.create({ cwd: f.directory, title: "Shared" }, BACKGROUND_CONTEXT);
		const invites = owner.hold(ShareInvite, { session: session.id }, BACKGROUND_CONTEXT);
		await whenLive(invites);
		assert.equal(await until(invites.invites, (value) => value !== undefined), false);
		const before = await invites.invite({ mode: "view", validFor: 3600 }, BACKGROUND_CONTEXT);
		assert.equal(before.expiresAt, null, "before the brain knows its Radius origin, the link itself");
		assert.match(before.url, /^http:\/\/127\.0\.0\.1:\d+\/join\//);
		// Once the brain knows its Radius origin (the owner opened it there), a copied link is an invite.
		assert.equal((await f.radius.response(f.open("/probe"))).status, 200);
		await poll(async () => (await readRadiusConfig(f.directory))?.publicOrigin === PUBLIC_ORIGIN);
		assert.equal(await until(invites.invites, Boolean), true, "the owner now picks how long it is valid");
		const link = await invites.invite({ mode: "view", validFor: 86_400 }, BACKGROUND_CONTEXT);
		assert.equal(link.url, `${PUBLIC_ORIGIN}/__join#token-${f.radius.invites.length}`);
		assert.equal(link.expiresAt, Date.parse("2030-01-01T00:15:00.000Z"));
		const linkId = f.radius.invites.at(-1)?.ref ?? "";
		assert.deepEqual(f.radius.invites.at(-1), { ref: linkId, path: "/join/radius", ttl_seconds: 86_400 });
		const sharing = owner.hold(Sharing, { session: session.id }, BACKGROUND_CONTEXT);
		assert.equal((await until(sharing.links, (links) => links?.length === 1))?.[0]?.mode, "view");

		// The brain passes the guest Radius admitted on, on its UI only.
		const admission = randomUUID();
		const guest = { kind: "guest" as const, id: admission, invite: linkId };
		assert.deepEqual(
			JSON.parse((await f.radius.body(f.open("/probe", { principal: guest }))).toString()).origin.relayGuest,
			{ admission, invite: linkId },
		);
		for (const rejected of [
			f.open("/probe", { principal: guest, forward: "abc" }),
			f.open("/probe", { principal: { kind: "guest", id: admission } }),
		])
			await poll(() =>
				f.radius.controls.some(
					(message) => message.type === "connection_close" && message.connection_id === rejected,
				),
			);

		const as = (value: { admission: string; invite: string }, extra: Record<string, string> = {}) => ({
			[RELAY_SECRET_HEADER]: f.relay.secret,
			[RELAY_ORIGIN_HEADER]: PUBLIC_ORIGIN,
			[RELAY_SHELL_HEADER]: "https://radius.earendil.com",
			[RELAY_GUEST_HEADER]: encodeRelayHeader(value),
			Origin: PUBLIC_ORIGIN,
			...extra,
		});
		const headers = as({ admission, invite: linkId });
		assert.equal((await http(f.server.port, "/", { headers })).status, 403, "not before joining");
		const page = await http(f.server.port, "/join/radius", { headers });
		assert.equal(page.status, 200);
		assert.match(page.body, /Shared/);
		const joined = await http(f.server.port, "/join", {
			method: "POST",
			headers: { ...headers, "Content-Type": "application/json" },
			body: JSON.stringify({ token: "radius", name: "Gus" }),
		});
		assert.equal(joined.status, 200);
		assert.deepEqual(JSON.parse(joined.body), { session: session.id });
		assert.equal(joined.headers["set-cookie"], undefined, "Radius admits the guest, not a cookie");
		// Both a user and a guest, or a guest of another admission, is nobody.
		assert.equal(
			(
				await http(f.server.port, "/probe", {
					headers: as(
						{ admission, invite: linkId },
						{ [RELAY_USER_HEADER]: encodeRelayHeader({ id: "u", email: "e@x.io" }) },
					),
				})
			).status,
			403,
		);
		assert.equal(
			(await http(f.server.port, "/", { headers: as({ admission: randomUUID(), invite: linkId }) })).status,
			403,
		);

		const socket = new WebSocket(`ws://127.0.0.1:${f.server.port}/chord`, { headers });
		const browser = clientHost(socket);
		t.after(() => browser.close(BACKGROUND_CONTEXT));
		const access = await holdWith(browser, Access, {}, "grant");
		const grant = await until(access.grant, Boolean);
		assert.equal(grant?.id, admission);
		assert.equal(grant?.name, "Gus");
		assert.deepEqual(grant?.sessions, { [session.id]: "view" });
		// While the guest's page is open, the brain renews the admission.
		const presence = browser.hold(GuestPresence, {}, BACKGROUND_CONTEXT);
		await whenLive(presence);
		await poll(() => f.radius.renewals.at(-1)?.includes(admission) === true, 10_000, "the brain renews the guest");
		assert.deepEqual(
			(await until(sharing.guests, (guests) => guests?.length === 1))?.map(({ id, name }) => ({ id, name })),
			[{ id: admission, name: "Gus" }],
		);

		// Resetting the link ends the guest's access at once, whatever Radius still admits, and withdraws its invites.
		await sharing.link({ mode: "view", reset: true }, BACKGROUND_CONTEXT);
		assert.deepEqual(f.radius.withdrawals, [linkId]);
		await poll(() => socket.readyState === WebSocket.CLOSED, 10_000, "the guest's old principal ended");
		assert.equal((await http(f.server.port, "/join/radius", { headers })).status, 410);
	},
);

test(
	"Radius HTTP bodies follow credit in both directions; uplink congestion loses no data",
	{ timeout: 45_000 },
	async (t) => {
		const content = randomBytes(8 * 1024 * 1024);
		const f = await fixture(t, content);
		const id = f.open("/body");
		assert.equal((await f.radius.response(id)).status, 200);
		const received = () =>
			f.radius.frames.filter((frame) => frame.id === id).reduce((sum, frame) => sum + frame.payload.length, 0);
		await poll(() => received() === 64 * 1024);
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(received(), 64 * 1024);
		f.radius.send({ version: 2, type: "credit", connection_id: id, bytes: 64 * 1024 });
		await poll(() => received() === 128 * 1024);
		f.radius.send({ version: 2, type: "credit", connection_id: id, bytes: content.length });
		assert.deepEqual(await f.radius.body(id), content);
		const upload = f.open("/echo", { method: "POST" });
		f.radius.sendData(upload, Buffer.from("hello "));
		f.radius.sendData(upload, Buffer.from("relay"));
		f.radius.sendData(upload, Buffer.alloc(0), 3);
		assert.equal((await f.radius.response(upload)).status, 200);
		assert.equal((await f.radius.body(upload)).toString(), "hello relay");
		assert.equal(
			f.radius.controls
				.filter((message) => message.type === "credit" && message.connection_id === upload)
				.reduce((sum, message) => sum + Number(message.bytes), 0),
			11,
		);
		f.radius.reading(false);
		const congested = f.open("/body", { window: content.length * 2 });
		await new Promise((resolve) => setTimeout(resolve, 700));
		f.radius.reading(true);
		assert.deepEqual(await f.radius.body(congested), content);
	},
);

test(
	"Radius forwards relay HTTP/WebSockets, rewrite origins/redirects and refuse private anonymous requests",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t);
		const seen: IncomingHttpHeaders[] = [];
		let servicePort = 0;
		const service = createServer((request, response) => {
			seen.push(request.headers);
			if (request.url === "/login") {
				response.writeHead(302, { location: `http://localhost:${servicePort}/home?x=1` });
				response.end();
			} else {
				response.writeHead(200);
				response.end(`service ${request.url}`);
			}
		});
		const sockets = new WebSocketServer({ server: service });
		sockets.on("connection", (socket, request) => {
			seen.push(request.headers);
			socket.on("message", (data) => socket.send(`echo ${String(data)}`));
		});
		await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
		const address = service.address();
		assert(address && typeof address !== "string");
		servicePort = address.port;
		t.after(async () => {
			for (const socket of sockets.clients) socket.terminate();
			await new Promise<void>((resolve) => service.close(() => resolve()));
		});
		const web = await f.forwards.add(servicePort, "web", [f.server.port]);
		const origin = `https://fwd--0123456789abcdef0123456789abcdef--${web.id}.rdtun.com`;
		const hello = f.open("/hello", {
			forward: web.id,
			headers: [
				["origin", origin],
				["cookie", "app=1"],
				["x-radius-shell-origin", "https://radius.earendil.com"],
				[RELAY_SECRET_HEADER.toUpperCase(), "forged"],
			],
		});
		assert.equal((await f.radius.response(hello)).status, 200);
		assert.equal((await f.radius.body(hello)).toString(), "service /hello");
		assert.equal(seen.at(-1)?.host, `localhost:${servicePort}`);
		assert.equal(seen.at(-1)?.origin, `http://localhost:${servicePort}`);
		assert.equal(seen.at(-1)?.["x-forwarded-host"], new URL(origin).host);
		assert.equal(seen.at(-1)?.["x-forwarded-proto"], "https");
		assert.equal(seen.at(-1)?.cookie, "app=1");
		assert.equal(seen.at(-1)?.[RELAY_SECRET_HEADER], undefined);
		assert.equal(seen.at(-1)?.["x-radius-shell-origin"], undefined);
		const redirect = await f.radius.response(f.open("/login", { forward: web.id }));
		assert.deepEqual(
			(redirect.headers as [string, string][]).find(([name]) => name.toLowerCase() === "location"),
			["location", `${origin}/home?x=1`],
		);
		assert.equal((await f.radius.response(f.open("/", { forward: "unknown" }))).status, 404);
		assert.equal((await f.radius.response(f.open("/", { forward: web.id, anonymous: true }))).status, 404);
		await f.forwards.setPublic(web.id, true);
		assert.equal((await f.radius.response(f.open("/", { forward: web.id, anonymous: true }))).status, 200);
		await f.forwards.setPublic(web.id, false);
		assert.equal((await f.radius.response(f.open("/", { forward: web.id, anonymous: true }))).status, 404);
		const closed = await f.forwards.add(1, "closed", []);
		const unavailable = f.open("/", { forward: closed.id });
		assert.equal((await f.radius.response(unavailable)).status, 502);
		assert.match((await f.radius.body(unavailable)).toString(), /Nothing is listening/);
		const ws = f.open("/socket", { forward: web.id, kind: "ws" });
		await poll(() => sockets.clients.size === 1);
		assert.equal(seen.at(-1)?.origin, `http://localhost:${servicePort}`);
		f.radius.sendData(ws, Buffer.from("ping"), 2);
		await poll(() => f.radius.frames.some((frame) => frame.id === ws && frame.payload.toString() === "echo ping"));
		assert.equal(f.forwards.radiusOrigin, null);
		await f.radius.response(f.open("/probe"));
		assert.equal(f.forwards.radiusOrigin, PUBLIC_ORIGIN);
	},
);

/** A WebSocket service on a free port that echoes text and answers `flood <bytes>` with that much binary output. */
async function echoService(t: TestContext) {
	const service = createServer();
	const sockets = new WebSocketServer({ server: service });
	sockets.on("connection", (socket) =>
		socket.on("message", (data, binary) => {
			const text = String(data);
			if (!binary && text.startsWith("flood ")) {
				const chunk = randomBytes(64 * 1024);
				for (let sent = 0; sent < Number(text.slice(6)); sent += chunk.length) socket.send(chunk);
			} else socket.send(`echo ${text}`);
		}),
	);
	await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
	const address = service.address();
	assert(address && typeof address !== "string");
	t.after(async () => {
		for (const socket of sockets.clients) socket.terminate();
		await new Promise<void>((resolve) => service.close(() => resolve()));
	});
	return address.port;
}

test("Radius v5 gives each WebSocket channel its own socket to the relay", { timeout: 30_000 }, async (t) => {
	const f = await fixture(t, undefined, { channels: true });
	const id = f.open("/chord", { kind: "ws" });
	const channel = await f.radius.channel(id);
	const browser = clientHost(channel);
	t.after(() => browser.close(BACKGROUND_CONTEXT));
	const owner = await holdWith(browser, Access, {});
	// Nothing of the channel crossed the host socket.
	assert.equal(f.radius.frames.filter((frame) => frame.id === id).length, 0);
	// HTTP stays on the host socket.
	const http = f.open("/probe");
	assert.equal((await f.radius.response(http)).status, 200);
	// Closing the relay's end closes the loopback socket, and the brain forgets the channel.
	channel.close(4000);
	await poll(() => statusOf(owner) !== "live");
});

test(
	"Radius v5: a channel whose reader stalls holds back only itself, and loses nothing",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t, undefined, { channels: true });
		const port = await echoService(t);
		const web = await f.forwards.add(port, "web", [f.server.port]);
		const bulkId = f.open("/bulk", { forward: web.id, kind: "ws" });
		const echoId = f.open("/echo", { forward: web.id, kind: "ws" });
		const bulk = await f.radius.channel(bulkId);
		const echo = await f.radius.channel(echoId);
		let received = 0;
		bulk.on("message", (data: Buffer) => {
			received += data.length;
		});
		const flood = 16 * 1024 * 1024;
		bulk.pause();
		bulk.send(`flood ${flood}`);
		await new Promise((resolve) => setTimeout(resolve, 300));
		// The stalled channel's output waits in TCP buffers; the other channel answers at once.
		const latencies: number[] = [];
		for (let i = 0; i < 5; i++) {
			const at = performance.now();
			const answer = new Promise<string>((resolve) => echo.once("message", (data) => resolve(String(data))));
			echo.send(`ping ${i}`);
			assert.equal(await answer, `echo ping ${i}`);
			latencies.push(performance.now() - at);
		}
		assert.ok(Math.max(...latencies) < 100, `echo latencies ${latencies.map((ms) => ms.toFixed(1)).join(", ")}`);
		bulk.resume();
		await poll(() => received === flood, 20_000);
	},
);

test(
	"Radius v5 refuses a channel on the host socket when its own socket cannot connect",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t, undefined, { channels: true, rejectChannels: true });
		const id = f.open("/chord", { kind: "ws" });
		await poll(() =>
			f.radius.controls.some(
				(message) => message.type === "connection_close" && message.connection_id === id && message.code === 1011,
			),
		);
	},
);

test(
	"Radius client channels: the owner's TUI launcher reaches the server, one Radius connection per request",
	{ timeout: 30_000 },
	async (t) => {
		const content = randomBytes(3 * 1024 * 1024);
		const f = await fixture(t, content, { channels: true });
		const transport = radiusTransport(
			{ gateway: f.radius.gateway, access: async () => "fixture-token" },
			randomUUID(),
		);
		const signal = AbortSignal.timeout(20_000);
		const probe = await transport.request("/probe", { signal });
		assert.equal(probe.status, 200);
		// The owner by Radius alone, framed by no shell; until a browser opened the brain, its origin is a placeholder.
		const access = (await probe.json()) as { principal: unknown; origin: unknown };
		assert.deepEqual(access.principal, { kind: "owner", access: "relay" });
		assert.deepEqual(access.origin, { origin: "https://radius.invalid", remote: true, port: f.server.port });
		assert.equal(transport.origin, "https://radius.invalid");
		// Bodies larger than one message, both ways; a request body may stream.
		assert(Buffer.from(await (await transport.request("/body", { signal })).arrayBuffer()).equals(content));
		const upload = randomBytes(1024 * 1024);
		const echo = await transport.request("/echo", {
			method: "POST",
			body: (async function* () {
				yield upload.subarray(0, 1000);
				yield upload.subarray(1000);
			})(),
			signal,
		});
		assert(Buffer.from(await echo.arrayBuffer()).equals(upload));
		// Only the device itself mints owner links.
		assert.equal((await transport.request("/owner-token", { signal })).status, 403);
		// Once the owner opened the brain in a browser, clients get its Radius origin.
		assert.equal((await f.radius.response(f.open("/probe"))).status, 200);
		await (await transport.request("/probe", { signal })).arrayBuffer();
		assert.equal(transport.origin, PUBLIC_ORIGIN);
	},
);

test(
	"Radius client channels admit only the owner, and only through channel sockets",
	{ timeout: 30_000 },
	async (t) => {
		const f = await fixture(t, undefined, { channels: true });
		const stranger = radiusTransport(
			{ gateway: f.radius.gateway, access: async () => "stranger-token" },
			randomUUID(),
		);
		assert.equal((await stranger.request("/probe", { signal: AbortSignal.timeout(10_000) })).status, 403);
		const refused = await new Promise<number>((resolve) =>
			stranger.socket("/chord", { open: () => {}, message: () => {}, refused: resolve, close: () => {} }),
		);
		assert.equal(refused, 403);
		// A request that is not one is refused on the channel.
		const id = randomUUID();
		f.radius.send({ version: 2, type: "connection_open", connection_id: id, kind: "ws", principal: OWNER });
		const channel = await f.radius.channel(id);
		const closed = new Promise<number>((resolve) => channel.once("close", resolve));
		channel.send(JSON.stringify({ type: "http", method: "GET", path: "//elsewhere.example/", headers: {} }));
		assert.equal(await closed, 1008);
		// Relays before channel sockets do not carry them.
		const old = await fixture(t);
		const oldId = randomUUID();
		old.radius.send({ version: 2, type: "connection_open", connection_id: oldId, kind: "ws", principal: OWNER });
		await poll(() =>
			old.radius.controls.some(
				(message) =>
					message.type === "connection_close" && message.connection_id === oldId && message.code === 1008,
			),
		);
	},
);

/**
 * A relay whose network can fail: `silent` drops everything in both directions without closing (as a lost network
 * does), `stallHandshakes` leaves upgrade requests unanswered, `drop()` closes the host socket. `occupied` answers
 * upgrades with 409 as while another host is connected, and `replace()` closes the host as a relay does when another
 * brain with the same server ID takes over. `urls` records every upgrade request, `renames` every name the brain sent
 * with `PUT /v1/servers/<id>/name`, which answers `renameStatus`. The brain starts under `name`.
 */
async function flakyRelay(t: TestContext, name?: string) {
	const sockets = new WebSocketServer({ noServer: true, handleProtocols: () => "pi-server.host.v4" });
	const server = createServer((request, response) => {
		if (request.method === "PUT" && /^\/v1\/servers\/[^/]+\/name$/.test(request.url ?? "")) {
			let body = "";
			request.on("data", (chunk: Buffer) => {
				body += chunk.toString("utf8");
			});
			request.on("end", () => {
				state.renames.push((JSON.parse(body) as { name: string }).name);
				response.writeHead(state.renameStatus);
				response.end();
			});
			return;
		}
		response.writeHead(request.url === "/v1/context" ? 200 : 404, { "content-type": "application/json" });
		response.end(
			JSON.stringify({
				actor: { principal_id: OWNER.id, principal_kind: OWNER.kind },
				organization: { id: OWNER.organization_id },
			}),
		);
	});
	const state = {
		silent: false,
		stallHandshakes: false,
		occupied: false,
		connections: 0,
		pings: 0,
		stalled: 0,
		urls: [] as string[],
		renames: [] as string[],
		renameStatus: 204,
	};
	let host: WebSocket | undefined;
	const stalled: Duplex[] = [];
	server.on("upgrade", (request, socket, head) => {
		state.urls.push(request.url ?? "");
		if (state.occupied) {
			const body = JSON.stringify({ error: "A server host is already connected" });
			socket.end(
				`HTTP/1.1 409 Conflict\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
			);
			return;
		}
		if (state.stallHandshakes) {
			state.stalled++;
			stalled.push(socket);
			return;
		}
		sockets.handleUpgrade(request, socket, head, (connection) => {
			state.connections++;
			host = connection;
			connection.on("message", (data: Buffer, binary) => {
				if (state.silent || binary) return;
				if ((JSON.parse(data.toString("utf8")) as { type: string }).type !== "ping") return;
				state.pings++;
				connection.send(JSON.stringify({ version: 2, type: "pong" }));
			});
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	assert(address && typeof address !== "string");
	const directory = await mkdtemp(join(tmpdir(), "p2-radius-flaky-"));
	await writeRadiusConfig(directory, {
		gateway: `http://127.0.0.1:${address.port}`,
		serverId: randomUUID(),
		credential: {
			type: "oauth",
			access: "fixture-token",
			refresh: "fixture-refresh",
			expires: Date.now() + 3_600_000,
		},
	});
	const statuses: RadiusStatus[] = [];
	const brain = new RadiusBrain({
		directory,
		port: () => 1,
		relay: new RelayAccess(),
		...(name === undefined ? {} : { name }),
		onStatus: (status) => statuses.push(status),
		// The silence timeout leaves ample margin for event-loop stalls on a loaded machine.
		timing: { heartbeatIdleMs: 250, heartbeatTimeoutMs: 2_000, handshakeTimeoutMs: 300 },
	});
	t.after(async () => {
		brain.close();
		for (const client of sockets.clients) client.terminate();
		for (const socket of stalled) socket.destroy();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await rm(directory, { recursive: true, force: true });
	});
	return {
		state,
		statuses,
		brain,
		directory,
		drop: () => host?.close(1001),
		replace: () => host?.close(1012, "Server host replaced"),
	};
}

const connectedCount = (statuses: RadiusStatus[]) => statuses.filter((status) => status.status === "connected").length;

test("Radius brain pings a quiet relay and reconnects when the network goes silent", { timeout: 20_000 }, async (t) => {
	const f = await flakyRelay(t);
	f.brain.start();
	await poll(() => connectedCount(f.statuses) === 1);
	// Answered pings keep the connection well past the silence timeout.
	await new Promise((resolve) => setTimeout(resolve, 3_000));
	assert.ok(f.state.pings >= 3, `pings: ${f.state.pings}`);
	assert.equal(f.state.connections, 1);
	assert.equal(connectedCount(f.statuses), 1);
	// A lost network: no close, just no traffic. The brain gives up on the socket and connects again.
	f.state.silent = true;
	await poll(() => f.statuses.some((status) => status.status === "retrying"));
	assert.match(String(f.statuses.find((status) => status.status === "retrying")?.error), /no message from Radius/);
	f.state.silent = false;
	await poll(() => connectedCount(f.statuses) === 2);
	assert.equal(f.state.connections, 2);
});

test("Radius brain reconnects after the relay drops it or a handshake hangs", { timeout: 20_000 }, async (t) => {
	const f = await flakyRelay(t);
	f.state.stallHandshakes = true;
	f.brain.start();
	await poll(() => f.state.stalled >= 1);
	await poll(() => f.statuses.some((status) => status.status === "retrying"));
	f.state.stallHandshakes = false;
	await poll(() => connectedCount(f.statuses) === 1);
	f.drop();
	await poll(() => connectedCount(f.statuses) === 2);
	assert.equal(f.state.connections, 2);
});

test(
	"Radius brain replaces its lost host socket, and yields to another brain that replaced it",
	{ timeout: 20_000 },
	async (t) => {
		const f = await flakyRelay(t);
		const replaces = () => f.state.urls.map((url) => new URL(url, "http://relay").searchParams.get("replace"));
		f.brain.start();
		await poll(() => connectedCount(f.statuses) === 1);
		assert.deepEqual(replaces(), ["1"]);
		// Another brain with this server ID took over. This one waits, without replacing, until the relay is free again.
		f.state.occupied = true;
		f.replace();
		const errors = () => f.statuses.flatMap((status) => (status.status === "retrying" ? [status.error] : []));
		await poll(() => errors().length >= 3);
		assert.ok(
			replaces()
				.slice(1)
				.every((replace) => replace === null),
		);
		assert.match(errors()[0], /another p2/);
		assert.ok(
			errors()
				.slice(1)
				.every((error) => error.startsWith("409: ")),
		);
		f.state.occupied = false;
		await poll(() => connectedCount(f.statuses) === 2);
		// Once connected, a later loss reconnects by replacing again.
		const before = f.state.urls.length;
		f.drop();
		await poll(() => connectedCount(f.statuses) === 3);
		assert.deepEqual(replaces().slice(before), ["1"]);
	},
);

test(
	"Radius brain keeps replacing against a relay that ignores replace and answers 409",
	{ timeout: 20_000 },
	async (t) => {
		const f = await flakyRelay(t);
		const replaces = () => f.state.urls.map((url) => new URL(url, "http://relay").searchParams.get("replace"));
		f.state.occupied = true;
		f.brain.start();
		await poll(() => f.state.urls.length >= 2);
		// The old host is still held: a plain conflict, not another brain, so the brain neither yields nor says it does.
		assert.deepEqual(replaces(), ["1", "1"]);
		assert.ok(f.statuses.some((status) => status.status === "retrying"));
		assert.ok(f.statuses.every((status) => status.status !== "retrying" || /^409: /.test(status.error)));
		f.state.occupied = false;
		await poll(() => connectedCount(f.statuses) === 1);
	},
);

test(
	"Radius brain connects under the server's name and sends a rename at once, without reconnecting",
	{ timeout: 20_000 },
	async (t) => {
		const f = await flakyRelay(t, "Studio");
		const names = () => f.state.urls.map((url) => new URL(url, "http://relay").searchParams.get("name"));
		f.brain.start();
		await poll(() => connectedCount(f.statuses) === 1);
		assert.deepEqual(names(), ["Studio"]);
		assert.equal(f.statuses.findLast((status) => status.status === "connected")?.name, "Studio");
		// Radius has the name the connect carried: nothing to send.
		f.brain.rename("Studio");
		f.brain.rename("Lab");
		await poll(() => f.state.renames.length === 1);
		assert.deepEqual(f.state.renames, ["Lab"]);
		assert.equal(f.state.connections, 1);
		// A relay without the endpoint gets the name with the next connect.
		f.state.renameStatus = 404;
		f.brain.rename("Attic");
		await poll(() => f.state.renames.length === 2);
		f.drop();
		await poll(() => connectedCount(f.statuses) === 2);
		assert.equal(names().at(-1), "Attic");
		// A rename while offline goes with the next connect, without a request of its own.
		f.state.silent = true;
		await poll(() => f.statuses.at(-1)?.status === "retrying");
		f.brain.rename("Cellar");
		f.state.silent = false;
		await poll(() => connectedCount(f.statuses) === 3);
		assert.equal(names().at(-1), "Cellar");
		assert.equal(f.state.renames.length, 2);
	},
);

test("The owner's rename of the server reaches Radius while connected", { timeout: 30_000 }, async (t) => {
	const f = await fixture(t);
	const names = await holdWith(clientHost(await localOwner(f.server)), ServerNameSettings, {});
	await names.rename({ name: "Studio" }, BACKGROUND_CONTEXT);
	await poll(() => f.radius.names.at(-1) === "Studio", 10_000, "Radius learns the name");
	await names.rename({ name: null }, BACKGROUND_CONTEXT);
	const device = names.device.value;
	if (device !== null) await poll(() => f.radius.names.at(-1) === device, 10_000, "Radius learns the device's name");
});

test("Radius brain without a name connects without one, and sends its first name once connected", async (t) => {
	const f = await flakyRelay(t);
	f.brain.start();
	await poll(() => connectedCount(f.statuses) === 1);
	assert.equal(new URL(f.state.urls[0] ?? "", "http://relay").searchParams.has("name"), false);
	f.brain.rename("Studio");
	await poll(() => f.state.renames.length === 1);
	assert.deepEqual(f.state.renames, ["Studio"]);
});

test("Radius status lines as Pi Mobile logs them, retries with their error", () => {
	assert.equal(
		radiusStatusText({ status: "connected", serverId: "brain-1", organizationId: "org", name: "Studio" }),
		'connected as brain "Studio" (brain-1)',
	);
	assert.equal(
		radiusStatusText({ status: "connected", serverId: "brain-1", organizationId: "org" }),
		"connected as brain brain-1",
	);
	assert.equal(radiusStatusText({ status: "retrying", error: "offline" }), "not connected (offline)");
	assert.equal(radiusStatusText({ status: "connecting" }), "");
	assert.equal(radiusStatusText({ status: "signed_out" }), "");
});
