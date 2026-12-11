export type PasskeyRegistrationAlgorithm = -7 | -257;

/** Only these writers preserve both the signing key and the extension bundle. */
export function passkeyRegistrationTargetSupportsPrf(kind: string): boolean {
  return kind === "local" || kind === "mdbx2" || kind === "keepass";
}

/** Honor the RP preference order within the selected store's supported formats. */
export function selectPasskeyRegistrationAlgorithm(algorithms: readonly number[], source: string = "local"): PasskeyRegistrationAlgorithm | undefined {
  if (!["local", "mdbx2", "keepass", "bitwarden"].includes(source)) return undefined;
  return algorithms.find((algorithm): algorithm is PasskeyRegistrationAlgorithm =>
    algorithm === -7 || algorithm === -257 && source !== "bitwarden");
}
