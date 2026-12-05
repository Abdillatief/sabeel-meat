package com.sabeelacademy.meet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Rational;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Real Android picture-in-picture window. Unlike a notification badge this
 * shows the live meeting itself while the student is outside the app.
 */
@CapacitorPlugin(name = "NativeMiniMeeting")
public class NativeMiniMeetingPlugin extends Plugin {
    private static boolean meetingActive = false;

    public static boolean isMeetingActive() {
        return meetingActive;
    }

    @PluginMethod
    public void setActive(PluginCall call) {
        meetingActive = call.getBoolean("active", false);
        call.resolve(new JSObject().put("active", meetingActive));
    }

    @PluginMethod
    public void enter(PluginCall call) {
        Activity activity = getActivity();
        boolean entered = activity instanceof MainActivity
                && ((MainActivity) activity).enterMeetingPip();
        if (entered) {
            call.resolve(new JSObject().put("active", true));
        } else {
            call.reject("PIP_UNAVAILABLE");
        }
    }

    @PluginMethod
    @SuppressLint("NewApi")
    public void exit(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && activity.isInPictureInPictureMode()) {
            activity.moveTaskToBack(false);
        }
        call.resolve(new JSObject().put("active", false));
    }

    static boolean supported(Activity activity) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    static PictureInPictureParams params() {
        return new PictureInPictureParams.Builder()
                .setAspectRatio(new Rational(4, 3))
                .build();
    }
}
