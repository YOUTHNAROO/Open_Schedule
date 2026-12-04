package kr.or.youthnaroo.space;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String APP_ORIGIN = "https://space.youthnaroo.or.kr";
    private static final long BACK_PRESS_INTERVAL_MS = 2000L;
    private long lastBackPressedAt = 0L;

    // 열린 모달/드로어/라이트박스/시트를 우선 닫고, 닫은 항목이 있으면 "closed" 반환
    private static final String CLOSE_OVERLAY_JS =
        "(function(){" +
        "try{" +
        "  var lb=document.querySelector('.lightbox.open');" +
        "  if(lb){lb.classList.remove('open');return 'closed';}" +
        "  var sh=document.querySelector('.sheet.open,.modal.open');" +
        "  if(sh){sh.classList.remove('open');return 'closed';}" +
        "  var np=document.getElementById('notif-panel');" +
        "  if(np&&!np.classList.contains('hidden')){np.classList.add('hidden');return 'closed';}" +
        "  var md=document.getElementById('mobile-drawer');" +
        "  if(md&&!md.classList.contains('hidden')){if(window.closeMobileDrawer)window.closeMobileDrawer();else md.classList.add('hidden');return 'closed';}" +
        "  var modals=['push-permission-modal','detail-modal','reserve-modal','archive-modal','fixed-modal','password-modal','profile-modal'];" +
        "  for(var i=0;i<modals.length;i++){" +
        "    var el=document.getElementById(modals[i]);" +
        "    if(el&&!el.classList.contains('hidden')){if(window.hideModal)window.hideModal(modals[i]);else el.classList.add('hidden');return 'closed';}" +
        "  }" +
        "}catch(e){}" +
        "return 'none';" +
        "})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(OneSignalPushPlugin.class);
        super.onCreate(savedInstanceState);

        configureSystemBarsAndInsets();
        configureBackNavigation();
        handleDeepLinkIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleDeepLinkIntent(intent);
    }

    private void configureSystemBarsAndInsets() {
        Window window = getWindow();
        window.setStatusBarColor(Color.WHITE);
        window.setNavigationBarColor(Color.WHITE);

        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);

        // Android 15+ Edge-to-Edge 환경에서 상태바/내비게이션바/키보드가 WebView를 가리지 않도록 인셋 패딩 적용
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    private void configureBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(CLOSE_OVERLAY_JS, value -> {
                    if ("\"closed\"".equals(value)) {
                        return;
                    }
                    if (webView.canGoBack()) {
                        webView.goBack();
                        return;
                    }
                    String url = webView.getUrl();
                    if (url != null && !isRootPage(url)) {
                        webView.loadUrl(APP_ORIGIN + "/index.html");
                        return;
                    }
                    long now = System.currentTimeMillis();
                    if (now - lastBackPressedAt < BACK_PRESS_INTERVAL_MS) {
                        finish();
                    } else {
                        lastBackPressedAt = now;
                        Toast.makeText(
                            MainActivity.this,
                            "한 번 더 누르면 앱이 종료됩니다.",
                            Toast.LENGTH_SHORT
                        ).show();
                    }
                });
            }
        });
    }

    private boolean isRootPage(String url) {
        try {
            Uri uri = Uri.parse(url);
            String path = uri.getPath();
            return path == null || path.isEmpty() || "/".equals(path) || "/index.html".equals(path);
        } catch (Exception e) {
            return true;
        }
    }

    private void handleDeepLinkIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (data == null || !"space.youthnaroo.or.kr".equalsIgnoreCase(data.getHost())) {
            return;
        }
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            String path = data.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) {
                path = "/index.html";
            } else if ("/community".equals(path) || "/community/".equals(path)) {
                path = "/community/home.html";
            } else if (!path.contains(".")) {
                path = path.endsWith("/") ? (path + "index.html") : (path + ".html");
            }
            String query = data.getEncodedQuery();
            String fragment = data.getEncodedFragment();
            StringBuilder target = new StringBuilder(APP_ORIGIN).append(path);
            if (query != null && !query.isEmpty()) target.append("?").append(query);
            if (fragment != null && !fragment.isEmpty()) target.append("#").append(fragment);
            webView.post(() -> webView.loadUrl(target.toString()));
        }
    }
}
