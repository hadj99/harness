package app.pocketharness;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Vibrator;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLEncoder;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves the bundled offline copy of the app from assets/www over a fake https origin
 * (https://appassets.androidplatform.net). Service workers, wasm and IndexedDB all need a
 * secure context, which a plain file:// WebView cannot provide.
 *
 * The app works fully offline (chat, on-device models, library). Browsing, search and
 * YouTube go through the NativeBridge below, so they need no server either. Phone actions
 * (dialer, maps, sharing, clipboard, launching apps) are intent-based and permission-free.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://appassets.androidplatform.net/index.html";
    private static final int FILE_CHOOSER_CODE = 42;

    private WebView web;
    private android.webkit.ValueCallback<Uri[]> fileCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // The page checks the UA for this tag to detect native mode.
        s.setUserAgentString(s.getUserAgentString() + " PocketHarness/1.0");

        web.addJavascriptInterface(new NativeBridge(), "Native");

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WwwPathHandler())
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
        });

        // Without this, <input type="file"> silently does nothing on Android.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choose a file"), FILE_CHOOSER_CODE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        web.loadUrl(START_URL);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_CODE && fileCallback != null) {
            Uri[] out = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getData() != null) {
                    out = new Uri[]{data.getData()};
                } else if (data.getClipData() != null) {
                    ClipData clip = data.getClipData();
                    out = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) out[i] = clip.getItemAt(i).getUri();
                }
            }
            fileCallback.onReceiveValue(out);
            fileCallback = null;
        } else {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Maps every URL path to a file in assets/www, with SPA fallback to index.html. */
    private class WwwPathHandler implements WebViewAssetLoader.PathHandler {
        @Override
        public WebResourceResponse handle(String path) {
            String clean = path.startsWith("/") ? path.substring(1) : path;
            if (clean.isEmpty() || clean.endsWith("/")) clean += "index.html";
            String name = clean.substring(clean.lastIndexOf('/') + 1);
            if (!name.contains(".")) clean = "index.html";
            try {
                InputStream in = getAssets().open("www/" + clean);
                String mime = guessMime(clean);
                Map<String, String> headers = new HashMap<>();
                // Keep the on-device engine multi-threaded (same flags as the hosted app).
                headers.put("Cross-Origin-Opener-Policy", "same-origin");
                headers.put("Cross-Origin-Embedder-Policy", "credentialless");
                headers.put("Cache-Control", "public, max-age=31536000, immutable");
                WebResourceResponse res = new WebResourceResponse(mime, "utf-8", in);
                res.setResponseHeaders(headers);
                return res;
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8",
                        new ByteArrayInputStream("Not found".getBytes()));
            }
        }

        private String guessMime(String path) {
            if (path.endsWith(".wasm")) return "application/wasm";
            if (path.endsWith(".mjs") || path.endsWith(".js")) return "text/javascript";
            if (path.endsWith(".css")) return "text/css";
            if (path.endsWith(".html")) return "text/html";
            if (path.endsWith(".json") || path.endsWith(".webmanifest")) return "application/json";
            if (path.endsWith(".svg")) return "image/svg+xml";
            if (path.endsWith(".png")) return "image/png";
            if (path.endsWith(".webp")) return "image/webp";
            if (path.endsWith(".woff2")) return "font/woff2";
            if (path.endsWith(".txt")) return "text/plain";
            String guessed = URLConnection.guessContentTypeFromName(path);
            return guessed != null ? guessed : "application/octet-stream";
        }
    }

    /**
     * Things the web app cannot do inside a WebView: fetch arbitrary sites (no CORS applies
     * to native code) and open other apps or phone features through intents.
     */
    private class NativeBridge {

        @JavascriptInterface
        public void fetch(final String id, final String url, final String method, final String body) {
            new Thread(() -> {
                String payload;
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod(method == null || method.isEmpty() ? "GET" : method);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(25000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36");
                    c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
                    if (body != null && !body.isEmpty()) {
                        c.setDoOutput(true);
                        c.setRequestProperty("Content-Type", "application/json");
                        c.getOutputStream().write(body.getBytes("UTF-8"));
                    }
                    int code = c.getResponseCode();
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while (in != null && (n = in.read(buf)) > 0 && out.size() < 3_000_000) out.write(buf, 0, n);
                    if (in != null) in.close();
                    JSONObject o = new JSONObject();
                    o.put("s", code);
                    o.put("b", out.toString("UTF-8"));
                    JSONObject h = new JSONObject();
                    String sid = c.getHeaderField("mcp-session-id");
                    if (sid != null) h.put("mcp-session-id", sid);
                    o.put("h", h);
                    payload = o.toString();
                } catch (Exception e) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("s", 0);
                        o.put("b", "Network error: " + e.getMessage());
                        payload = o.toString();
                    } catch (Exception ignore) {
                        payload = "{\"s\":0,\"b\":\"Network error\"}";
                    }
                }
                final String p = payload;
                runOnUiThread(() -> {
                    if (web != null) web.evaluateJavascript("window.__nativeHTTP(" + id + "," + JSONObject.quote(p) + ")", null);
                });
            }).start();
        }

        @JavascriptInterface
        public void phone(final String id, final String action, final String value, final String body) {
            runOnUiThread(() -> {
                String output = "Opened.";
                try {
                    Intent i = null;
                    String v = value == null ? "" : value;
                    switch (action) {
                        case "open_url":
                            i = new Intent(Intent.ACTION_VIEW, Uri.parse(v.startsWith("http") ? v : "https://" + v));
                            break;
                        case "launch": {
                            i = getPackageManager().getLaunchIntentForPackage(v);
                            if (i == null) output = "No app found for " + v;
                            break;
                        }
                        case "call":
                            i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + v.replaceAll("[^\\d+]", "")));
                            break;
                        case "sms":
                            i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + v));
                            i.putExtra("sms_body", body == null ? "" : body);
                            break;
                        case "maps":
                            i = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + URLEncoder.encode(v, "UTF-8")));
                            break;
                        case "youtube":
                            i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + URLEncoder.encode(v, "UTF-8")));
                            break;
                        case "share": {
                            Intent send = new Intent(Intent.ACTION_SEND);
                            send.setType("text/plain");
                            send.putExtra(Intent.EXTRA_TEXT, v);
                            i = Intent.createChooser(send, "Share");
                            break;
                        }
                        case "copy": {
                            ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                            cm.setPrimaryClip(ClipData.newPlainText("text", v));
                            output = "Copied to the clipboard.";
                            break;
                        }
                        case "paste": {
                            ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                            CharSequence text = cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemAt(0) != null
                                    ? cm.getPrimaryClip().getItemAt(0).getText() : null;
                            output = text == null || TextUtils.isEmpty(text) ? "The clipboard is empty." : text.toString();
                            break;
                        }
                        case "vibrate":
                            ((Vibrator) getSystemService(VIBRATOR_SERVICE)).vibrate(300);
                            output = "Buzzed.";
                            break;
                        default:
                            output = "Unknown phone action: " + action;
                    }
                    if (i != null) {
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            startActivity(i);
                        } catch (Exception e) {
                            output = "Could not open it: " + e.getMessage();
                        }
                    }
                } catch (Exception e) {
                    output = "Error: " + e.getMessage();
                }
                final String out = output;
                if (web != null) web.evaluateJavascript("window.__nativePhone(" + id + "," + JSONObject.quote(out) + ")", null);
            });
        }
    }
}
