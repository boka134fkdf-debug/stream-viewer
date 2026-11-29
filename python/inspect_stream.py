"""
inspect_stream.py - find out WHY a stream will not play on iPhone.

Downloads the playlist and the first segment of a stream (using the synced
segments from the API), then reports:
  - HTTP status / Content-Type the source sends
  - what the segment bytes really are (MPEG-TS, fMP4, or disguised as PNG/JPEG/GIF)
  - the codecs (via ffprobe, if installed)

Usage:
    python inspect_stream.py <stream_id>
    python inspect_stream.py <stream_id> --segment 5     # inspect another segment
"""

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urljoin

import httpx

from security import decrypt_url

API_BASE_URL = os.environ.get(
    "STREAM_API_BASE_URL",
    "https://accounting-helper-service.fastapicloud.dev/api/external",
).rstrip("/")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


def sniff(data: bytes) -> str:
    if len(data) >= 377 and data[0] == 0x47 and data[188] == 0x47 and data[376] == 0x47:
        return "MPEG-TS (clean, starts with sync byte)"
    if data[4:8] in (b"ftyp", b"styp", b"moof", b"moov"):
        return f"fMP4 / MP4 ({data[4:8].decode()})"
    magic = {
        b"\x89PNG": "PNG image header",
        b"GIF8": "GIF image header",
        b"\xff\xd8\xff": "JPEG image header",
        b"RIFF": "RIFF/WebP",
    }
    for sig, name in magic.items():
        if data.startswith(sig):
            # look for MPEG-TS hidden after a fake image header
            for i in range(0, min(len(data) - 376, 8192)):
                if data[i] == 0x47 and data[i + 188] == 0x47 and data[i + 376] == 0x47:
                    return f"DISGUISED: {name}, real MPEG-TS starts at byte {i}  <-- iOS native cannot play this"
            return f"DISGUISED: {name} (no TS found in first 8 KB)"
    for i in range(1, min(len(data) - 376, 8192)):
        if data[i] == 0x47 and data[i + 188] == 0x47 and data[i + 376] == 0x47:
            return f"PREFIXED: MPEG-TS starts at byte {i}, not 0  <-- iOS native cannot play this"
    return "UNKNOWN (neither TS nor fMP4); maybe encrypted (AES-128) or not media"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("stream_id")
    ap.add_argument("--segment", type=int, default=0, help="index of the segment to inspect")
    args = ap.parse_args()

    with httpx.Client(headers={"User-Agent": UA}, follow_redirects=True, timeout=30) as c:
        items = c.get(f"{API_BASE_URL}/streams", params={"page": 1, "page_size": 100}).json()
        items = items.get("items", items) if isinstance(items, dict) else items
        item = next((x for x in items if str(x.get("id")) == args.stream_id), None)
        if not item:
            print("Stream id not found in the first 100 streams")
            return 1
        referer = decrypt_url(item["url"]) if item.get("url") else None
        print(f"label={item.get('label')} resolution={item.get('resolution')} referer={referer}")

        seg = item.get("segments")
        if not seg:
            r = c.get(f"{API_BASE_URL}/streams/{args.stream_id}/segments")
            r.raise_for_status()
            j = r.json()
            seg = j.get("segments", j)
        playlist_url = decrypt_url(seg["segmentUrl"])
        seg_urls = [decrypt_url(u) for u in seg.get("segmentsUrl", [])]
        print(f"playlist: {playlist_url}\nsegments synced: {len(seg_urls)}")

        headers = {"Referer": referer} if referer else {}
        pl = c.get(playlist_url, headers=headers)
        print(f"\n--- playlist HTTP {pl.status_code}, Content-Type: {pl.headers.get('content-type')}")
        head = pl.text.splitlines()[:14]
        print("\n".join(head))
        for line in pl.text.splitlines():
            if line.startswith("#EXT-X-KEY") and "METHOD=NONE" not in line:
                print(f"\n!! Playlist is ENCRYPTED: {line}")
            if "CODECS=" in line:
                print("codecs:", re.search(r'CODECS="([^"]+)"', line).group(1))

        if not seg_urls:
            print("No segments synced; nothing to download")
            return 1
        url = seg_urls[min(args.segment, len(seg_urls) - 1)]
        print(f"\n--- segment: {url}")
        r = c.get(url, headers=headers)
        data = r.content
        print(f"HTTP {r.status_code}, Content-Type: {r.headers.get('content-type')}, {len(data)} bytes")
        print("first 16 bytes:", data[:16].hex(" "))
        print("format:", sniff(data))

        ffprobe = shutil.which("ffprobe")
        if ffprobe:
            with tempfile.NamedTemporaryFile(suffix=".bin", delete=False) as f:
                f.write(data)
            print("\n--- ffprobe")
            subprocess.run(
                [ffprobe, "-v", "error", "-show_entries",
                 "stream=codec_type,codec_name,profile,level,pix_fmt,width,height,sample_rate",
                 "-of", "default=nw=1", f.name]
            )
            os.unlink(f.name)
        else:
            print("\n(install ffmpeg to also see the video/audio codecs)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
