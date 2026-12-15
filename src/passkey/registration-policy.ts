export type MlDsaAlgorithm = -48 | -49 | -50;
export type PasskeyRegistrationAlgorithm = -7 | -257 | -35 | -51 | MlDsaAlgorithm;

export function isMlDsa(algorithm: number): algorithm is MlDsaAlgorithm {
  return algorithm === -48 || algorithm === -49 || algorithm === -50;
}
export function ecCurve(algorithm: number) {
  return algorithm === -7 ? 'P-256' : algorithm === -35 || algorithm === -51 ? 'P-384' : undefined;
}
export function bitwardenCurve(algorithm: number) {
  return algorithm === -51 ? undefined : ecCurve(algorithm);
}
export function passkeyAlgorithmName(algorithm: number) {
  if (isMlDsa(algorithm)) return ({ [-48]: 'ML-DSA-44', [-49]: 'ML-DSA-65', [-50]: 'ML-DSA-87' })[algorithm];
  return ecCurve(algorithm) ? 'ECDSA' : algorithm === -8 ? 'EdDSA' : algorithm === -257 || algorithm === -37 ? 'RSA' : undefined;
}

/** Only these writers preserve both the signing key and the extension bundle. */
export function passkeyRegistrationTargetSupportsPrf(kind: string): boolean {
  return kind === "local" || kind === "mdbx2" || kind === "keepass";
}

/** Honor the RP preference order within the selected store's supported formats. */
export function selectPasskeyRegistrationAlgorithm(algorithms: readonly number[], source: string = "local"): PasskeyRegistrationAlgorithm | undefined {
  if (!["local", "mdbx2", "keepass", "bitwarden"].includes(source)) return undefined;
  return algorithms.find((algorithm): algorithm is PasskeyRegistrationAlgorithm =>
    source === "bitwarden" ? Boolean(bitwardenCurve(algorithm))
      : Boolean(ecCurve(algorithm)) || algorithm === -257 || isMlDsa(algorithm));
}
