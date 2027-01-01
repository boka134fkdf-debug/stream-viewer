import unittest
from unittest.mock import AsyncMock, Mock, patch

import sync_segments


class PreflightFirstStreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_no_variants_requests_worker_retry_and_stops_before_sync(self):
        response = Mock(status_code=202)
        client = Mock()
        client.post = AsyncMock(return_value=response)

        with (
            patch.object(sync_segments, "decrypt_url", return_value="https://video.example/page"),
            patch.object(sync_segments, "get_handler", return_value=object()),
            patch.object(
                sync_segments,
                "scrape_and_select",
                new=AsyncMock(side_effect=RuntimeError(sync_segments.RETRY_MSG)),
            ),
            patch.object(sync_segments, "WORKER_API_BASE_URL", "https://worker.example"),
            patch.object(sync_segments, "SYNC_RETRY_CALLBACK_SECRET", "callback-secret"),
        ):
            should_stop = await sync_segments.preflight_first_stream(
                client, {"id": "stream-1", "url": "encrypted"}, retry_attempt=2
            )

        self.assertTrue(should_stop)
        client.post.assert_awaited_once_with(
            "https://worker.example/api/sync/retry",
            headers={"Authorization": "Bearer callback-secret"},
            json={
                "retry_attempt": 2,
                "stream_id": "stream-1",
                "error": sync_segments.RETRY_MSG,
                "stream_filter": "",
                "dry_run": False,
                "allow_av1": False,
            },
        )

    async def test_successful_preflight_does_not_request_worker_retry(self):
        client = Mock()
        client.post = AsyncMock()

        with (
            patch.object(sync_segments, "decrypt_url", return_value="https://video.example/page"),
            patch.object(sync_segments, "get_handler", return_value=object()),
            patch.object(
                sync_segments,
                "scrape_and_select",
                new=AsyncMock(return_value=([], {"child_url": "https://video.example/master.m3u8"})),
            ),
        ):
            should_stop = await sync_segments.preflight_first_stream(
                client, {"id": "stream-1", "url": "encrypted"}, retry_attempt=0
            )

        self.assertFalse(should_stop)
        client.post.assert_not_awaited()

    async def test_other_scrape_errors_do_not_request_worker_retry(self):
        client = Mock()
        client.post = AsyncMock()

        with (
            patch.object(sync_segments, "decrypt_url", return_value="https://video.example/page"),
            patch.object(sync_segments, "get_handler", return_value=object()),
            patch.object(
                sync_segments,
                "scrape_and_select",
                new=AsyncMock(side_effect=RuntimeError("Page fetch failed: 503")),
            ),
        ):
            with self.assertRaisesRegex(RuntimeError, "Page fetch failed: 503"):
                await sync_segments.preflight_first_stream(
                    client, {"id": "stream-1", "url": "encrypted"}, retry_attempt=0
                )

        client.post.assert_not_awaited()


class SyncProgressCallbackTests(unittest.IsolatedAsyncioTestCase):
    async def test_reports_stream_progress_to_worker(self):
        response = Mock(status_code=202, is_success=True)
        client = Mock()
        client.post = AsyncMock(return_value=response)

        with (
            patch.object(sync_segments, "WORKER_API_BASE_URL", "https://worker.example"),
            patch.object(sync_segments, "SYNC_RETRY_CALLBACK_SECRET", "callback-secret"),
            patch.object(sync_segments, "SYNC_RUN_ID", "12345"),
        ):
            await sync_segments.report_sync_progress(
                client,
                "running",
                completed=2,
                total=8,
                failed=1,
                message="Processed 2 of 8 stream(s).",
                scope="all",
                stream_id=None,
            )

        client.post.assert_awaited_once_with(
            "https://worker.example/api/sync/progress",
            headers={"Authorization": "Bearer callback-secret"},
            json={
                "run_id": "12345",
                "status": "running",
                "completed": 2,
                "total": 8,
                "failed": 1,
                "message": "Processed 2 of 8 stream(s).",
                "scope": "all",
                "stream_id": None,
            },
            timeout=10.0,
        )

    async def test_skips_callback_when_not_running_in_github(self):
        client = Mock()
        client.post = AsyncMock()

        with (
            patch.object(sync_segments, "WORKER_API_BASE_URL", ""),
            patch.object(sync_segments, "SYNC_RETRY_CALLBACK_SECRET", ""),
            patch.object(sync_segments, "SYNC_RUN_ID", ""),
        ):
            await sync_segments.report_sync_progress(
                client,
                "running",
                completed=0,
                total=0,
                failed=0,
                message="Starting sync.",
                scope="all",
                stream_id=None,
            )

        client.post.assert_not_awaited()


