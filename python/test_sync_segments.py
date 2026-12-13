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


if __name__ == "__main__":
    unittest.main()
