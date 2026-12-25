package app.pocketharness;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.app.Activity;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves the bundled offline copy of the app from assets/www over a fake https origin
 * (https://appassets.androidplatform.net). Service workers, wasm and IndexedDB all need a
 * secure context, which a plain file:// WebView cannot provide.
 *
 * The app itself (chat, on-device models, library, skills) works fully offline; search,
 * browsing and backups call the app's server, whose address is configurable in Settings.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://appassets.androidplatform.net/index.html";

    private WebView web;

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
        // The page checks the UA for this tag to detect native mode (offline bundle + API base).
        s.setUserAgentString(s.getUserAgentString() + " PocketHarness/1.0");

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WwwPathHandler())
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(view, request.getUrl());
            }
        });
        web.loadUrl(START_URL);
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
                headers.put("Access-Control-Allow-Origin", "*");
                WebResourceResponse res = new WebResourceResponse(mime, "utf-8", in);
                res.setResponseHeaders(headers);
                return res;
            } catch (IOException e) {
                return notFound();
            }
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "utf-8",
                    new ByteArrayInputStream(("Not found").getBytes()));
        }
    }

    private static String guessMime(String path) {
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".js")) return "text/javascript";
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
