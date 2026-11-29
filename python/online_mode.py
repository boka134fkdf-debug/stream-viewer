"""
online_mode.py

Web player that plays streams from the segments already synced to the API
(see sync_segments.py) instead of scraping the source page every time.

Flow on play:
  1. GET /streams                      -> list for the sidebar
  2. segments for the stream           -> item["segments"] or GET /streams/{id}/segments
  3. decrypt segmentUrl / segmentsUrl  -> real playlist + segment URLs
  4. proxy the playlist (rewritten) to hls.js, with the right Referer

Run:
    python online_mode.py
"""

import asyncio
import inspect
import os
import re
import webbrowser
from urllib.parse import quote, urljoin

import httpx
from aiohttp import web

from security import decrypt_url
from stream_worker import StreamAPIClient

API_BASE_URL = os.environ.get(
    "STREAM_API_BASE_URL",
    "https://accounting-helper-service.fastapicloud.dev/api/external",
)

HTML_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Stream List - Online Mode</title>
  <script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0d0f12;
      color: #e5e7eb;
      font-family: system-ui, -apple-system, sans-serif;
      min-height: 100vh;
      padding: 20px;
    }
    .layout {
      max-width: 1320px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 360px;
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 960px) {
      .layout { grid-template-columns: 1fr; }
    }
    .panel {
      background: #161a20;
      border: 1px solid #262c36;
      border-radius: 12px;
      overflow: hidden;
    }
    video {
      width: 100%;
      aspect-ratio: 16 / 9;
      background: #000;
      display: block;
    }
    .player-bar {
      padding: 14px 18px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 14px;
      color: #9ca3af;
    }
    .sidebar-header {
      padding: 14px 16px;
      border-bottom: 1px solid #262c36;
      font-weight: 600;
      font-size: 15px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .stream-list {
      max-height: 75vh;
      overflow-y: auto;
    }
    .stream-item {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 0;
      border-bottom: 1px solid #202630;
      color: inherit;
      padding: 12px 16px;
      cursor: pointer;
      display: block;
    }
    .stream-item:hover { background: #1d222b; }
    .stream-item.active { background: #1e293b; border-left: 3px solid #60a5fa; }
    .item-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .badge {
      background: #1f2937;
      color: #60a5fa;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .badge.online { color: #34d399; }
    .sub {
      font-size: 12px;
      color: #9ca3af;
      word-break: break-all;
    }
  </style>
</head>
<body>
  <div class="layout">
    <div class="panel">
      <video id="video" controls autoplay playsinline></video>
      <div class="player-bar">
        <span id="status">Select a stream on the right to play</span>
        <span class="badge online" id="active-label">ONLINE</span>
      </div>
    </div>

    <div class="panel">
      <div class="sidebar-header">
        <span>Streams (online mode)</span>
        <span class="sub" id="count">0</span>
      </div>
      <div class="stream-list" id="stream-list"></div>
    </div>
  </div>

  <script>
    const video = document.getElementById("video");
    const statusEl = document.getElementById("status");
    const activeLabelEl = document.getElementById("active-label");
    const listEl = document.getElementById("stream-list");
    const countEl = document.getElementById("count");
    let hlsInstance = null;

    function playProxiedM3u8(m3u8Url, streamId) {
      const proxied = "/proxy?url=" + encodeURIComponent(m3u8Url) + "&sid=" + encodeURIComponent(streamId);
      if (hlsInstance) {
        hlsInstance.destroy();
        hlsInstance = null;
      }

      if (Hls.isSupported()) {
        hlsInstance = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsInstance.loadSource(proxied);
        hlsInstance.attachMedia(video);
        hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
          statusEl.textContent = "Playing stream";
          video.play().catch(() => {
            statusEl.textContent = "Ready — click play to start";
          });
        });
        hlsInstance.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            statusEl.textContent = "Playback error: " + data.details;
          }
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = proxied;
        video.play().catch(() => {});
      } else {
        statusEl.textContent = "HLS is not supported in this browser.";
      }
    }

    async function selectStream(item, btnEl) {
      document.querySelectorAll(".stream-item").forEach(el => el.classList.remove("active"));
      btnEl.classList.add("active");
      activeLabelEl.textContent = item.label || item.resolution || "STREAM";
      statusEl.textContent = "Loading synced segments for " + item.id + "...";

      try {
        const res = await fetch("/api/streams/" + encodeURIComponent(item.id) + "/online");
        const data = await res.json();
        if (!res.ok) {
          statusEl.textContent = "Failed: " + (data.error || res.status);
          return;
        }
        statusEl.textContent = "Loading playlist (" + data.segments_count + " segments)...";
        playProxiedM3u8(data.playlist_url, data.id);
      } catch (err) {
        statusEl.textContent = "Request error: " + err;
      }
    }

    async function loadStreams() {
      statusEl.textContent = "Loading stream list...";
      const res = await fetch("/api/streams");
      const data = await res.json();
      const items = data.items || [];
      countEl.textContent = items.length + " items";
      listEl.innerHTML = "";

      items.forEach((item, idx) => {
        const btn = document.createElement("button");
        btn.className = "stream-item";
        btn.innerHTML = `
          <div class="item-top">
            <strong>#${idx + 1} · ${item.resolution || "unknown"}</strong>
            <span class="badge">${item.label || "N/A"}</span>
          </div>
          <div class="sub">id: ${item.id}</div>
          <div class="sub">status: ${item.status || "unknown"} · ${item.created_at || ""}</div>
        `;
        btn.addEventListener("click", () => selectStream(item, btn));
        listEl.appendChild(btn);
      });

      statusEl.textContent = items.length ? "Select a stream to play" : "No streams found";
    }

    loadStreams();
  </script>
</body>
</html>
"""

URI_ATTR_RE = re.compile(r'URI="([^"]+)"')


async def _maybe_await(result):
    return await result if inspect.isawaitable(result) else result


async def fetch_stream_items(
    api_base_url: str,
    http_client: httpx.AsyncClient,
    page: int = 1,
    page_size: int = 100,
) -> list[dict]:
    streams_url = f"{api_base_url.rstrip('/')}/streams"
    resp = await http_client.get(streams_url, params={"page": page, "page_size": page_size})
    resp.raise_for_status()
    payload = resp.json()
    if isinstance(payload, dict):
        return payload.get("items", [])
    if isinstance(payload, list):
        return payload
    return []


async def fetch_segments(
    api_base_url: str, http_client: httpx.AsyncClient, stream_id: str, item: dict
) -> dict | None:
    """
    Get the synced (encrypted) segments for a stream.
    Uses item["segments"] when the list endpoint already returns it,
    otherwise calls GET /streams/{id}/segments.
    Returns {"segmentUrl": str, "segmentsUrl": [str, ...]} or None.
    """
    segments = item.get("segments")

    if not segments:
        url = f"{api_base_url.rstrip('/')}/streams/{stream_id}/segments"
        resp = await http_client.get(url)
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        payload = resp.json()
        segments = payload.get("segments", payload) if isinstance(payload, dict) else None

    if not isinstance(segments, dict) or not segments.get("segmentUrl"):
        return None
    return {
        "segmentUrl": segments["segmentUrl"],
        "segmentsUrl": segments.get("segmentsUrl") or [],
    }


def rewrite_m3u8(playlist_text: str, base_url: str, stream_id: str) -> str:
    sid = quote(stream_id, safe="")

    def proxied(uri: str) -> str:
        return f"/proxy?url={quote(urljoin(base_url, uri), safe='')}&sid={sid}"

    rewritten: list[str] = []
    for line in playlist_text.splitlines():
        stripped = line.strip()
        if not stripped:
            rewritten.append(line)
        elif stripped.startswith(("#EXT-X-MAP:", "#EXT-X-KEY:")) and 'URI="' in stripped:
            rewritten.append(
                URI_ATTR_RE.sub(
                    lambda m: m.group(0) if m.group(1).startswith("data:") else f'URI="{proxied(m.group(1))}"',
                    stripped,
                )
            )
        elif stripped.startswith("#"):
            rewritten.append(line)
        else:
            rewritten.append(proxied(stripped))
    return "\n".join(rewritten)


def create_app(api_base_url: str, api_client: StreamAPIClient | None = None) -> web.Application:
    # stream_id -> {"playlist_url", "segments", "referer"}
    online_cache: dict[str, dict] = {}
    http_client = httpx.AsyncClient(
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
        follow_redirects=True,
        timeout=30.0,
    )

    async def index(_: web.Request) -> web.Response:
        return web.Response(text=HTML_PAGE, content_type="text/html")

    async def list_streams_route(_: web.Request) -> web.Response:
        items = await fetch_stream_items(api_base_url, http_client)
        return web.json_response({"items": items})

    async def online_stream_route(request: web.Request) -> web.Response:
        stream_id = request.match_info["stream_id"]
        items = await fetch_stream_items(api_base_url, http_client)
        item = next((x for x in items if str(x.get("id")) == stream_id), None)
        if not item:
            return web.json_response({"error": "Stream ID not found"}, status=404)

        try:
            segments = await fetch_segments(api_base_url, http_client, stream_id, item)
        except httpx.HTTPError as exc:
            return web.json_response({"error": f"Segments API error: {exc}"}, status=502)

        if not segments:
            return web.json_response(
                {"error": "No synced segments for this stream. Run sync_segments.py first."},
                status=404,
            )

        try:
            playlist_url = decrypt_url(segments["segmentUrl"])
            segment_urls = [decrypt_url(s) for s in segments["segmentsUrl"]]
        except Exception as exc:  # noqa: BLE001
            return web.json_response({"error": f"Decrypt failed: {exc}"}, status=500)

        # The Referer used when the stream was scraped is the (decrypted) page url.
        referer = None
        if item.get("url"):
            try:
                referer = decrypt_url(item["url"])
            except Exception:  # noqa: BLE001
                referer = None

        online_cache[stream_id] = {
            "playlist_url": playlist_url,
            "segments": segment_urls,
            "referer": referer,
        }
        return web.json_response(
            {
                "id": stream_id,
                "playlist_url": playlist_url,
                "segments_count": len(segment_urls),
            }
        )

    async def proxy(request: web.Request) -> web.StreamResponse:
        target_url = request.query.get("url", "")
        if not target_url:
            raise web.HTTPBadRequest(text="Missing url parameter")

        entry = online_cache.get(request.query.get("sid", ""))
        referer = entry["referer"] if entry else None
        req_headers = {"Referer": referer} if referer else {}

        if ".m3u8" in target_url.split("?")[0]:
            resp = await http_client.get(target_url, headers=req_headers)
            resp.raise_for_status()
            return web.Response(
                text=rewrite_m3u8(resp.text, str(resp.url), request.query.get("sid", "")),
                content_type="application/vnd.apple.mpegurl",
            )

        req = http_client.build_request("GET", target_url, headers=req_headers)
        upstream = await http_client.send(req, stream=True)
        upstream.raise_for_status()

        stream_resp = web.StreamResponse(
            status=upstream.status_code,
            headers={
                "Content-Type": upstream.headers.get("Content-Type", "video/mp4"),
                "Cache-Control": "no-cache",
            },
        )
        await stream_resp.prepare(request)

        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                await stream_resp.write(chunk)
        finally:
            await upstream.aclose()

        await stream_resp.write_eof()
        return stream_resp

    async def on_cleanup(_: web.Application) -> None:
        await http_client.aclose()
        if api_client is not None:
            close_fn = getattr(api_client, "close", None) or getattr(api_client, "aclose", None)
            if callable(close_fn):
                await _maybe_await(close_fn())

    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/api/streams", list_streams_route)
    app.router.add_get("/api/streams/{stream_id}/online", online_stream_route)
    app.router.add_get("/proxy", proxy)
    app.on_cleanup.append(on_cleanup)
    return app


async def main(api_base_url: str) -> None:
    api_client = StreamAPIClient(api_base_url) if callable(StreamAPIClient) else None
    app = create_app(api_base_url, api_client=api_client)

    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 8080)
    await site.start()

    url = "http://127.0.0.1:8080"
    print(f"Online mode running at {url} — press Ctrl+C to stop")
    webbrowser.open(url)

    try:
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    try:
        asyncio.run(main(API_BASE_URL))
    except KeyboardInterrupt:
        pass
