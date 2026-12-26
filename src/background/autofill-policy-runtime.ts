import { isAutofillBlocked, isSaveBlocked } from "../autofill/site-policy";
interface Dependencies {
    service: Pick<import("../security/secure-vault-service").SecureVaultService, "getAutofillSitePolicy" | "readAutofillPolicyContext" | "listAutofillBlockedFieldSignatures">;
}
export function createAutofillPolicyRuntime(deps: Dependencies) {
    async function autofillBlocked(pageUrl: string): Promise<boolean> {
        const context = await deps.service.readAutofillPolicyContext();
        return isAutofillBlocked(pageUrl, { blockedHosts: context.blockedHosts, saveBlockedHosts: [] });
    }
    async function savePromptBlocked(pageUrl: string): Promise<boolean> {
        return isSaveBlocked(pageUrl, await deps.service.getAutofillSitePolicy());
    }
    async function anyAutofillFieldSignatureBlocked(signatures: unknown): Promise<boolean> {
        if (!Array.isArray(signatures))
            return false;
        const candidates = new Set(signatures.slice(0, 128).filter(signature => typeof signature === "string" && /^[0-9a-f]{64}$/.test(signature)));
        if (!candidates.size)
            return false;
        const blocked = await deps.service.listAutofillBlockedFieldSignatures();
        return blocked.some(record => candidates.has(record.signature));
    }
    return { anyAutofillFieldSignatureBlocked, autofillBlocked, savePromptBlocked };
}
export type AutofillPolicyRuntime = ReturnType<typeof createAutofillPolicyRuntime>;
