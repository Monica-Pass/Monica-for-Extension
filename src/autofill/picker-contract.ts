import type { LoginSummaryPage } from './login-summaries';

export const AUTOFILL_PICKER_TTL_MS = 120_000;
export const AUTOFILL_PICKER_EXPIRED = '填写请求已失效，请返回网页重新选择输入框。';
export interface AutofillPickerPage extends LoginSummaryPage {
  origin: string;
  topOrigin: string;
  expiresAt: number;
}
export interface AutofillPickerFillResult {
  filledUsername: boolean;
  filledPassword: boolean;
  filledTotp: boolean;
  filledCustomFields: number;
  associated: boolean;
  associationError?: string;
}
