# Pocket Harness

An installable Android web app (PWA) that runs GGUF models on the phone.

## Install
Open the app's HTTPS address in Chrome on Android, then ⋮ → Add to Home screen → Install.
To get an `.apk`, give the deployed address to https://www.pwabuilder.com (Android package).

## Phone bridge (terminal, phone folder, phone control)
See Settings → Phone bridge. The script is `public/bridge.py`.
The terminal is a real shell: it starts in the workspace but is not sandboxed to it.

## Limits
- "Training" is memory and retrieval. Model weights do not change. Library → Export gives JSONL for fine-tuning on a computer.
- On-device models are text only. Images, video and audio understanding, and image generation, need a cloud or custom endpoint.
- The built-in browser shows pages without their scripts, so no sign-ins or app-like sites.
- Model files must be under 2 GB.

## Hosting
`/api/browse`, `/api/search` and `/api/mcp` have no login. Private networks are blocked, but put
access control in front of them before sharing a public deployment widely.
