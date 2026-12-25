import { assertExtensionPage, assertManagerPage } from './request-access';
import type { TotpItem } from "../core/model";
import { projectSteamItem } from "../core/steam-item";
import { cancelSteamMarketListing, getSteamInventoryOverview, getSteamMarketQuote, getSteamMiniProfileBackground, listSteamInventoryItems, listSteamMarketListings, sellSteamMarketItems } from "../providers/steam/steam-market";
import { getSteamConfirmationDetails, listSteamAuthorizedDevices, listSteamConfirmations, listSteamPendingLogins, respondToSteamConfirmation, respondToSteamLogin } from "../providers/steam/steam-network";
import { revokeSteamAuthorizedDevice } from "../providers/steam/steam-revocation";
import type { CommandHandlers } from './command-router';
import type { ExtensionRequest } from '../runtime/messages';
interface Dependencies {
    service: Pick<import("../security/secure-vault-service").SecureVaultService, "getItem" | "upsertItem" | "passkeySessionId">;
}
export type SteamRuntimeRequest = Extract<ExtensionRequest, {
    type: "STEAM_LIST_CONFIRMATIONS" | "STEAM_GET_CONFIRMATION_DETAILS" | "STEAM_RESPOND_CONFIRMATION" | "STEAM_LIST_PENDING_LOGINS" | "STEAM_RESPOND_LOGIN" | "STEAM_LIST_AUTHORIZED_DEVICES" | "STEAM_GET_INVENTORY_OVERVIEW" | "STEAM_LIST_INVENTORY_ITEMS" | "STEAM_GET_MARKET_QUOTE" | "STEAM_LIST_MARKET_LISTINGS" | "STEAM_SELL_MARKET_ITEMS" | "STEAM_CANCEL_MARKET_LISTING" | "STEAM_GET_MINI_PROFILE_BACKGROUND" | "STEAM_REVOKE_AUTHORIZED_DEVICE";
}>;
export function createSteamRuntime(deps: Dependencies) {
    async function runSteamOperation<T>(itemId: string, operation: (item: TotpItem, check: () => Promise<void>) => Promise<T>): Promise<T> {
        const sessionId = await deps.service.passkeySessionId();
        const source = await deps.service.getItem(itemId);
        const projected = source && (source.kind === 'totp' || source.kind === 'login') && projectSteamItem(source);
        if (!sessionId || !projected || !source || source.archivedAt) throw new Error('Steam 验证器不存在或类型不正确。');
        const item = structuredClone(projected);
        const check = async () => {
            const current = await deps.service.getItem(itemId);
            if (!current || current.archivedAt || current.updatedAt !== source.updatedAt || await deps.service.passkeySessionId() !== sessionId) {
                throw new Error('Steam 账号已变化，请重新打开。');
            }
        };
        const before = JSON.stringify([item.steamAccessToken, item.steamRefreshToken, item.steamLoginSecure, item.steamRawJson]);
        const result = await operation(item, check);
        await check();
        const after = JSON.stringify([item.steamAccessToken, item.steamRefreshToken, item.steamLoginSecure, item.steamRawJson]);
        // A Bitwarden Steam entry is canonically a login Cipher. Its projected view
        // must never be persisted as a second Monica TOTP item.
        if (before !== after && source?.kind === "totp")
            await deps.service.upsertItem(item, undefined, source.updatedAt);
        return result;
    }
    const handlers: CommandHandlers<SteamRuntimeRequest> = {
        "STEAM_LIST_CONFIRMATIONS": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, item => listSteamConfirmations(item));
        },
        "STEAM_GET_CONFIRMATION_DETAILS": async (request, sender) => {
            assertManagerPage(sender);
            return runSteamOperation(request.itemId, item => getSteamConfirmationDetails(item, request.confirmationId));
        },
        "STEAM_RESPOND_CONFIRMATION": async (request, sender) => {
            assertManagerPage(sender);
            const selected = request.confirmation;
            if (request.confirmed !== true || typeof request.accept !== 'boolean' || !selected?.id || !selected.nonce) {
                throw new Error('Steam 确认无效，请刷新后重试。');
            }
            return runSteamOperation(request.itemId, async (item, check) => {
                const current = (await listSteamConfirmations(item)).filter(row => row.id === selected.id);
                const match = current[0];
                if (current.length !== 1 || match.nonce !== selected.nonce || match.type !== selected.type || match.typeName !== selected.typeName ||
                    match.headline !== selected.headline || match.summary !== selected.summary || match.creationTime !== selected.creationTime) {
                    throw new Error('Steam 确认无效，请刷新后重试。');
                }
                return respondToSteamConfirmation(item, match, request.accept, undefined, check);
            });
        },
        "STEAM_LIST_PENDING_LOGINS": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, listSteamPendingLogins);
        },
        "STEAM_RESPOND_LOGIN": async (request, sender) => {
            assertManagerPage(sender);
            if (request.confirmed !== true || typeof request.approve !== 'boolean' || typeof request.rememberDevice !== 'boolean' ||
                !Number.isSafeInteger(request.login?.clientId) || !request.login.clientId || !Number.isSafeInteger(request.login.version) ||
                request.login.version < 0 || request.login.version > 65535) throw new Error('Steam 确认无效，请刷新后重试。');
            return runSteamOperation(request.itemId, (item, check) => respondToSteamLogin(item, request.login, request.approve, request.rememberDevice, check));
        },
        "STEAM_LIST_AUTHORIZED_DEVICES": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, listSteamAuthorizedDevices);
        },
        "STEAM_GET_INVENTORY_OVERVIEW": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, getSteamInventoryOverview);
        },
        "STEAM_LIST_INVENTORY_ITEMS": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, (item) => listSteamInventoryItems(item, request));
        },
        "STEAM_GET_MARKET_QUOTE": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, (item) => getSteamMarketQuote(item, request));
        },
        "STEAM_LIST_MARKET_LISTINGS": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, (item) => listSteamMarketListings(item, request));
        },
        "STEAM_SELL_MARKET_ITEMS": async (request, sender) => {
            assertExtensionPage(sender);
            if (request.confirmed !== true)
                throw new Error("Steam 出售操作需要明确确认。");
            return runSteamOperation(request.itemId, (item, check) => sellSteamMarketItems(item, request, { beforeSend: check }));
        },
        "STEAM_CANCEL_MARKET_LISTING": async (request, sender) => {
            assertExtensionPage(sender);
            if (request.confirmed !== true)
                throw new Error("Steam 撤销挂单需要明确确认。");
            return runSteamOperation(request.itemId, (item, check) => cancelSteamMarketListing(item, request.listingId, check));
        },
        "STEAM_GET_MINI_PROFILE_BACKGROUND": async (request, sender) => {
            assertExtensionPage(sender);
            return runSteamOperation(request.itemId, getSteamMiniProfileBackground);
        },
        "STEAM_REVOKE_AUTHORIZED_DEVICE": async (request, sender) => {
            assertExtensionPage(sender);
            if (request.confirmed !== true)
                throw new Error("Steam 设备撤销需要明确确认。");
            let password = request.password;
            request.password = "";
            try {
                return await runSteamOperation(request.itemId, async (item) => {
                    const target = (await listSteamAuthorizedDevices(item)).find((device) => device.tokenId === request.tokenId);
                    if (!target)
                        throw new Error("Steam 授权设备已不存在，请刷新列表。");
                    if (target.isCurrent)
                        throw new Error("当前 Steam 授权设备不能从 Monica 中撤销。");
                    const input = { accountName: request.accountName, password, tokenId: target.tokenId };
                    password = "";
                    return revokeSteamAuthorizedDevice(item, input);
                });
            }
            finally {
                password = "";
                request.password = "";
            }
        },
    };
    return { handlers };
}
export type SteamRuntime = ReturnType<typeof createSteamRuntime>;
