import { describe, expect, it, vi } from "vitest";
import {
  MonicaCloudApiError,
  MonicaCloudClient,
  MonicaCloudTwoFactorRequiredError,
  type MonicaCloudTokenResponse
} from "./monica-cloud-client";
import {
  MONICA_CLOUD_KDF_PBKDF2,
  deriveMasterKeys,
  encryptCloudBytes,
  randomCloudBytes
} from "./monica-cloud-crypto";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("MonicaCloudClient", () => {
  it("does not restore a logged-out session when a pending refresh completes", async () => {
    const initial = { accessToken: "initial-access", refreshToken: "initial-refresh" } as MonicaCloudTokenResponse;
    let returnRefresh!: (value: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => { returnRefresh = resolve; });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("/auth/token")
      ? pendingResponse
      : jsonResponse(200, {}));
    const client = new MonicaCloudClient("https://cloud.example.test", { fetcher });
    client.session = initial;
    const pending = expect(client.refresh()).rejects.toMatchObject({ code: "unauthorized" });

    await client.logout();
    returnRefresh(jsonResponse(200, { ...initial, accessToken: "new-access" }));
    await pending;

    expect(client.session).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not replay a write after an ambiguous transport failure", async () => {
    const fetcher = vi.fn(async () => { throw new TypeError("synthetic network failure"); });
    const client = new MonicaCloudClient("https://cloud.example.test", { fetcher });
    client.session = { accessToken: "synthetic-access" } as MonicaCloudTokenResponse;

    await expect(client.deleteItem("item-1")).rejects.toMatchObject({ code: "network", retryable: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("handles login, two-factor challenge, refresh rotation, and 409 conflicts", async () => {
    const email = "user@example.com";
    const password = "correct-horse-battery";
    const kdf = { kdf: MONICA_CLOUD_KDF_PBKDF2, iterations: 100_000, memoryKib: null, parallelism: null };
    const derived = await deriveMasterKeys(email, password, kdf);
    const protectedUserKey = await encryptCloudBytes(derived.wrapKey, randomCloudBytes(32));

    const session1: MonicaCloudTokenResponse = {
      accessToken: "access-1",
      expiresIn: 7200,
      tokenType: "Bearer",
      refreshToken: "refresh-1",
      protectedUserKey,
      kdf: 0,
      kdfIterations: 100_000,
      kdfMemoryKib: null,
      kdfParallelism: null,
      account: { id: "u1", email, name: "User", role: "user" },
      deviceId: "d1"
    };
    const session2: MonicaCloudTokenResponse = { ...session1, accessToken: "access-2", refreshToken: "refresh-2" };

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(init?.credentials).toBe("omit");
      expect(init?.redirect).toBe("error");
      if (url.endsWith("/accounts/prelogin")) {
        return jsonResponse(200, { kdf: 0, kdfIterations: 100_000, kdfMemoryKib: null, kdfParallelism: null });
      }
      if (url.endsWith("/auth/token")) {
        const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (payload.grantType === "password") {
          if (!payload.twoFactorToken) return jsonResponse(401, { error: "two_factor_required", message: "2FA required" });
          return jsonResponse(200, session1);
        }
        return jsonResponse(200, session2);
      }
      if (url.endsWith("/accounts/revision-date")) {
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === "Bearer access-1") return jsonResponse(401, { error: "unauthorized", message: "expired" });
        return jsonResponse(200, { revisionDate: "2026-12-26T00:00:00.000000Z" });
      }
      if (url.includes("/items/item-1")) {
        return jsonResponse(409, { error: "conflict", message: "modified", current: { id: "item-1", revisionDate: "rev-2" } });
      }
      return jsonResponse(404, { error: "not_found", message: "not found" });
    }) as unknown as typeof fetch;

    const updates: (string | null)[] = [];
    const client = new MonicaCloudClient("https://cloud.example.com", {
      fetcher,
      transportPolicy: { maxAttempts: 1 },
      onSession: (s) => updates.push(s?.accessToken ?? null)
    });

    await expect(
      client.login(email, password, { identifier: "ext-1", name: "Chrome", type: "web" })
    ).rejects.toBeInstanceOf(MonicaCloudTwoFactorRequiredError);

    const userKey = await client.login(email, password, { identifier: "ext-1", name: "Chrome", type: "web" }, "123456");
    expect(userKey.raw.length).toBe(32);

    const rev = await client.revisionDate();
    expect(rev.revisionDate).toBe("2026-12-26T00:00:00.000000Z");
    expect(updates).toEqual(["access-1", "access-2"]);

    try {
      await client.updateItem("item-1", {
        type: 1,
        folderId: null,
        favorite: false,
        key: "k",
        data: "d",
        archived: false,
        lastKnownRevisionDate: "rev-1"
      });
      throw new Error("expected conflict");
    } catch (error) {
      expect(error).toBeInstanceOf(MonicaCloudApiError);
      expect((error as MonicaCloudApiError).status).toBe(409);
      expect((error as MonicaCloudApiError).current).toEqual({ id: "item-1", revisionDate: "rev-2" });
    }
  });
});
