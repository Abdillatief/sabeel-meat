package com.sabeelacademy.meet;

import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge for the meeting keep-alive foreground service and its floating
 * controls. Starting the service and showing an overlay are deliberately
 * separate: Android 14+ requires the microphone service to start while the app
 * is still in the foreground, while the bubble is only useful off-screen.
 */
@CapacitorPlugin(name = "MeetingBubble")
public class MeetingBubblePlugin extends Plugin {
    private static MeetingBubblePlugin instance;

    @Override
    public void load() {
        super.load();
        instance = this;
    }

    /** Foreground bubble tick: keeps the WebView's presence alive off-screen. */
    static void pingWebView() {
        final MeetingBubblePlugin plugin = instance;
        if (plugin == null) return;
        plugin.getActivity().runOnUiThread(() -> {
            if (plugin.getBridge() != null && plugin.getBridge().getWebView() != null) {
                plugin.getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new Event('sabeel:keep-alive'))", null);
            }
        });
    }

    /** Start the foreground service as soon as the lesson joins. */
    @PluginMethod
    public void start(PluginCall call) {
        Intent service = new Intent(getActivity(), MeetingBubbleService.class);
        service.putExtra("label", call.getString("label", "سبيل"));
        getActivity().startService(service);
        call.resolve(new JSObject().put("started", true));
    }

    @PluginMethod
    public void showBubble(PluginCall call) {
        if (!Settings.canDrawOverlays(getActivity())) {
            call.reject("OVERLAY_PERMISSION");
            return;
        }
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service == null) {
            call.reject("SERVICE_NOT_RUNNING");
            return;
        }
        service.showBubble(call.getString("label", "سبيل"));
        call.resolve(new JSObject().put("shown", true));
    }

    @PluginMethod
    public void hideBubble(PluginCall call) {
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service != null) service.hideBubble();
        call.resolve();
    }

    @PluginMethod
    public void showShareChip(PluginCall call) {
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service == null || !Settings.canDrawOverlays(getActivity())) {
            call.reject("OVERLAY_PERMISSION");
            return;
        }
        service.showShareChip();
        call.resolve(new JSObject().put("shown", true));
    }

    @PluginMethod
    public void hideShareChip(PluginCall call) {
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service != null) service.hideShareChip();
        call.resolve();
    }

    @PluginMethod
    public void setSharing(PluginCall call) {
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service != null) service.setSharing(call.getBoolean("sharing", false));
        call.resolve();
    }

    /** Re-declare FGS types after a mic/camera permission or source change. */
    @PluginMethod
    public void syncTypes(PluginCall call) {
        MeetingBubbleService service = MeetingBubbleService.instance();
        if (service != null) service.syncTypes();
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        MeetingBubbleService.update(call.getString("label", null), call.getBoolean("speaking", false));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().stopService(new Intent(getActivity(), MeetingBubbleService.class));
        call.resolve();
    }
}
