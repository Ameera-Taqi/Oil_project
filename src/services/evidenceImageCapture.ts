import type {
  EvidenceImageMetadata, EvidenceInspectionMode, ReportAttachment, ReportSectionKey,
} from '../domain/preJobReport';

export interface EvidenceMetadataInput {
  readonly captureId: string;
  readonly assetId: string;
  readonly componentId?: string;
  readonly assessmentId: string;
  readonly assessmentReference: string;
  readonly planId: string;
  readonly planReference: string;
  readonly capturedAtMs: number;
  readonly inspectionMode: EvidenceInspectionMode;
  readonly caption: string;
  readonly simulationId?: string | null;
}

export interface EvidenceImageOptions {
  readonly name?: string;
  readonly kind?: 'evidence' | 'chart' | 'supporting';
  readonly sectionKey?: ReportSectionKey;
  readonly maxBytes?: number;
}

export interface CanvasCompressionOptions {
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly quality?: number;
  readonly minQuality?: number;
  readonly maxBytes?: number;
  readonly mediaType?: 'image/jpeg' | 'image/png';
}

const MODES: ReadonlyArray<EvidenceInspectionMode> = [
  'desktop', 'virtual_reality', 'augmented_reality', 'unknown',
];

function required(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`Evidence metadata ${field} is required.`);
  return normalized;
}

export function validateEvidenceImageMetadata(value: EvidenceImageMetadata): void {
  required(value.captureId, 'captureId');
  required(value.assetId, 'assetId');
  if (value.componentId !== undefined) required(value.componentId, 'componentId');
  required(value.assessmentId, 'assessmentId');
  required(value.assessmentReference, 'assessmentReference');
  required(value.planId, 'planId');
  required(value.planReference, 'planReference');
  required(value.caption, 'caption');
  if (!Number.isFinite(value.capturedAtMs) || value.capturedAtMs < 0) {
    throw new Error('Evidence metadata capturedAtMs must be a non-negative finite timestamp.');
  }
  if (!MODES.includes(value.inspectionMode)) throw new Error('Evidence metadata inspectionMode is invalid.');
  if (value.simulationId !== null) required(value.simulationId, 'simulationId');
}

export function createEvidenceImageMetadata(input: EvidenceMetadataInput): EvidenceImageMetadata {
  const metadata: EvidenceImageMetadata = {
    captureId: input.captureId.trim(),
    assetId: input.assetId.trim(),
    ...(input.componentId === undefined ? {} : { componentId: input.componentId.trim() }),
    assessmentId: input.assessmentId.trim(),
    assessmentReference: input.assessmentReference.trim(),
    planId: input.planId.trim(),
    planReference: input.planReference.trim(),
    capturedAtMs: input.capturedAtMs,
    inspectionMode: input.inspectionMode,
    caption: input.caption.trim(),
    simulationId: input.simulationId?.trim() || null,
  };
  validateEvidenceImageMetadata(metadata);
  return Object.freeze(metadata);
}

function parseDataUrl(dataUrl: string): { mediaType: string; byteLength: number } {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  if (!match) throw new Error('Evidence image must be a base64 JPEG, PNG, or WebP data URL.');
  const padding = match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0;
  return { mediaType: match[1], byteLength: Math.floor(match[2].length * 3 / 4) - padding };
}

export function evidenceDataUrlByteLength(dataUrl: string): number {
  return parseDataUrl(dataUrl).byteLength;
}

export function createEvidenceImageAttachment(
  dataUrl: string,
  metadata: EvidenceImageMetadata,
  options: EvidenceImageOptions = {},
): ReportAttachment {
  validateEvidenceImageMetadata(metadata);
  const image = parseDataUrl(dataUrl);
  const maxBytes = options.maxBytes ?? 2_500_000;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('Evidence image maxBytes must be positive.');
  if (image.byteLength > maxBytes) {
    throw new Error(`Evidence image exceeds the ${maxBytes}-byte attachment limit.`);
  }
  return Object.freeze({
    id: metadata.captureId,
    name: options.name?.trim() || `${metadata.captureId}.${image.mediaType === 'image/png' ? 'png' : 'jpg'}`,
    mediaType: image.mediaType,
    description: metadata.caption,
    contentRef: dataUrl,
    capturedAtMs: metadata.capturedAtMs,
    kind: options.kind ?? 'evidence',
    sectionKey: options.sectionKey ?? (options.kind === 'chart' ? 'sensor_evidence' : 'evidence_attachments'),
    evidence: structuredClone(metadata),
  });
}

function validDimension(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 1) throw new Error('Canvas dimensions must be positive.');
  return Math.floor(value);
}

/**
 * Capture only when requested by the caller. This never changes the renderer or requests
 * `preserveDrawingBuffer`; callers pass a canvas whose current frame is ready to copy.
 */
export function canvasToBoundedDataUrl(
  source: HTMLCanvasElement,
  options: CanvasCompressionOptions = {},
): string {
  if (source.width < 1 || source.height < 1) throw new Error('Cannot capture an empty canvas.');
  const maxWidth = validDimension(options.maxWidth, 1600);
  const maxHeight = validDimension(options.maxHeight, 1200);
  const mediaType = options.mediaType ?? 'image/jpeg';
  const maxBytes = options.maxBytes ?? 2_500_000;
  let quality = options.quality ?? 0.82;
  const minQuality = options.minQuality ?? 0.5;
  if (quality <= 0 || quality > 1 || minQuality <= 0 || minQuality > quality) {
    throw new Error('Canvas JPEG quality must be within (0, 1].');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('Canvas maxBytes must be positive.');

  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
  let width = Math.max(1, Math.round(source.width * scale));
  let height = Math.max(1, Math.round(source.height * scale));
  const canvas = source.ownerDocument.createElement('canvas');
  const render = (): string => {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A 2D canvas context is required for evidence capture.');
    context.drawImage(source, 0, 0, width, height);
    return canvas.toDataURL(mediaType, mediaType === 'image/jpeg' ? quality : undefined);
  };

  let dataUrl = render();
  for (let attempt = 0; evidenceDataUrlByteLength(dataUrl) > maxBytes && attempt < 8; attempt++) {
    if (mediaType === 'image/jpeg' && quality > minQuality) {
      quality = Math.max(minQuality, quality - 0.08);
    } else {
      width = Math.max(1, Math.round(width * 0.82));
      height = Math.max(1, Math.round(height * 0.82));
    }
    dataUrl = render();
  }
  if (evidenceDataUrlByteLength(dataUrl) > maxBytes) {
    throw new Error(`Canvas capture could not be compressed below ${maxBytes} bytes.`);
  }
  return dataUrl;
}

export function captureEvidenceCanvas(
  canvas: HTMLCanvasElement,
  metadata: EvidenceImageMetadata,
  captureOptions: CanvasCompressionOptions = {},
  attachmentOptions: EvidenceImageOptions = {},
): ReportAttachment {
  const dataUrl = canvasToBoundedDataUrl(canvas, captureOptions);
  return createEvidenceImageAttachment(dataUrl, metadata, {
    ...attachmentOptions,
    maxBytes: captureOptions.maxBytes ?? attachmentOptions.maxBytes,
  });
}