class IosH264SelectionTests(unittest.TestCase):
    def test_w001_prefers_h264_json_over_av1_preload(self):
        from handlers.W001 import extract_master_urls_from_html

        html = """
        <html><head>
          <link rel="preload" href="https://cdn.example/video/av1/_TPL_.h264.av1.m3u8" as="fetch" />
          <script>
            window.initials = {"xplayerSettings":{"sources":{"hls":{
              "av1":{"meta":{"codec":"av01"},"url":"https:\\/\\/cdn.example\\/video\\/av1\\/master.m3u8"},
              "h264":{"meta":{"nested":{"ok":true}},"url":"https:\\/\\/cdn.example\\/video\\/h264\\/master.m3u8","fallback":"https:\\/\\/cdn2.example\\/video\\/h264\\/master.m3u8"}
            }}}};
          </script>
        </head></html>
        """
        urls = extract_master_urls_from_html(html, "https://video.example/watch/1")
        self.assertEqual(urls[0], "https://cdn.example/video/h264/master.m3u8")
        self.assertEqual(urls[1], "https://cdn2.example/video/h264/master.m3u8")
        self.assertIn("https://cdn.example/video/av1/_TPL_.h264.av1.m3u8", urls)

    def test_w001_falls_back_to_preload_when_no_json(self):
        from handlers.W001 import extract_master_urls_from_html

        html = '<html><head><link rel="preload" href="/hls/master.m3u8" /></head></html>'
        urls = extract_master_urls_from_html(html, "https://video.example/watch/1")
        self.assertEqual(urls, ["https://video.example/hls/master.m3u8"])

    def test_select_variant_prefers_non_av1_at_same_label(self):
        from handlers.W001 import W001Handler

        handler = W001Handler()
        variants = [
            {
                "resolution": "1920x1080",
                "height": 1080,
                "label": "FHD",
                "codecs": "avc1.640028,mp4a.40.2",
                "child_url": "https://cdn.example/1080p_h264.m3u8",
            },
            {
                "resolution": "1920x1080",
                "height": 1080,
                "label": "FHD",
                "codecs": "av01.0.08M.08,mp4a.40.2",
                "child_url": "https://cdn.example/1080p_av1.m3u8",
            },
        ]
        chosen = handler.select_variant(variants, "FHD", avoid_av1=True)
        self.assertEqual(chosen["child_url"], "https://cdn.example/1080p_h264.m3u8")

    def test_parse_duration_and_thumbnail_reuse_without_extra_requests(self):
        playlist = "#EXTM3U\n#EXTINF:4.000,\nseg1.ts\n#EXTINF:3.500,\nseg2.ts\n#EXT-X-ENDLIST\n"
        self.assertAlmostEqual(sync_segments.parse_duration(playlist), 7.5)

        html = '<html><head><meta property="og:image" content="/thumbs/p1.jpg?a=1&amp;b=2" /></head></html>'
        thumb = sync_segments.extract_thumbnail_from_html(html, "https://video.example/watch/1")
        self.assertEqual(thumb, "https://video.example/thumbs/p1.jpg?a=1&b=2")

    def test_codec_from_declaration_and_sharding(self):
        self.assertEqual(sync_segments.codec_from_declaration("avc1.640028,mp4a.40.2"), "avc")
        self.assertEqual(sync_segments.codec_from_declaration("hvc1.1.6.L120.90"), "hevc")
        self.assertEqual(sync_segments.codec_from_declaration("av01.0.08M.08"), "av1")
        self.assertEqual(sync_segments.codec_from_declaration(""), "unknown")

        items = [{"id": i} for i in range(10)]
        shards = [sync_segments.apply_shard(items, f"{k}/4") for k in range(4)]
        flattened = sorted(x["id"] for s in shards for x in s)
        self.assertEqual(flattened, list(range(10)))


class SegmentsCacheAndPayloadTests(unittest.IsolatedAsyncioTestCase):
    async def test_push_segments_omits_segments_url_from_db_payload(self):
        client = Mock()
        with patch.object(sync_segments, "request_with_retry", new=AsyncMock()) as req_mock:
            await sync_segments.push_segments(
                "https://api.example/api/external",
                client,
                "stream-42",
                "enc-playlist",
                thumbnail_url="enc-thumb",
                duration=123.6,
            )

        req_mock.assert_awaited_once()
        _, args, kwargs = req_mock.mock_calls[0]
        self.assertEqual(args[1], sync_segments.SEGMENTS_HTTP_METHOD)
        self.assertEqual(args[2], "https://api.example/api/external/streams/stream-42/segments")
        sent_segments = kwargs["json"]["segments"]
        self.assertNotIn("segmentsUrl", sent_segments)
        self.assertEqual(
            sent_segments,
            {
                "segmentUrl": "enc-playlist",
                "thumbnailUrl": "enc-thumb",
                "durationSeconds": 124,
            },
        )

    async def test_push_segments_to_worker_cache_posts_with_auth(self):
        response = Mock(status_code=200, is_success=True)
        client = Mock()
        client.post = AsyncMock(return_value=response)

        with (
            patch.object(sync_segments, "WORKER_API_BASE_URL", "https://worker.example"),
            patch.object(sync_segments, "SYNC_RETRY_CALLBACK_SECRET", "callback-secret"),
        ):
            ok = await sync_segments.push_segments_to_worker_cache(client, "stream-42", ["enc-seg-1", "enc-seg-2"])

        self.assertTrue(ok)
        client.post.assert_awaited_once_with(
            "https://worker.example/api/sync/segments-cache",
            headers={"Authorization": "Bearer callback-secret"},
            json={
                "stream_id": "stream-42",
                "segments_url": ["enc-seg-1", "enc-seg-2"],
            },
            timeout=15.0,
        )

    async def test_push_segments_to_worker_cache_skips_when_unconfigured(self):
        client = Mock()
        client.post = AsyncMock()

        with (
            patch.object(sync_segments, "WORKER_API_BASE_URL", ""),
            patch.object(sync_segments, "SYNC_RETRY_CALLBACK_SECRET", ""),
        ):
            ok = await sync_segments.push_segments_to_worker_cache(client, "stream-42", ["enc-seg-1"])

        self.assertFalse(ok)
        client.post.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
