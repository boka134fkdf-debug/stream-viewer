import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function StrokeIcon({ size = 20, children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function PlayIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" {...props}>
      <path d="M7.5 4.86a1 1 0 0 1 1.52-.85l11.2 6.84a1 1 0 0 1 0 1.7l-11.2 6.84A1 1 0 0 1 7.5 18.54V4.86Z" />
    </svg>
  );
}

export function PauseIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" {...props}>
      <rect x="6" y="4.5" width="4.5" height="15" rx="1.4" />
      <rect x="13.5" y="4.5" width="4.5" height="15" rx="1.4" />
    </svg>
  );
}

export function NextTrackIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" {...props}>
      <path d="M5.5 5.4a1 1 0 0 1 1.54-.84l8.46 5.64a1 1 0 0 1 0 1.66l-8.46 5.64a1 1 0 0 1-1.54-.83V5.4Z" />
      <rect x="16.5" y="5" width="2.5" height="14" rx="1" />
    </svg>
  );
}

export function SkipBackIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M9.5 10.5v4M13.5 10.5h1a1.5 1.5 0 0 1 0 3h-1a1.5 1.5 0 0 1 0-3Z" strokeWidth={1.6} />
    </StrokeIcon>
  );
}

export function SkipForwardIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M9.5 10.5v4M13.5 10.5h1a1.5 1.5 0 0 1 0 3h-1a1.5 1.5 0 0 1 0-3Z" strokeWidth={1.6} />
    </StrokeIcon>
  );
}

export function VolumeIcon({ size = 20, muted = false, ...props }: IconProps & { muted?: boolean }) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      {muted ? (
        <path d="m22 9-6 6M16 9l6 6" />
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.8a9 9 0 0 1 0 12.4" />
        </>
      )}
    </StrokeIcon>
  );
}

export function FullscreenIcon({ size = 20, active = false, ...props }: IconProps & { active?: boolean }) {
  return (
    <StrokeIcon size={size} {...props}>
      {active ? (
        <>
          <path d="M8 3v3a2 2 0 0 1-2 2H3" />
          <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
          <path d="M3 16h3a2 2 0 0 1 2 2v3" />
          <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
        </>
      ) : (
        <>
          <path d="M4 9V5a1 1 0 0 1 1-1h4" />
          <path d="M15 4h4a1 1 0 0 1 1 1v4" />
          <path d="M20 15v4a1 1 0 0 1-1 1h-4" />
          <path d="M9 20H5a1 1 0 0 1-1-1v-4" />
        </>
      )}
    </StrokeIcon>
  );
}

export function TheaterIcon({ size = 20, active = false, ...props }: IconProps & { active?: boolean }) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.2" />
      {!active && <path d="M15.5 5v14" />}
    </StrokeIcon>
  );
}

export function PipIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="3" y="4.5" width="18" height="15" rx="2.2" />
      <rect x="11.5" y="11" width="7" height="5.5" rx="1" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function SearchIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </StrokeIcon>
  );
}

export function CloseIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M18 6 6 18M6 6l12 12" />
    </StrokeIcon>
  );
}

export function ChevronLeftIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="m15 18-6-6 6-6" />
    </StrokeIcon>
  );
}

export function ChevronRightIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="m9 18 6-6-6-6" />
    </StrokeIcon>
  );
}

export function ArrowLeftIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </StrokeIcon>
  );
}

export function HomeIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="m3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z" />
    </StrokeIcon>
  );
}

export function GridIcon({ size = 20, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </StrokeIcon>
  );
}

export function LockIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </StrokeIcon>
  );
}

export function SettingsIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </StrokeIcon>
  );
}

export function EyeIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </StrokeIcon>
  );
}

export function EyeOffIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M17.94 17.94A10.1 10.1 0 0 1 12 19.5C5.8 19.5 2 12 2 12a18.2 18.2 0 0 1 4.1-5.3" />
      <path d="M9.9 4.7A9.8 9.8 0 0 1 12 4.5c6.2 0 10 7.5 10 7.5a18.3 18.3 0 0 1-2.2 3.2" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <path d="m2 2 20 20" />
    </StrokeIcon>
  );
}

export function CheckIcon({ size = 14, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} strokeWidth={2.2} {...props}>
      <path d="M20 6 9 17l-5-5" />
    </StrokeIcon>
  );
}

export function RefreshIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" />
      <path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" />
      <path d="M21 3v5h-5M3 21v-5h5" />
    </StrokeIcon>
  );
}

export function CopyIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </StrokeIcon>
  );
}

export function ExternalLinkIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </StrokeIcon>
  );
}

export function AlertIcon({ size = 18, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4.5M12 16h.01" />
    </StrokeIcon>
  );
}

export function BookmarkIcon({ size = 16, filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <StrokeIcon size={size} {...props}>
      <path
        d="M6.5 4h11a1 1 0 0 1 1 1v15.5l-6.5-4.2-6.5 4.2V5a1 1 0 0 1 1-1Z"
        fill={filled ? "currentColor" : "none"}
      />
    </StrokeIcon>
  );
}

export function KeyboardIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.2" />
      <path d="M6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17 9.5h.01M7.5 14.5h9" />
    </StrokeIcon>
  );
}

export function TrashIcon({ size = 15, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </StrokeIcon>
  );
}

export function ShuffleIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M16 3h5v5" />
      <path d="M4 20 21 3" />
      <path d="M21 16v5h-5" />
      <path d="m15 15 6 6" />
      <path d="M4 4l5 5" />
    </StrokeIcon>
  );
}

export function MoonIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </StrokeIcon>
  );
}

export function RepeatIcon({ size = 16, ...props }: IconProps) {
  return (
    <StrokeIcon size={size} {...props}>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </StrokeIcon>
  );
}

export function AspectIcon({ size = 18, filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <StrokeIcon size={size} {...props}>
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
      {filled ? (
        <path d="M6.5 9.5h3M6.5 9.5v3M17.5 14.5h-3M17.5 14.5v-3" />
      ) : (
        <rect x="6.5" y="8.5" width="11" height="7" rx="1.2" opacity="0.65" />
      )}
    </StrokeIcon>
  );
}
