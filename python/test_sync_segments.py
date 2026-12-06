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


if __name__ == "__main__":
    unittest.main()
