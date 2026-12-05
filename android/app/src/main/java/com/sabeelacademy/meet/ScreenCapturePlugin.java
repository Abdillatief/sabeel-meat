package com.sabeelacademy.meet;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Android MediaProjection bridge: gives the web app a real screen video track. */
@CapacitorPlugin(name = "ScreenCapture")
public class ScreenCapturePlugin extends Plugin {
    private static final int MAX_WIDTH = 960;
    private static ScreenCapturePlugin instance;
    private static Context appContext;
    private static long lastEmitAt;

    @Override
    public void load() {
        super.load();
        instance = this;
        appContext = getContext().getApplicationContext();
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        call.resolve(new JSObject().put("available", true));
    }

    @PluginMethod
    public void start(PluginCall call) {
        Activity activity = getActivity();
        MediaProjectionManager manager =
                (MediaProjectionManager) activity.getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("Screen capture is not available on this device");
            return;
        }
        startActivityForResult(call, manager.createScreenCaptureIntent(), "handleCapturePermission");
    }

    @ActivityCallback
    private void handleCapturePermission(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("USER_CANCELLED");
            return;
        }
        lastEmitAt = 0;
        Intent serviceIntent = new Intent(getActivity(), ScreenCaptureService.class);
        serviceIntent.putExtra("data", result.getData());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getActivity().startForegroundService(serviceIntent);
        } else {
            getActivity().startService(serviceIntent);
        }
        // Tell the WebView the exact capture size before it creates the canvas
        // track, so the whole screen arrives without stretching or cropping.
        DisplayMetrics metrics = captureSize();
        call.resolve(new JSObject()
                .put("started", true)
                .put("width", metrics.widthPixels)
                .put("height", metrics.heightPixels));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().stopService(new Intent(getActivity(), ScreenCaptureService.class));
        call.resolve();
    }

    /** Widget path: host the system consent sheet without opening the lesson. */
    public static void requestFromWidget(Context context) {
        Intent host = new Intent(context, ScreenCaptureRequestActivity.class);
        host.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(host);
    }

    static void handleWidgetResult(int resultCode, Intent data) {
        if (resultCode != Activity.RESULT_OK || data == null) {
            notify("externalCancelled", new JSObject());
            return;
        }
        lastEmitAt = 0;
        Intent serviceIntent = new Intent(appContext, ScreenCaptureService.class);
        serviceIntent.putExtra("data", data);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            appContext.startForegroundService(serviceIntent);
        } else {
            appContext.startService(serviceIntent);
        }
        DisplayMetrics metrics = captureSize();
        notify("externalStarted", new JSObject()
                .put("started", true)
                .put("width", metrics.widthPixels)
                .put("height", metrics.heightPixels));
    }

    public static void stopFromWidget() {
        if (appContext != null) {
            appContext.stopService(new Intent(appContext, ScreenCaptureService.class));
        }
        notify("externalStopped", new JSObject());
    }

    private static DisplayMetrics captureSize() {
        DisplayMetrics metrics = new DisplayMetrics();
        WindowManager windowManager =
                (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
        if (windowManager != null) {
            windowManager.getDefaultDisplay().getRealMetrics(metrics);
        }
        int width = metrics.widthPixels;
        int height = metrics.heightPixels;
        if (width > MAX_WIDTH) {
            height = Math.round(height * (MAX_WIDTH / (float) width));
            width = MAX_WIDTH;
        }
        metrics.widthPixels = width & ~1;
        metrics.heightPixels = height & ~1;
        return metrics;
    }

    private static void notify(String event, JSObject payload) {
        ScreenCapturePlugin plugin = instance;
        if (plugin != null) plugin.notifyListeners(event, payload);
    }

    /** The capture service stopped outside the JS toolbar (widget/system stop). */
    static void notifyExternalStopped() {
        notify("externalStopped", new JSObject());
    }

    /** Called from the capture service's background thread. */
    static void emitFrame(String jpegBase64) {
        final ScreenCapturePlugin plugin = instance;
        if (plugin == null) return;
        long now = System.currentTimeMillis();
        if (now - lastEmitAt < 70) return;
        lastEmitAt = now;
        plugin.getActivity().runOnUiThread(() -> {
            JSObject payload = new JSObject().put("data", jpegBase64);
            plugin.notifyListeners("frame", payload);
        });
    }
}
