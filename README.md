# Stream Viewer (Next.js on GitHub Pages + Cloudflare Worker)

- `app/` – Next.js static export (player + stream list). Hosted on GitHub Pages.
- `worker/` – Cloudflare Worker: token check, stream list, resolve, m3u8 rewrite, segment proxy.

GitHub Pages is static and public, so the page itself holds no secrets. The Worker rejects every
request that lacks your `ACCESS_TOKEN`, so nobody else can list or play anything.

## 1. Finish the port (required)
`worker/src/resolve.ts` has three stubs: `decryptUrl`, `scrapeVariants`, `selectVariant`.
Port them from your `security.py` / `handlers.py` (send me those files and I will do it).

## 2. Deploy the Worker
```bash
npm install
# edit worker/wrangler.toml -> ALLOWED_ORIGIN = https://YOUR_USER.github.io
npx wrangler login
npx wrangler secret put ACCESS_TOKEN --config worker/wrangler.toml   # long random string
npx wrangler secret put STREAM_URL_ENCRYPTION_KEY --config worker/wrangler.toml   # same Fernet key as security.py
npm run worker:deploy
```
Note the Worker URL (`https://stream-viewer-api.<you>.workers.dev`).

## 3. Deploy the site
1. Push this repo to GitHub.
2. Settings > Pages > Source: **GitHub Actions**.
3. Settings > Secrets and variables > Actions > Variables: add `NEXT_PUBLIC_API_BASE` = your Worker URL.
4. Push to `main`. Open the Pages URL, enter your token once (stored in that browser's localStorage).

## Syncing streams (GitHub Action)
The manual **Sync streams** action is in **Settings** in the viewer. It calls `POST /api/sync` on the Worker,
which triggers `.github/workflows/sync-segments.yml` (no scheduled runs). Before opening a selected video,
the viewer checks its HLS playlist and first media segment. Expired or missing segments trigger a targeted
sync on GitHub Actions; the viewer shows progress on the home screen and retries playback when fresh segments
are available. A Cloudflare Durable Object serializes dispatches, checks for queued/running workflows, and
deduplicates automatic syncs for the same stream.

When the library opens, it also checks the first available stream in the background. If that stream has
expired or missing segments, it starts one full-library sync without waiting for a video click. GitHub sends
authenticated progress callbacks to the Worker as streams finish; the viewer polls that status and shows a
live progress bar from 0% to 100%, including completed and failed stream counts.

Setup:
1. GitHub > Settings > Developer settings > Fine-grained tokens: access to this repo only, permission **Actions: Read and write**.
2. `npx wrangler secret put GITHUB_DISPATCH_TOKEN --config worker/wrangler.toml`
3. In `worker/wrangler.toml` set `GITHUB_REPO = "YOUR_USER/YOUR_REPO"` (and `GITHUB_REF` if your branch is not `main`). The sync-dispatch Durable Object binding and migration are configured there; deploy with `npm run worker:deploy`.
4. Reuse the existing GitHub Actions variable `NEXT_PUBLIC_API_BASE` for retry and progress callbacks; no separate Worker URL variable is needed. Add the GitHub Actions secret `WORKER_SYNC_CALLBACK_SECRET`.
5. Set the same secret on the Worker with `npx wrangler secret put GITHUB_SYNC_CALLBACK_SECRET --config worker/wrangler.toml`, then deploy the Worker.
6. Each run checks the first stream in its target set before syncing. If it hits `No stream variants to select from`, it asks the Worker to dispatch a retry and exits without syncing any streams. The Worker allows up to ten retry runs by default; change `GITHUB_SYNC_MAX_RETRIES` in `worker/wrangler.toml` to adjust the cap. After a successful preflight, the run syncs the selected stream or all streams, depending on how it was started.
7. The workflow's other secrets/variables (`STREAM_URL_ENCRYPTION_KEY`, `PRIVATE_PY_REPO`, ...) are unchanged.

## Local dev
```bash
echo 'ACCESS_TOKEN=devtoken' > worker/.dev.vars
npm run worker:dev                                  # http://127.0.0.1:8787
NEXT_PUBLIC_API_BASE=http://127.0.0.1:8787 npm run dev
```
(Set `ALLOWED_ORIGIN = "http://localhost:3000"` in wrangler.toml while testing locally.)

## Notes
- Native-HLS browsers (iPhone Safari) cannot send headers, so the token is sent as `?t=` there; hls.js browsers use the `Authorization` header.
- Optional: set `PROXY_ALLOWED_HOSTS` so the proxy can only reach your video hosts.
- Workers free tier has request limits; heavy segment traffic counts toward them.
