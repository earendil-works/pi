import { afterEach, describe, expect, it, vi } from "vitest";
import { matildaOAuth } from "../src/auth/oauth/matilda.ts";
import type { AuthEvent } from "../src/auth/types.ts";
import { InMemoryCredentialStore } from "../src/auth/credential-store.ts";
import { createModels } from "../src/models.ts";
import { matildaProvider } from "../src/providers/matilda.ts";
import type { ProviderAuthInteraction } from "../src/auth/types.ts";

const metadata = {
  issuer: "https://matilda.com",
  authorization_endpoint: "https://matilda.com/api/auth/oauth/authorize",
  token_endpoint: "https://matilda.com/api/auth/oauth/token",
  device_authorization_endpoint: "https://matilda.com/api/auth/device/code",
  jwks_uri: "https://matilda.com/.well-known/jwks.json",
};
const tokens = {
  access_token: "new-access",
  refresh_token: "new-refresh",
  expires_in: 3600,
};
function browserRedirect(url: string): Promise<string> {
  const parsed = new URL(url);
  return Promise.resolve(
    `${parsed.searchParams.get("redirect_uri")}?code=code&state=${parsed.searchParams.get("state")}`,
  );
}
const signal = new AbortController().signal;

function mockFetch() {
  return vi.fn(
    async (input: unknown, init?: RequestInit): Promise<Response> => {
      if (
        input instanceof Request === false &&
        typeof input !== "string" &&
        input instanceof URL === false
      ) {
        throw new Error("Unexpected request");
      }
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith("/.well-known/oauth-authorization-server"))
        return Response.json(metadata);
      if (url === metadata.authorization_endpoint)
        throw new Error("A browser must receive this address, not fetch");
      if (url === metadata.device_authorization_endpoint) {
        return Response.json({
          device_code: "device",
          user_code: "ABCD-1234",
          verification_uri: "https://matilda.com/device",
          verification_uri_complete:
            "https://matilda.com/device?user_code=ABCD-1234",
          expires_in: 1800,
          interval: 0,
        });
      }
      if (url === metadata.token_endpoint)
        expect(new URLSearchParams(String(init?.body)).get("client_id")).toBe(
          "matilda-code",
        );
      return Response.json(tokens);
    },
  );
}

function interaction(
  prompt: (url: string) => Promise<string>,
  events: AuthEvent[],
): ProviderAuthInteraction {
  let authUrl = "";
  return {
    signal,
    notify(event) {
      events.push(event);
      if (event.type === "auth_url") authUrl = event.url;
    },
    prompt: (request) =>
      request.type === "select" ? Promise.resolve("browser") : prompt(authUrl),
  };
}

describe("Matilda account sign-in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses Matilda's discovered endpoint and PKCE to exchange a pasted redirect", async () => {
    const events: AuthEvent[] = [];
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    const credential = await matildaOAuth.login(
      interaction(browserRedirect, events),
    );
    const exchange = fetchMock.mock.calls.find(
      ([url]) => url === metadata.token_endpoint,
    );
    const body = new URLSearchParams(String(exchange?.[1]?.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code")).toBe("code");
    expect(body.get("code_verifier")).toHaveLength(43);
    expect(credential).toMatchObject({
      type: "oauth",
      access: "new-access",
      refresh: "new-refresh",
    });
  });

  it("publishes the verification address and code in the headless flow", async () => {
    const events: AuthEvent[] = [];
    vi.stubGlobal("fetch", mockFetch());
    await matildaOAuth.login({
      signal,
      prompt: async () => "device",
      notify: (event) => events.push(event),
    });
    expect(events).toContainEqual({
      type: "device_code",
      userCode: "ABCD-1234",
      verificationUri: "https://matilda.com/device",
    });
  });
});

describe("Matilda model authentication", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the account credential in Pi's credential store and refreshes it", async () => {
    vi.stubGlobal("fetch", mockFetch());
    const credentials = new InMemoryCredentialStore();
    const models = createModels({ credentials });
    models.setProvider(matildaProvider());
    await models.login("matilda", "oauth", interaction(browserRedirect, []));
    expect(await credentials.read("matilda")).toMatchObject({
      type: "oauth",
      access: "new-access",
    });
    await credentials.modify("matilda", async () => ({
      type: "oauth",
      access: "expired-access",
      refresh: "stored-refresh",
      expires: 0,
    }));
    expect((await models.getAuth("matilda", signal))?.auth.headers).toEqual({
      Authorization: "Bearer new-access",
    });
  });

  it("uses MATILDA_API_KEY for the separate API-key option", async () => {
    const models = createModels();
    models.setProvider(matildaProvider());
    await models.login("matilda", "api_key", {
      signal,
      prompt: async (request) =>
        request.type === "secret" ? "stored-key" : "",
      notify: () => {},
    });
    expect((await models.getAuth("matilda", signal))?.auth.apiKey).toBe(
      "stored-key",
    );
    expect(models.getModel("matilda", "matilda-code-1.0")).toMatchObject({
      id: "matilda-code-1.0",
      name: "Matilda K3.1 Pro",
      baseUrl: "https://matilda.com/api/v1/code",
      api: "openai-completions",
    });
  });
});
