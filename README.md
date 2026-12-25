# Pocket Harness

An AI assistant that runs GGUF models on your Android phone, with a browser, a code
workspace, agents and a library it can actually learn from.

## Install

**Android app (APK)** — download `releases/PocketHarness.apk` and open it on the phone
(Android 7.0+; Chrome asks to allow installs from that source once). The app bundles the
whole interface offline: chat, on-device models and the library work with no internet.
Search, browsing, YouTube transcripts and backup call the app's server, whose address is
set in Settings → App server.

The APK is built by GitHub Actions on every push (`.github/workflows/android.yml`) and
committed back to `releases/PocketHarness.apk`. The signing key lives in the repo
(`android/app/release.keystore`) so builds can update over each other — fine for personal
use; regenerate it before any public release.

**PWA** — open the deployed address in Chrome on Android, then ⋮ → Add to Home screen → Install.

## Learning

Library → Teach (or sending the AI a "learn …" message) does not just store a link: the AI
reads the page or transcript, pulls out the key points, and shows you exactly what it
learned. Those points are stored with the item, shown in the Library, and handed to the
model when you ask about the topic. With no model available it falls back to a built-in
text scan, so it always reports something. Model weights do not change — learning is
retrieval, not fine-tuning; Library → Export gives JSONL if you want to fine-tune elsewhere.

## Phone bridge (terminal, phone folder, phone control)
See Settings → Phone bridge. The script is `public/bridge.py`.
The terminal is a real shell: it starts in the workspace but is not sandboxed to it.

## Limits
- On-device models are text only. Images, video and audio understanding, and image generation, need a cloud or custom endpoint.
- The built-in browser shows pages without their scripts, so no sign-ins or app-like sites.
- Model files must be under 2 GB.
- Cloud backup needs a database on the deployment (DATABASE_URL); everything else works without it.

## Hosting
`/api/browse`, `/api/search` and `/api/mcp` have no login. Private networks are blocked, but put
access control in front of them before sharing a public deployment widely.
