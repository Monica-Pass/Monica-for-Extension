import { describe, expect, it } from "vitest";
import { buildWifiQrPayload, parseSshKeyMetadata, parseWifiMetadata, parseWifiQrPayload, serializeSshKeyMetadata, serializeWifiMetadata } from "./special-login";

describe("Wi-Fi image import", () => {
  it("matches the export escaping without losing literal slashes or the enterprise identity", () => {
    const ssid = 'Office;East: "A"';
    const password = "synthetic\\;secret:10,";
    const payload = buildWifiQrPayload({ ssid, security: "WPA2_ENTERPRISE", hiddenNetwork: true, bssid: "" }, password, "a:b;account");
    expect(parseWifiQrPayload(payload)).toEqual({ ssid, security: "WPA2_ENTERPRISE", hiddenNetwork: true, password, identity: "a:b;account" });
  });

  it("reads Android WPA3 and open networks", () => {
    expect(parseWifiQrPayload("wifi:S:guest;T:nopass;;")).toMatchObject({ ssid: "guest", security: "NONE", password: "", hiddenNetwork: false });
    expect(parseWifiQrPayload("WIFI:T:SAE;S:guest;P:synthetic;H:TRUE;;")).toMatchObject({ security: "WPA3", password: "synthetic", hiddenNetwork: true });
  });

  it("rejects other QR payloads and conflicting or incomplete Wi-Fi fields", () => {
    for (const payload of ["https://example.test", "WIFI:P:only-a-password;;", "WIFI:S:Office;S:Guest;;", "WIFI:S:Office;P:\\"]) {
      expect(parseWifiQrPayload(payload)).toBeUndefined();
    }
  });
});

describe("Android special login records", () => {
  it("preserves future Wi-Fi fields while editing browser fields", () => {
    const raw = '{"ssid":"Old","security":"WPA3","future":{"keep":true},"proxy":{"kind":"Manual","host":"proxy"}}';
    const parsed = parseWifiMetadata(raw);
    const output = JSON.parse(serializeWifiMetadata(raw, { ...parsed, ssid: "Monica;Lab", hiddenNetwork: true }));
    expect(output).toMatchObject({ ssid: "Monica;Lab", hiddenNetwork: true, security: "WPA3", future: { keep: true }, proxy: { kind: "Manual", host: "proxy" } });
    expect(buildWifiQrPayload({ ...parsed, ssid: "Monica;Lab", hiddenNetwork: true }, "secret", "joy")).toBe("WIFI:T:WPA;S:Monica\\;Lab;P:secret;I:joy;H:true;;");
  });

  it("keeps untouched Wi-Fi metadata byte-identical", () => {
    const raw = '{"future":7,"ssid":"Lab","security":"WPA3","proxy":{"kind":"None"}}';
    expect(serializeWifiMetadata(raw, parseWifiMetadata(raw))).toBe(raw);
  });

  it("preserves future SSH fields and Android OpenSSH names", () => {
    const raw = '{"algorithm":"ED25519","keySize":256,"publicKeyOpenSsh":"ssh-ed25519 AAAA","future":7}';
    const parsed = parseSshKeyMetadata(raw);
    const output = JSON.parse(serializeSshKeyMetadata(raw, { ...parsed, comment: "joy@monica" }));
    expect(output).toMatchObject({ algorithm: "ED25519", keySize: 256, publicKeyOpenSsh: "ssh-ed25519 AAAA", comment: "joy@monica", future: 7 });
    expect(output).not.toHaveProperty("format");
  });

  it("keeps untouched SSH metadata byte-identical", () => {
    const raw = '{"future":true,"algorithm":"RSA","keySize":4096,"publicKeyOpenSsh":"ssh-rsa AAAA","privateKeyOpenSsh":"private","fingerprintSha256":"SHA256:x","comment":"","format":"OPENSSH"}';
    expect(serializeSshKeyMetadata(raw, parseSshKeyMetadata(raw))).toBe(raw);
  });

  it("preserves nulls, missing fields, exact numbers and whitespace during a known-field edit", () => {
    const raw = '{"ssid":" Lab ","security":"future-security","proxy":{"port":9223372036854775807},"eap":null,"bssid":null}';
    const edited = serializeWifiMetadata(raw, { ...parseWifiMetadata(raw), hiddenNetwork: true });
    expect(edited).toContain('"port":9223372036854775807');
    expect(JSON.parse(edited)).toMatchObject({ ssid: " Lab ", security: "future-security", eap: null, bssid: null, hiddenNetwork: true });
    const ssh = '{"future":9223372036854775807,"publicKeyOpenSsh":null}';
    expect(serializeSshKeyMetadata(ssh, parseSshKeyMetadata(ssh))).toBe(ssh);
    expect(serializeSshKeyMetadata(ssh, { ...parseSshKeyMetadata(ssh), comment: "  comment  " })).toContain('"comment":"  comment  "');
    expect(() => serializeWifiMetadata("invalid", parseWifiMetadata("invalid"))).toThrow("未覆盖");
  });
});
