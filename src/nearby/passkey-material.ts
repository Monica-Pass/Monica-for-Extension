import { passkeySpki, signPasskey, importPasskeySigningKey } from '../passkey/signing-key';
import { ecCurve, isMlDsa } from '../passkey/registration-policy';
import { cloneLosslessJson, jsonNumber } from "../core/lossless-json";
import { parsePortablePasskeyPrivateKey, portablePasskeyKeyMatchesAlgorithm, passkeyKeyMaterialHint } from "../passkey/private-key-portability";
import { normalizeCredentialId } from "../passkey/source-policy";
import { bytesToBase64 } from "../security/encoding";
import { invalidNearby, validateNearbyPasskeyMetadata, wireInteger, wireText } from "./wire-shape";

function parameters(algorithm: number): EcKeyImportParams | RsaHashedImportParams | Algorithm {
  const namedCurve = ecCurve(algorithm);
  if (namedCurve) return { name: "ECDSA", namedCurve };
  if (algorithm === -8) return { name: "Ed25519" };
  if (algorithm === -257 || algorithm === -37) return { name: algorithm === -37 ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  return invalidNearby("passkey-algorithm");
}
function decode(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) || normalized.length > 32 * 1024) invalidNearby("passkey-encoding");
  try { return Uint8Array.from(atob(normalized), c => c.charCodeAt(0)); } catch { return invalidNearby("passkey-encoding"); }
}
async function signatureMatches(material: string, publicMaterial: string, algorithm: number): Promise<void> {
  const proof = await signPasskey(material, algorithm, publicMaterial, crypto.getRandomValues(new Uint8Array(32)));
  proof.fill(0);
}
async function derivedPublic(material: string, algorithm: number): Promise<string> {
  if (isMlDsa(algorithm)) {
    const spki = await importPasskeySigningKey(material, algorithm);
    if (spki instanceof Uint8Array) return bytesToBase64(spki);
    return invalidNearby('passkey-private-key');
  }
  const parsed = parsePortablePasskeyPrivateKey(material);
  if (!portablePasskeyKeyMatchesAlgorithm(parsed, algorithm)) invalidNearby("passkey-private-key");
  const bytes = decode(parsed.pkcs8Base64);
  try {
    // Only needed for a legacy missing public cache. Keep the original PKCS8;
    // import/export here derives a public cache and never generates a new key.
    const privateKey = await crypto.subtle.importKey("pkcs8", bytes, parameters(algorithm), true, ["sign"]);
    const jwk = await crypto.subtle.exportKey("jwk", privateKey);
    const publicJwk: JsonWebKey = { kty: jwk.kty, ...(jwk.kty === "RSA" ? { n: jwk.n, e: jwk.e } : { crv: jwk.crv, x: jwk.x, ...(jwk.kty === "EC" ? { y: jwk.y } : {}) }) };
    for (const name of ["d", "p", "q", "dp", "dq", "qi", "oth"] as const) delete jwk[name];
    const key = await crypto.subtle.importKey("jwk", publicJwk, parameters(algorithm), true, ["verify"]);
    return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey("spki", key)));
  } catch { return invalidNearby("passkey-public-derivation"); }
  finally { bytes.fill(0); }
}

/** Validates an outgoing copy without mutating storage. Device references are
 * removed only from this copy; a missing/corrupt declared portable key is fatal. */
export async function prepareNearbyPasskey(source: Record<string, unknown>, referenceOnly = false): Promise<Record<string, unknown>> {
  const result = cloneLosslessJson(source); const algorithm = result.public_key_algorithm as number;
  if (!isMlDsa(algorithm)) parameters(algorithm);
  const original = wireText(result.private_key_alias ?? "");
  if (referenceOnly) {
    // Consent to metadata transfer cannot turn a corrupt portable key into a
    // successful reference record. Only explicit empty metadata or a recognized
    // non-exportable device reference may take this path.
    if (result.key_status === 'portable' || (original ? passkeyKeyMaterialHint(original) !== 'device-reference' : result.key_status !== 'reference')) invalidNearby('passkey-reference-source');
    result.private_key_alias = ""; result.key_status = "reference";
  }
  else {
    const material = parsePortablePasskeyPrivateKey(original);
    if (!portablePasskeyKeyMatchesAlgorithm(material, algorithm)) invalidNearby("passkey-private-key");
    // Android's wire decoder expects standard base64. DER bytes are unchanged.
    result.private_key_alias = material.pkcs8Base64; result.key_status = "portable";
    if (!wireText(result.public_key ?? "").trim()) result.public_key = await derivedPublic(original, algorithm);
  }
  validateNearbyPasskeyMetadata(result);
  await verifyNearbyPasskey(result);
  return result;
}

export async function verifyNearbyPasskey(payload: Record<string, unknown>): Promise<void> {
  validateNearbyPasskeyMetadata(payload);
  const key = wireText(payload.private_key_alias); const algorithm = payload.public_key_algorithm as number;
  try {
    await passkeySpki(wireText(payload.public_key), algorithm);
    if (payload.key_status === "reference") { if (key) invalidNearby("passkey-reference-has-key"); }
    else { if (!key) invalidNearby("passkey-portable-key-missing"); await signatureMatches(key, wireText(payload.public_key), algorithm); }
  } catch { invalidNearby("passkey-key-verification"); }
}

/** Merge proof covers both identities and public keys. Metadata-only input can
 * never erase the local private key, reduce its counter, or change known BE. */
export async function retainNearbyPasskey(incoming: Record<string, unknown>, previous: Record<string, unknown>): Promise<Record<string, unknown>> {
  await verifyNearbyPasskey(incoming);
  const old = await prepareNearbyPasskey(previous, previous.key_status === "reference");
  const result = cloneLosslessJson(incoming);
  const algorithm = incoming.public_key_algorithm as number;
  if (old.public_key_algorithm !== algorithm || normalizeCredentialId(wireText(old.credential_id)) !== normalizeCredentialId(wireText(incoming.credential_id)) || wireText(old.rp_id).toLowerCase() !== wireText(incoming.rp_id).toLowerCase()) invalidNearby("passkey-identity-conflict");
  if (normalizeCredentialId(wireText(old.user_id)) !== normalizeCredentialId(wireText(incoming.user_id))) invalidNearby('passkey-user-conflict');
  const left = await passkeySpki(wireText(old.public_key), algorithm);
  const right = await passkeySpki(wireText(incoming.public_key), algorithm);
  if (left.length !== right.length || left.some((value, index) => value !== right[index])) invalidNearby("passkey-public-conflict");
  if (incoming.backup_eligible != null && incoming.backup_eligible !== (old.backup_eligible !== false)) invalidNearby("passkey-backup-conflict");
  for (const field of ["backup_eligible", "backup_state"]) if (result[field] == null && old[field] != null) result[field] = old[field];
  const before = wireInteger(old.sign_count ?? 0), after = wireInteger(incoming.sign_count ?? 0);
  result.sign_count = jsonNumber((before > after ? before : after).toString());
  // For the same key, retain exact local key representation and identity strings.
  if (old.key_status === "portable") { result.private_key_alias = previous.private_key_alias; result.key_status = "portable"; }
  else if (incoming.key_status === 'reference') result.private_key_alias = previous.private_key_alias;
  result.credential_id = previous.credential_id; result.rp_id = previous.rp_id; result.user_id = previous.user_id;
  // The retained value is local storage data and may contain a device alias.
  // Verify its outgoing projection so the alias never enters the wire payload.
  await prepareNearbyPasskey(result, result.key_status === 'reference');
  return result;
}
