package com.almaateeq.qarei;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/** «قارئي»: يعرض تطبيق الويب من assets/www عبر أصل https ثابت، فيعمل دون إنترنت. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int BG = 0xFF173A2B;
    private static final int PICK = 41;
    private static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    private WebView web;
    private ValueCallback<Uri[]> chooserCb;
    private volatile Uri pending;
    private final Map<String, Uri> incoming = Collections.synchronizedMap(new HashMap<String, Uri>());
    private int incomingSeq = 0;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        InAppUpdates.attach(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        // الشاشات الكبيرة 4K: يسمح لسكربت التوافق بتكبير الواجهة
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(new Bridge(), "QariAndroid");
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                    Insets i = in.getInsets(WindowInsets.Type.systemBars()
                            | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    new OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() { handleBack(); }
                    });
        }
        takeIntent(getIntent());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (takeIntent(intent)) web.evaluateJavascript("window.qariIncoming&&window.qariIncoming()", null);
    }

    private boolean takeIntent(Intent i) {
        if (i == null) return false;
        Uri u = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) u = i.getData();
        else if (Intent.ACTION_SEND.equals(i.getAction())) u = i.getParcelableExtra(Intent.EXTRA_STREAM);
        if (u == null) return false;
        pending = u;
        return true;
    }

    private String nameOf(Uri u) {
        String n = null;
        if (ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) {
            try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) n = c.getString(0);
            } catch (Exception e) { /* نكتفي بالاسم الافتراضي */ }
        }
        if (n == null) n = u.getLastPathSegment();
        String t = null;
        try { t = getContentResolver().getType(u); } catch (Exception e) { /* لا نوع */ }
        String ext = DOCX.equals(t) ? ".docx" : ".pdf";
        if (n == null || n.isEmpty()) n = "ملف" + ext;
        String l = n.toLowerCase();
        if (!l.endsWith(".pdf") && !l.endsWith(".docx") && !l.endsWith(".doc")) n = n + ext;
        return n;
    }

    private void handleBack() {
        web.evaluateJavascript("window.qariBack?window.qariBack():0", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String r) {
                if (!"1".equals(r)) finish();
            }
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { handleBack(); }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != PICK || chooserCb == null) return;
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                ClipData cd = data.getClipData();
                out = new Uri[cd.getItemCount()];
                for (int k = 0; k < cd.getItemCount(); k++) out[k] = cd.getItemAt(k).getUri();
            } else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        chooserCb.onReceiveValue(out);
        chooserCb = null;
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (chooserCb != null) chooserCb.onReceiveValue(null);
            chooserCb = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            java.util.ArrayList<String> types = new java.util.ArrayList<String>();
            for (String a : p.getAcceptTypes()) {
                if (a == null) continue;
                for (String x : a.split(",")) {
                    x = x.trim().toLowerCase();
                    if (x.equals(".pdf")) x = "application/pdf";
                    else if (x.equals(".docx")) x = DOCX;
                    if (x.contains("/") && !types.contains(x)) types.add(x);
                }
            }
            if (types.size() == 1) i.setType(types.get(0));
            else {
                i.setType("*/*");
                if (!types.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            }
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                try {
                    startActivityForResult(p.createIntent(), PICK);
                } catch (ActivityNotFoundException e2) {
                    chooserCb = null;
                    return false;
                }
            }
            return true;
        }
    }

    /** الواجهة بين صفحة الويب والهاتف */
    private final class Bridge {
        @JavascriptInterface
        public boolean hasIncoming() { return pending != null; }

        @JavascriptInterface
        public String takeIncoming() {
            Uri u = pending;
            pending = null;
            if (u == null) return "";
            try {
                String id = String.valueOf(++incomingSeq);
                incoming.put(id, u);
                JSONObject o = new JSONObject();
                o.put("url", "https://" + HOST + "/__incoming/" + id);
                o.put("name", nameOf(u));
                return o.toString();
            } catch (Exception e) {
                return "";
            }
        }

        /** يعيد "saved" إذا حُفظ في التنزيلات، و"shared" إذا فُتحت نافذة المشاركة بدلًا منه */
        @JavascriptInterface
        public String saveFile(String name, String b64, String mime) {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/قارئي");
                    Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (u == null) return "";
                    try (OutputStream os = getContentResolver().openOutputStream(u)) {
                        if (os == null) return "";
                        os.write(data);
                    }
                    return "saved";
                } catch (Exception e) {
                    return "";
                }
            }
            return share(name, data, mime) ? "shared" : "";
        }

        @JavascriptInterface
        public boolean shareFile(String name, String b64, String mime) {
            return share(name, Base64.decode(b64, Base64.DEFAULT), mime);
        }

        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("قارئي", text));
        }

        @JavascriptInterface
        public void toast(final String msg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() { Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show(); }
            });
        }
    }

    private boolean share(String name, byte[] data, String mime) {
        try {
            File dir = new File(getCacheDir(), "share");
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            dir.mkdirs();
            String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            File f = new File(dir, safe);
            try (FileOutputStream os = new FileOutputStream(f)) { os.write(data); }
            Uri u = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(safe));
            final Intent i = new Intent(Intent.ACTION_SEND);
            i.setType(mime);
            i.putExtra(Intent.EXTRA_STREAM, u);
            i.setClipData(ClipData.newRawUri(safe, u));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(Intent.createChooser(i, "شارك عبر"));
                    } catch (ActivityNotFoundException e) { /* لا تطبيق للمشاركة */ }
                }
            });
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }

    private final class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            Map<String, String> hdr = Collections.<String, String>emptyMap();
            if (path.startsWith("/__incoming/")) {
                Uri src = incoming.get(path.substring(12));
                try {
                    InputStream in = src == null ? null : getContentResolver().openInputStream(src);
                    if (in != null) return new WebResourceResponse("application/octet-stream", null, 200, "OK", hdr, in);
                } catch (Exception e) { /* يرد 404 أدناه */ }
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", hdr, new ByteArrayInputStream(new byte[0]));
            }
            String m = mime(path);
            boolean text = m.startsWith("text/") || m.equals("application/json") || m.equals("image/svg+xml");
            try {
                InputStream in = getAssets().open("www" + Uri.decode(path));
                return new WebResourceResponse(m, text ? "utf-8" : null, 200, "OK", hdr, in);
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", hdr, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (ActivityNotFoundException e) { /* لا يوجد متصفح */ }
            return true;
        }
    }
}
