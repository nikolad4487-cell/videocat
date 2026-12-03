export const aspectRatios = ['16:9', '9:16', '1:1'] as const;
export type AspectRatio = (typeof aspectRatios)[number];
export type Resolution = 720 | 1080;
export type VideoFormat = { ratio: AspectRatio; resolution: Resolution };

export const defaultFormat: VideoFormat = { ratio: '16:9', resolution: 1080 };

export function parseFormat(value: unknown): VideoFormat | undefined {
  if (value === undefined) return defaultFormat;
  if (!value || typeof value !== 'object' || !('ratio' in value) || !('resolution' in value)) return undefined;
  const ratio = aspectRatios.find(option => option === value.ratio);
  if (!ratio || (value.resolution !== 720 && value.resolution !== 1080)) return undefined;
  return { ratio, resolution: value.resolution };
}

export function dimensions({ ratio, resolution }: VideoFormat) {
  const longSide = resolution * 16 / 9;
  return {
    width: ratio === '16:9' ? longSide : resolution,
    height: ratio === '9:16' ? longSide : resolution,
  };
}
