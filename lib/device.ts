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
