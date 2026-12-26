import { describe, expect, it, vi } from "vitest";
import { createAutofillPolicyRuntime } from "./autofill-policy-runtime";

describe("autofill policy projections", () => {
  it("checks many field signatures from one policy projection", async () => {
    const signatures = Array.from({ length: 128 }, (_, index) => index.toString(16).padStart(64, "0"));
    const service = {
      listAutofillBlockedFieldSignatures: vi.fn(async () => [{ signature: signatures[signatures.length - 1] }])
    };
    const runtime = createAutofillPolicyRuntime({ service } as unknown as Parameters<typeof createAutofillPolicyRuntime>[0]);

    await expect(runtime.anyAutofillFieldSignatureBlocked(signatures)).resolves.toBe(true);
    await expect(runtime.anyAutofillFieldSignatureBlocked([null, 1, "invalid"])).resolves.toBe(false);
    expect(service.listAutofillBlockedFieldSignatures).toHaveBeenCalledTimes(1);
  });

  it("uses a policy-only projection for site blocking", async () => {
    const service = {
      readAutofillPolicyContext: vi.fn(async () => ({
        blockedHosts: ["blocked.example.test"],
        blockedFieldSignatures: []
      }))
    };
    const runtime = createAutofillPolicyRuntime({ service } as unknown as Parameters<typeof createAutofillPolicyRuntime>[0]);

    await expect(runtime.autofillBlocked("https://blocked.example.test/login")).resolves.toBe(true);
    expect(service.readAutofillPolicyContext).toHaveBeenCalledTimes(1);
  });
});
