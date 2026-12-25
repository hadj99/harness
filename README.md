# Pocket Harness

An Android app that runs GGUF models on your phone, with a browser, a code workspace,
agents that can control phone features, and a library it can actually learn from.
There is no server: everything the app does, it does on the phone.

## Install

Download `releases/PocketHarness.apk` and open it on the phone (Android 7.0+; allow
installs from that source once). Updates install over the old build — the signing key is
kept in the repo (`android/app/release.keystore`).

The APK is rebuilt by GitHub Actions on every push (`.github/workflows/android.yml`) and
committed back to `releases/PocketHarness.apk`. Inside the app:

- **Bottom bar**: Chat, Browser, Code, Library. **Side panel** (☰): history, group chats, and Models / Agents / Settings.
- **Browsing, search and YouTube** go through the native bridge — they work with no server and no CORS.
- **The ＋ button** opens the Android file picker (documents, images, anything).
- **Phone control** (Settings → Permissions → Let AI use my phone): the AI can open links and apps,
  start a call, prefill an SMS, open maps/YouTube, share, read and write the clipboard — all through
  Android intents, so nothing is done without you seeing it. Deep control (taps, shell) still works
  through the Termux bridge.
- **Teaching**: pick who learns it — one assistant or all of them — and the AI reports what it
  learned (key points, stored with the item). "Remember this…" in chat teaches the current assistant.
- **Group chats**: ☰ → New group chat → pick the assistants. Text everyone at once, tap a name to
  ask one, use @Name to address one, or tap "Let them talk" and watch them discuss with each other.

## Learning

Teaching reads the page or transcript, pulls out the key points, shows exactly what was learned,
and hands those points to the model when you ask. Without a model it falls back to a text scan.
Model weights do not change — Library → Export gives JSONL for fine-tuning elsewhere.

## Phone bridge (terminal, phone folder)
Settings → Phone bridge, script `public/bridge.py`. The terminal is a real shell: it starts in the
workspace but is not sandboxed to it.

## Limits
- On-device models are text only. Image, video and audio understanding need a cloud or custom endpoint.
- The built-in browser shows pages without their scripts, so no sign-ins or app-like sites.
- Model files must be under 2 GB.
- Cloud backup needs a hosted server (optional).
