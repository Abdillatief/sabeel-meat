package com.sabeelacademy.meet;

import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenCapturePlugin.class);
        registerPlugin(PushTopicsPlugin.class);
        registerPlugin(MeetingBubblePlugin.class);
        registerPlugin(AppPermissionsPlugin.class);
        registerPlugin(NativeMiniMeetingPlugin.class);
        registerPlugin(AppInfoPlugin.class);
        registerPlugin(ExternalLinkPlugin.class);
        super.onCreate(savedInstanceState);
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null) {
            webView.post(() -> openMeetingLink(getIntent()));
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null) {
            webView.post(() -> openMeetingLink(intent));
        }
    }

    /** App Links land here: only our own /meet/ URLs are allowed to navigate. */
    private void openMeetingLink(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        String host = data.getHost();
        String path = data.getPath();
        if (!"sabeel-meat.sabeelacademy8.workers.dev".equals(host)
                || path == null || !path.startsWith("/meet/")) return;
        Bridge bridge = getBridge();
        WebView webView = bridge == null ? null : bridge.getWebView();
        if (webView == null) return;
        String current = webView.getUrl();
        if (current != null && current.equals(data.toString())) return;
        webView.loadUrl(data.toString());
    }

    private boolean goBackOnePage() {
        Bridge currentBridge = getBridge();
        if (currentBridge == null) return false;
        WebView webView = currentBridge.getWebView();
        if (webView == null || !webView.canGoBack()) return false;
        webView.goBack();
        return true;
    }

    boolean enterMeetingPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || !NativeMiniMeetingPlugin.supported(this)) return false;
        try {
            return enterPictureInPictureMode(NativeMiniMeetingPlugin.params());
        } catch (Exception ignored) {
            return false;
        }
    }

    @Override
    protected void onUserLeaveHint() {
        // Home / recent apps while a lesson is live: show the real mini meeting.
        if (NativeMiniMeetingPlugin.isMeetingActive()) enterMeetingPip();
        super.onUserLeaveHint();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPiPMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPiPMode, newConfig);
        Bridge currentBridge = getBridge();
        WebView webView = currentBridge == null ? null : currentBridge.getWebView();
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sabeel:native-pip', { detail: { active: "
                            + inPiPMode + " } }))",
                    null);
        }
    }

    /**
     * Back walks the app's own page history and never closes the application.
     * During a live meeting it opens/returns to the mini window so the lesson
     * keeps running; at the first page it simply minimises.
     */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (NativeMiniMeetingPlugin.isMeetingActive()) {
            if (enterMeetingPip()) return;
            if (MeetingBubbleService.isRunning()) {
                moveTaskToBack(true);
                return;
            }
        }
        if (goBackOnePage()) return;
        moveTaskToBack(true);
    }
}
