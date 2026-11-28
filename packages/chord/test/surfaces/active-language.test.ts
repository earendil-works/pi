// Tests of the active language of a client (decision "Messages and languages in the app kit" (3)): a client follows
// the `Translations` registry, its principal's `LocaleChoice` and the device's languages; the host keeps the language
// as page state, set again only when the locale or the catalogs change; reports are passed on once each.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	createHost,
	defineFacet,
	defineMessages,
	followActiveLanguage,
	hostKind,
	hostLanguage,
	type Language,
	LocaleChoice,
	local,
	localeChoiceFacet,
	type MessagesReport,
	memoryLinkPair,
	openStore,
	sqliteBackend,
	type Translation,
	Translations,
	translationsFacet,
} from "../../src/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";

type TestPrincipal = { readonly kind: "server" } | { readonly kind: "user"; readonly id: string };

const notes = defineMessages("notes", {
	en: { newNote: "New note", empty: "No notes" },
	de: { newNote: "Neue Notiz", empty: "Keine Notizen" },
});

/** A server with locale choices, and a client of `ada` whose plugins contribute the notes catalogs and `fr`, connected. */
async function setup() {
	const { client, connect, close } = await offline();
	connect();
	return { client, close };
}

/** As `setup`, but the client connects at `connect`. */
async function offline() {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const server = createHost<TestPrincipal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		store,
		onError: () => {},
	});
	await server.load([{ name: "chord.locale.choice", facet: localeChoiceFacet<TestPrincipal>() }], context);
	const client = createHost<TestPrincipal>({ onError: () => {} });
	await client.load(
		[
			{ name: "chord.translations", facet: translationsFacet<TestPrincipal>() },
			{
				name: "@test/notes",
				facet: defineFacet<TestPrincipal>((_host, self) => self.contribute(Translations, notes.translations)),
			},
			{
				name: "@test/french",
				facet: defineFacet<TestPrincipal>((_host, self) =>
					self.contribute(Translations, [
						{ namespace: "notes", locale: "fr", messages: { newNote: "Nouvelle note" } },
					]),
				),
			},
		],
		context,
	);
	const connect = (): void => {
		const [mine, theirs] = memoryLinkPair();
		server.accept(theirs, { principal: { kind: "user", id: "ada" } }, context);
		client.connect(mine, { principal: { kind: "server" } }, context);
	};
	const close = async () => {
		await client.close(context);
		await server.close(context);
		await store.close(context);
	};
	return { server, client, connect, close };
}

/** An object contributing a catalog it changes. */
const Switching = local("test.switching", { version: 1, params: {}, members: {} });

/** Waits until `check` holds. */
async function until(check: () => boolean): Promise<void> {
	for (let index = 0; index < 200 && !check(); index++) await new Promise((resolve) => setTimeout(resolve, 5));
	expect(check()).toBe(true);
}

