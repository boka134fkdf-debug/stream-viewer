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


if __name__ == "__main__":
    unittest.main()
