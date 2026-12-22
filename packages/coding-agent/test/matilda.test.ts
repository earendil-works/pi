import type { AuthEvent } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { ModelRuntime } from "../src/core/model-runtime.ts";
import { allowNetwork } from "./test-network-env.ts";

const signal = new AbortController().signal;

async function runtime(credentials = AuthStorage.inMemory()) {
  return ModelRuntime.create({
    credentials,
    modelsPath: null,
    refreshOnCreate: false,
  });
}

describe("Matilda in the coding agent", () => {
  it("lists its model and both /login methods", async () => {
    const models = await runtime();
    const provider = models.getProvider("matilda");
    expect(provider?.auth).toMatchObject({
      apiKey: { name: "Matilda API key" },
      oauth: { name: "Matilda" },
    });
    const model = models.getModel("matilda", "matilda-code-1.0");
    expect(model).toMatchObject({
      id: "matilda-code-1.0",
      name: "Matilda K3.1 Pro",
      baseUrl: "https://matilda.com/api/v1/code",
    });
  });

  it("discovers models with a CLI API key", async () => {
    allowNetwork();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        expect(String(input)).toBe("https://matilda.com/api/v1/code/models");
        expect(init?.headers).toMatchObject({
          authorization: "Bearer test-key",
        });
        return Response.json({
          data: [
            {
              id: "matilda-code-1.0",
              name: "Matilda K3.1 Pro",
              input_modalities: ["text", "image"],
            },
            { id: "matilda-code-2.0", name: "Matilda K4 Pro" },
          ],
        });
      }),
    );
    const credentials = AuthStorage.inMemory();
    const models = await runtime(credentials);
    await models.login("matilda", "api_key", {
      signal,
      prompt: async () => "test-key",
      notify: () => {},
    });
    expect(await credentials.read("matilda")).toMatchObject({
      type: "api_key",
      key: "test-key",
    });
    expect((await models.getAuth("matilda", { signal }))?.auth.apiKey).toBe(
      "test-key",
    );
    expect(models.getModel("matilda", "matilda-code-2.0")?.name).toBe(
      "Matilda K4 Pro",
    );
    expect(models.getModel("matilda", "matilda-code-1.0")?.input).toEqual([
      "text",
      "image",
    ]);
  });

  it("runs the headless SSO device flow and stores its account credential", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url === "https://matilda.com/api/auth/oauth/token") {
          const body = new URLSearchParams(String(init?.body));
          expect(body.get("grant_type")).toBe(
            "urn:ietf:params:oauth:grant-type:device_code",
          );
          expect(body.get("client_id")).toBe("matilda-code");
          expect(body.get("device_code")).toBe("device");
          return Response.json({
            access_token: "matilda-access",
            refresh_token: "matilda-refresh",
            expires_in: 3600,
          });
        }
        if (url.endsWith("/.well-known/oauth-authorization-server")) {
          return Response.json({
            issuer: "https://matilda.com",
            authorization_endpoint:
              "https://matilda.com/api/auth/oauth/authorize",
            token_endpoint: "https://matilda.com/api/auth/oauth/token",
            device_authorization_endpoint:
              "https://matilda.com/api/auth/device/code",
          });
        }
        expect(url).toBe("https://matilda.com/api/auth/device/code");
        expect(new URLSearchParams(String(init?.body)).get("client_id")).toBe(
          "matilda-code",
        );
        return Response.json({
          device_code: "device",
          user_code: "ABCD-1234",
          verification_uri: "https://matilda.com/device",
          expires_in: 10,
          interval: 5,
        });
      }),
    );
    const credentials = AuthStorage.inMemory();
    const models = await runtime(credentials);
    const events: AuthEvent[] = [];
    await models.login("matilda", "oauth", {
      signal,
      prompt: async () => "device",
      notify: (event) => events.push(event),
    });
    expect(events).toContainEqual({
      type: "device_code",
      verificationUri: "https://matilda.com/device",
      userCode: "ABCD-1234",
    });
    expect(await credentials.read("matilda")).toMatchObject({
      type: "oauth",
      access: "matilda-access",
    });
    expect(
      (await models.getAuth("matilda", { signal }))?.auth.headers,
    ).toMatchObject({
      Authorization: "Bearer matilda-access",
    });
  });
});
