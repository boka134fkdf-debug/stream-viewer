/** iPhone / iPad (iPadOS reports itself as MacIntel with touch). */
export function isAppleMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/** Desktop Safari (Chrome / Edge / Firefox / Android also mention "Safari" in the UA). */
export function isDesktopSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  return /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
}

export const isApple = () => isAppleMobile() || isDesktopSafari();

/** 4K / UHD streams are usually HEVC, which Apple devices only decode through the native player. */
export function isUhd(item: { label?: string; resolution?: string }): boolean {
  const text = `${item.label ?? ""} ${item.resolution ?? ""}`;
  if (/\b(4k|uhd|2160p?)\b/i.test(text)) return true;
  const m = /(\d{3,4})\s*x\s*(\d{3,4})/i.exec(item.resolution ?? "");
  return !!m && (Number(m[2]) >= 2160 || Number(m[1]) >= 3840);
}

/** True for Full HD (1080p), 2K/QHD (1440p), and 4K/UHD (2160p+) streams. */
export function isHighRes(item: { label?: string; resolution?: string }): boolean {
  const text = `${item.label ?? ""} ${item.resolution ?? ""}`;
  if (/\b(fhd|1080p?|2k|qhd|1440p?|4k|uhd|2160p?)\b/i.test(text)) return true;
  const m = /(\d{3,4})\s*x\s*(\d{3,4})/i.exec(item.resolution ?? "");
  return !!m && (Number(m[1]) >= 1920 || Number(m[2]) >= 1080);
}