describe("following the active language", () => {
	it("follows the device's languages, the principal's pick and the catalogs, kept as the host's page state", async () => {
		const { client, close } = await setup();
		const seen: Language[] = [];
		expect(hostLanguage(client).read()).toBeUndefined();
		const follower = await followActiveLanguage(
			client,
			["de-AT", "en"],
			(language) => seen.push(language),
			() => {},
			context,
		);
		expect(seen.at(-1)?.locale).toBe("de");
		expect(hostLanguage(client).read()).toBe(seen.at(-1));
		expect(notes.in(hostLanguage(client).read())("newNote")).toBe("Neue Notiz");
		const choice = await client.get(LocaleChoice, {}, context);
		await choice.choose("fr", context);
		await until(() => seen.at(-1)?.locale === "fr");
		follower.setDevice(["en"]);
		expect(seen.at(-1)?.locale).toBe("fr");
		await choice.choose(null, context);
		await until(() => seen.at(-1)?.locale === "en");
		const count = seen.length;
		follower.setDevice(["en-GB"]);
		expect(seen.length).toBe(count);
		follower.stop();
		choice.release();
		await close();
	});

	it("applies the principal's pick made before the follower starts", async () => {
		const { client, close } = await setup();
		const choice = await client.get(LocaleChoice, {}, context);
		await choice.choose("fr", context);
		const seen: Language[] = [];
		const follower = await followActiveLanguage(
			client,
			["de-AT", "en"],
			(language) => seen.push(language),
			() => {},
			context,
		);
		await until(() => seen.at(-1)?.locale === "fr");
		expect(hostLanguage(client).read()?.locale).toBe("fr");
		follower.stop();
		choice.release();
		await close();
	});

	it("takes a registry change its writer makes while it starts", async () => {
		let set: ((value: readonly Translation[]) => void) | undefined;
		const client = createHost<TestPrincipal>({ onError: () => {} });
		await client.load(
			[
				{ name: "chord.translations", facet: translationsFacet<TestPrincipal>() },
				{
					name: "@test/switching",
					facet: defineFacet<TestPrincipal>((host, self) => {
						self.contribute(Translations, notes.translations);
						host.serve(Switching, (_params, own) => {
							const contributed = own.writable<readonly Translation[]>([]);
							set = (value) => contributed.set(value);
							own.contribute(Translations, contributed);
							return {};
						});
					}),
				},
			],
			context,
		);
		await client.get(Switching, {}, context);
		const seen: string[] = [];
		const follower = await followActiveLanguage(
			client,
			["fr", "de"],
			(language) => {
				seen.push(language.locale);
				// Synchronously, from the write of the registry's first value: after the follower started its watch, before the
				// watch's first delivery.
				if (language.locale === "de")
					set?.([{ namespace: "notes", locale: "fr", messages: { newNote: "Nouvelle note" } }]);
			},
			() => {},
			context,
		);
		await until(() => seen.at(-1) === "fr");
		follower.stop();
		await client.close(context);
	});

	it("rejects with the error of a writer that throws while it starts, and writes nothing after", async () => {
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const plugins = (locale: string) => [
			{ name: "chord.translations", facet: translationsFacet<TestPrincipal>() },
			{
				name: "@test/catalog",
				facet: defineFacet<TestPrincipal>((_host, self) =>
					self.contribute(Translations, [{ namespace: "notes", locale, messages: { newNote: locale } }]),
				),
			},
		];
		await client.load(plugins("de"), context);
		const error = new Error("the writer failed");
		const seen: string[] = [];
		await expect(
			followActiveLanguage(
				client,
				["fr", "de"],
				(language) => {
					seen.push(language.locale);
					if (language.locale === "de") throw error;
				},
				() => {},
				context,
			),
		).rejects.toBe(error);
		expect(seen).toEqual(["en", "de"]);
		// The caller has no follower to stop: the registry change after the rejection reaches nobody.
		await client.reload(plugins("fr"), context);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(seen).toEqual(["en", "de"]);
		await client.close(context);
	});

	it("writes nothing after stop, wherever the stop falls while the pick is fetched", async () => {
		const late: string[] = [];
		for (let turns = 0; turns < 64; turns++) {
			const { server, client, connect, close } = await offline();
			await server.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("fr", ctx), context, {
				principal: { kind: "user", id: "ada" },
			});
			let stopped = false;
			const follower = await followActiveLanguage(
				client,
				["de"],
				(language) => {
					if (stopped) late.push(`${turns}: ${language.locale}`);
				},
				() => {},
				context,
			);
			connect();
			for (let turn = 0; turn < turns; turn++) await Promise.resolve();
			stopped = true;
			follower.stop();
			await new Promise((resolve) => setTimeout(resolve, 0));
			await close();
		}
		expect(late).toEqual([]);
	});

	it("passes each distinct report on once", async () => {
		const { client, close } = await setup();
		const reports: MessagesReport[] = [];
		const follower = await followActiveLanguage(
			client,
			["fr"],
			() => {},
			(report) => reports.push(report),
			context,
		);
		const t = notes.in(hostLanguage(client).read());
		expect([t("empty"), t("empty"), t("newNote")]).toEqual(["No notes", "No notes", "Nouvelle note"]);
		expect(reports).toEqual([{ kind: "fallback", namespace: "notes", locale: "fr", key: "empty", used: undefined }]);
		follower.stop();
		await close();
	});
});
