package com.sabeelacademy.meet;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Requests every permission Sabeel needs as soon as the APK is opened, so the
 * student never has to hunt through a settings button during a lesson.
 */
@CapacitorPlugin(
        name = "AppPermissions",
        permissions = {
                @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
                @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
                @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
        })
public class AppPermissionsPlugin extends Plugin {

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(currentStatus());
    }

    @PluginMethod
    public void requestAll(PluginCall call) {
        requestAllPermissions(call, "permissionsResolved");
    }

    @PermissionCallback
    private void permissionsResolved(PluginCall call) {
        // Overlay permission cannot be granted by a runtime dialog; Android
        // always sends the student to this dedicated settings screen.
        if (!Settings.canDrawOverlays(getActivity())) {
            openOverlaySettings();
        }
        call.resolve(currentStatus());
    }

    @PluginMethod
    public void requestOverlay(PluginCall call) {
        if (!Settings.canDrawOverlays(getActivity())) {
            openOverlaySettings();
        }
        call.resolve(currentStatus());
    }

    private void openOverlaySettings() {
        Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getActivity().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(intent);
    }

    private JSObject currentStatus() {
        Context context = getActivity();
        boolean notifications = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        return new JSObject()
                .put("camera", granted(Manifest.permission.CAMERA))
                .put("microphone", granted(Manifest.permission.RECORD_AUDIO))
                .put("notifications", notifications)
                .put("overlay", Settings.canDrawOverlays(context));
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getActivity(), permission)
                == PackageManager.PERMISSION_GRANTED;
    }
}
