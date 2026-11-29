/** Static advice only: never derive UI text from a challenge, credential or RP. */
export const PASSKEY_REFRESH_GUIDANCE = '扩展已更新或重新加载，此页面与 Monica 的连接已失效。请先保存网页中未提交的内容，再刷新当前网站页面并重试。';
export const PASSKEY_WEBSITE_GUIDANCE = '若网站仍拒绝登录，请先用原设备或其他方式登录网站，再在网站的安全设置中重新注册 Passkey。修改本地签名计数不能修复网站记录。';

export function extensionContextUnavailable(): boolean {
  try { return typeof chrome === 'undefined' || !chrome.runtime?.id; }
  catch { return true; }
}

export function isInvalidatedExtensionError(error: unknown): boolean {
  return extensionContextUnavailable() || error instanceof Error && /extension context invalidated/i.test(error.message);
}

export function passkeyFailureGuidance(code?: string): string {
  switch (code) {
    case 'PASSKEY_COMMIT_UNKNOWN':
      return '保存结果尚未确认。请保留当前密码库，并先检查网站和 Monica 中是否已有此 Passkey；不要删除记录或重复注册。';
    case 'PASSKEY_EXCLUDED':
      return '网站已排除此凭据。请尝试使用已有 Passkey 登录，或在网站安全设置中管理已注册凭据。';
    case 'PASSKEY_CANCELLED':
      return '操作已取消。需要继续时，请从网站重新发起请求。';
    case 'VAULT_LOCKED':
    case 'VAULT_HELLO_REQUIRED':
      return '请打开 Monica 确认密码库已解锁，再从网站重新发起请求。';
    case 'PASSKEY_UNAVAILABLE':
      return '请在 Monica 中检查此 Passkey 的使用状态、私钥和密码源连接，也可选择网站支持的其他登录方式。';
    default:
      return '请检查 Monica 中的 Passkey 使用状态和密码源连接。若问题持续，请记录浏览器版本和失败步骤，勿提供私钥或密码。';
  }
}
