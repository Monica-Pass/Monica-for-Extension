export interface PopupUnlockStateHooks {
  getInitializeRevision(): number;
  isBusy(): boolean;
  setUnlocking(value: boolean): void;
  setHelloUnlocking(value: boolean): void;
  clearHelloPoll(): void;
  clearStatus(): void;
  clearPassword(): void;
  clearHelp(): void;
  reinitialize(): Promise<void>;
  handleError(cause: unknown, kind: "password" | "hello", isCurrent: boolean): void;
}

/** Keeps password and Hello unlock busy state synchronized across session takeovers and relocks. */
export function createPopupUnlockController(hooks: PopupUnlockStateHooks) {
  let unlockOperation = 0;
  let helloUnlockOperation = 0;

  function resetBusy(): void {
    unlockOperation += 1;
    helloUnlockOperation += 1;
    hooks.setUnlocking(false);
    hooks.setHelloUnlocking(false);
  }

  async function runUnlock(kind: "password" | "hello", action: () => Promise<unknown>): Promise<boolean> {
    if (hooks.isBusy()) return false;
    const revision = hooks.getInitializeRevision();
    const operation = kind === "password" ? ++unlockOperation : ++helloUnlockOperation;
    const setBusy = kind === "password" ? hooks.setUnlocking : hooks.setHelloUnlocking;
    const isCurrentOperation = () => operation === (kind === "password" ? unlockOperation : helloUnlockOperation);
    setBusy(true);
    if (kind === "hello") hooks.clearHelloPoll();
    hooks.clearStatus();
    try {
      await action();
      if (revision !== hooks.getInitializeRevision()) return false;
      hooks.clearPassword();
      hooks.clearHelp();
      await hooks.reinitialize();
      return true;
    } catch (cause) {
      hooks.handleError(cause, kind, revision === hooks.getInitializeRevision());
      return false;
    } finally {
      if (isCurrentOperation()) setBusy(false);
    }
  }

  return { resetBusy, runUnlock };
}
