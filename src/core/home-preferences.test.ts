import { orderedWallet, reorderWallet } from './wallet-order';
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEEPASS_PASSKEY_SUFFIX, HOME_MODULES, MAX_HOME_PINS,
  homeStartupSource, isValidKeePassPasskeySuffix, normalizeHomePreferences
} from "./home-preferences";
import { createEmptyVaultState } from "./model";
import { migrateVaultState } from "./migrations";

describe("home preferences", () => {
  it("keeps old vaults compatible and gives each default its own arrays", () => {
    const state = createEmptyVaultState();
    expect(migrateVaultState(state).settings).not.toHaveProperty("home");
    const defaults = normalizeHomePreferences();
    expect(defaults.order).toEqual(HOME_MODULES);
    expect(defaults.keePassPasskeyTitleSuffix).toBe("(Passkey)");
    expect(defaults).toMatchObject({ hidden: [], pinnedItemIds: [], suggestFrequent: true, favoritesExpanded: true });
    defaults.order.reverse();
    expect(normalizeHomePreferences().order).toEqual(HOME_MODULES);
  });

  it("preserves an empty or spaced KeePass Passkey suffix up to 64 UTF-16 code units", () => {
    for (const suffix of ["", "  ", "  (通行密钥) ", "x".repeat(64), "\u{20000}".repeat(32)]) {
      expect(isValidKeePassPasskeySuffix(suffix)).toBe(true);
      const preferences = normalizeHomePreferences({ keePassPasskeyTitleSuffix: suffix });
      expect(preferences.keePassPasskeyTitleSuffix).toBe(suffix);
      expect(normalizeHomePreferences(preferences).keePassPasskeyTitleSuffix).toBe(suffix);
    }
  });

  it("falls back to the default for malformed KeePass Passkey suffixes", () => {
    const invalid = [
      null, 0, false, [], {}, "x".repeat(65), "\u{20000}".repeat(32) + "x",
      "{test", "test}", "\u0000", "\t", "\n", "\r", "\u001f", "\u007f", "\u0085", "\u009f", "\u2028", "\u2029"
    ];
    for (const suffix of invalid) {
      expect(isValidKeePassPasskeySuffix(suffix)).toBe(false);
      const preferences = normalizeHomePreferences({ keePassPasskeyTitleSuffix: suffix });
      expect(preferences.keePassPasskeyTitleSuffix).toBe(DEFAULT_KEEPASS_PASSKEY_SUFFIX);
    }
  });

  it('retains hidden wallet slots, rejects stale moves and remembers an explicit all filter', () => {
    const initial = ['a', 'hidden', 'b', 'c'];
    const order = reorderWallet(initial, ['a', 'b', 'c'], 'c', 'a');
    expect(order).toEqual(['c', 'hidden', 'a', 'b']);
    expect(reorderWallet(order, ['b', 'a'], 'a', 'b')).toBe(order);
    const normalized = normalizeHomePreferences({ walletOrder: [...order, null, 'c'], walletView: 'layered', walletKind: 'card' });
    expect(normalized).toMatchObject({ walletOrder: order, walletView: 'layered', walletKind: 'card' });
    expect(orderedWallet(['a', 'new', 'c'].map(id => ({ id })), order).map(row => row.id)).toEqual(['c', 'a', 'new']);
    expect(normalizeHomePreferences({ ...normalized, walletKind: 'all', walletView: 'unknown' })).toMatchObject({ walletView: 'grid', walletKind: 'all' });
  });

  it("normalizes imported layouts, bounds pins, and discards arbitrary fields", () => {
    const input = {
      order: ["folders", "folders", "unknown", null, "frequent"],
      hidden: ["types", "unknown", "types"],
      pinnedItemIds: [null, "", "x".repeat(257), "a", "a", ...Array.from({ length: 50 }, (_, i) => `item-${i}`)],
      title: "Must not enter preferences", password: "secret", version: 999,
      suggestFrequent: false, favoritesExpanded: false
    };
    const normalized = normalizeHomePreferences(input);
    expect(normalized.order).toEqual(["folders", "frequent", "favorites", "types", "databases", "lifecycle"]);
    expect(normalized.hidden).toEqual(["types"]);
    expect(normalized.pinnedItemIds).toHaveLength(MAX_HOME_PINS);
    expect(new Set(normalized.pinnedItemIds).size).toBe(MAX_HOME_PINS);
    expect(normalized.pinnedItemIds[0]).toBe("a");
    expect(normalized).not.toHaveProperty("password");
    expect(normalized).not.toHaveProperty("title");
    expect(normalized.version).toBe(1);
    expect(normalizeHomePreferences(normalized)).toEqual(normalized);
    const state = createEmptyVaultState();
    expect(migrateVaultState({ ...state, settings: { ...state.settings, home: input } }).settings.home).toEqual(normalized);
  });

  it("preserves an explicitly empty card deck and a fully hidden layout", () => {
    const preferences = normalizeHomePreferences({ suggestFrequent: false, pinnedItemIds: [], hidden: HOME_MODULES, favoritesExpanded: false });
    expect(preferences.hidden).toEqual(HOME_MODULES);
    expect(preferences.suggestFrequent).toBe(false);
    expect(preferences.favoritesExpanded).toBe(false);
    expect(normalizeHomePreferences(["frequent"])).toEqual(normalizeHomePreferences());
  });

  it("restores the requested startup scope and falls back only when that source is gone", () => {
    const available = ["local", "work", "personal"];
    expect(homeStartupSource(normalizeHomePreferences({ lastSourceId: "work" }), available)).toEqual({ id: "work", missing: false });
    expect(homeStartupSource(normalizeHomePreferences({ startupSource: "all", lastSourceId: "work" }), available)).toEqual({ id: "all", missing: false });
    expect(homeStartupSource(normalizeHomePreferences({ startupSource: "fixed", preferredSourceId: "personal", lastSourceId: "work" }), available)).toEqual({ id: "personal", missing: false });
    expect(homeStartupSource(normalizeHomePreferences({ startupSource: "fixed", preferredSourceId: "removed" }), available)).toEqual({ id: "all", missing: true });
  });

  it("migrates older preferences and bounds imported source identifiers", () => {
    const migrated = normalizeHomePreferences({ density: "unknown", startupSource: "unknown", lastSourceId: { password: "secret" }, preferredSourceId: "x".repeat(257) });
    expect(migrated).toMatchObject({ density: "compact", startupSource: "last", lastSourceId: "all", preferredSourceId: "local" });
    expect(normalizeHomePreferences({ density: "comfortable", startupSource: "fixed", preferredSourceId: "personal" })).toMatchObject({ density: "comfortable", startupSource: "fixed", preferredSourceId: "personal" });
  });

  it("keeps module expansion separate from visibility and the legacy favorites preference", () => {
    expect(normalizeHomePreferences({ favoritesExpanded: false }).collapsedModules).toEqual(["databases"]);
    const preferences = normalizeHomePreferences({ collapsedModules: ["folders", "folders", "unknown", "favorites", "lifecycle"], hidden: ["types"], favoritesExpanded: false });
    expect(preferences.collapsedModules).toEqual(["folders"]);
    expect(preferences.hidden).toEqual(["types"]);
    expect(preferences.favoritesExpanded).toBe(false);
    expect(normalizeHomePreferences({ collapsedModules: [] }).collapsedModules).toEqual([]);
    preferences.collapsedModules.push("frequent");
    expect(normalizeHomePreferences().collapsedModules).toEqual(["databases"]);
  });
});
