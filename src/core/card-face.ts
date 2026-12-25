import type { CardFaceConfig, CardFaceLayout } from './model';

export const CARD_FACE_LAYOUTS = ['Brand', 'Bank', 'Ticket', 'Poster', 'Badge', 'Rail'] as const satisfies readonly CardFaceLayout[];

/** Android CardFaceAttachment.isValidAttachmentName. Resolve names only within the owning item. */
export function isValidCardFaceAttachmentName(name: string): boolean {
  return typeof name === 'string' && name.length > 0 && name.length <= 255 && name.trim() === name &&
    name !== '.' && !name.includes('..') && !/[\\/:\x00-\x1f\x7f-\x9f]/.test(name);
}

const ranges = { brightness: [50, 150], blur: [0, 100], weight: [300, 900], width: [50, 150] } as const;
const switches = ['showBrandIcon', 'hideSubtitle', 'hideFooterStart', 'hideFooterEnd', 'autoMatch'] as const;

function invalid(): never { throw new Error('卡面版本或字段不兼容，仅可安全查看。'); }

// Exact numeric tokens belong to the source JSON. They cannot be structured-cloned
// into a vault item. The provider patches projected fields over the original data.
function hasRawNumber(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if ((JSON as typeof JSON & { isRawJSON?: (node: unknown) => boolean }).isRawJSON?.(value)) return true;
  return Object.values(value).some(hasRawNumber);
}

export function readCardFaceConfig(value: unknown): CardFaceConfig | null | undefined {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) === null && 'rawJSON' in value) return invalid();
  const raw = value as Record<string, unknown>;
  const name = raw.imageAttachmentName;
  if (name != null && name !== '' && (typeof name !== 'string' || !isValidCardFaceAttachmentName(name))) return invalid();
  const mode = raw.displayMode === undefined ? 'ALL' : raw.displayMode;
  if (mode !== 'ALL' && mode !== 'CARD_NUMBER_ONLY' && mode !== 'HIDDEN') return invalid();
  if (raw.layout !== undefined && !CARD_FACE_LAYOUTS.some(layout => raw.layout === layout)) return invalid();
  for (const key of switches) if (raw[key] !== undefined && typeof raw[key] !== 'boolean') return invalid();
  const result: CardFaceConfig = {
    ...Object.fromEntries(Object.entries(raw).filter(([, field]) => !hasRawNumber(field))),
    displayMode: mode, showBrandIcon: raw.showBrandIcon !== false
  };
  if (name === '') result.imageAttachmentName = null;
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const number = raw[key];
    if (number === undefined) continue;
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < -2147483648 || number > 2147483647) return invalid();
    result[key] = Math.max(min, Math.min(max, number));
  }
  return result;
}

/** A pre-template image is manual. A new face uses Android's matched brand layout. */
export function resolveCardFaceConfig(face?: CardFaceConfig | null): Required<CardFaceConfig> {
  const checked = readCardFaceConfig(face);
  const imageAttachmentName = checked?.imageAttachmentName ?? null;
  return {
    ...checked, imageAttachmentName, displayMode: checked?.displayMode ?? 'ALL', showBrandIcon: checked?.showBrandIcon ?? true,
    hideSubtitle: checked?.hideSubtitle ?? false, hideFooterStart: checked?.hideFooterStart ?? false,
    hideFooterEnd: checked?.hideFooterEnd ?? false, autoMatch: checked?.autoMatch ?? imageAttachmentName === null,
    brightness: checked?.brightness ?? 100, blur: checked?.blur ?? 0, weight: checked?.weight ?? 550, width: checked?.width ?? 100,
    layout: checked?.layout ?? (imageAttachmentName === null ? 'Brand' : 'Bank')
  };
}

export function editCardFaceConfig(original: CardFaceConfig | null | undefined, edits: Partial<CardFaceConfig> | null): CardFaceConfig | null {
  if (edits === null) return null;
  const updated = readCardFaceConfig({ ...original, ...edits })!;
  if (!original) return updated;
  const defaults = resolveCardFaceConfig({ imageAttachmentName: updated.imageAttachmentName, displayMode: 'ALL', showBrandIcon: true });
  // The editor submits effective defaults. Preserve omitted keys whenever
  // their defaults have not changed, including a missing image name.
  for (const key of Object.keys(updated)) {
    if (!(key in original) && updated[key] === defaults[key] && !(key === 'imageAttachmentName' && updated[key])) delete updated[key];
  }
  return readCardFaceConfig(updated)!;
}
