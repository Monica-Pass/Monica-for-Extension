import { evaluateVerifiedPrf, serializePrfValues, validatePrfValues, type PasskeyPrfValues } from './assertion-extensions';
import { extensionBase64, type PasskeyExtensionMaterial } from './extension-material';

export interface PasskeyRegistrationPrf { eval?: PasskeyPrfValues }
export interface PasskeyRegistrationPrfResult { enabled: boolean; results?: PasskeyPrfValues }

function readPrf(value: unknown, readInputs: (input: unknown) => PasskeyPrfValues): PasskeyRegistrationPrf | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new DOMException('Invalid PRF inputs', 'DataError');
  const prf = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(prf, 'evalByCredential'))
    throw new DOMException('evalByCredential is only supported during authentication', 'NotSupportedError');
  if (Object.keys(prf).some(key => key !== 'eval')) throw new DOMException('Invalid PRF inputs', 'DataError');
  return prf.eval === undefined ? {} : { eval: readInputs(prf.eval) };
}

export function serializeRegistrationPrf(value: unknown) { return readPrf(value, serializePrfValues); }
export function validateRegistrationPrf(value: unknown) { return readPrf(value, validatePrfValues); }

function newPrfSeed() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try { return extensionBase64(bytes); }
  finally { bytes.fill(0); }
}

export async function prepareRegistrationPrf(value: unknown, canStore: boolean, userVerified: boolean):
  Promise<{ client: PasskeyRegistrationPrfResult; material?: PasskeyExtensionMaterial } | undefined> {
  const request = validateRegistrationPrf(value);
  if (!request) return undefined;
  if (!canStore) return { client: { enabled: false } };
  if (!userVerified) throw new DOMException('Passkey PRF requires user verification', 'NotAllowedError');
  const hmacCredentials = { algorithm: 'hmac-sha256' as const, credWithUV: newPrfSeed(), credWithoutUV: newPrfSeed() };
  const results = request.eval && await evaluateVerifiedPrf(hmacCredentials.credWithUV, request.eval);
  return { client: { enabled: true, ...(results ? { results } : {}) }, material: { hmacCredentials } };
}
