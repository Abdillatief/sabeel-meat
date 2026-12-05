package com.sabeelacademy.meet;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web app know whether the announced APK version is already installed. */
@CapacitorPlugin(name = "AppInfo")
public class AppInfoPlugin extends Plugin {

    @PluginMethod
    public void version(PluginCall call) {
        try {
            PackageInfo info = getActivity()
                    .getPackageManager()
                    .getPackageInfo(getActivity().getPackageName(), 0);
            call.resolve(new JSObject()
                    .put("code", info.versionCode)
                    .put("name", info.versionName));
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("VERSION_UNAVAILABLE");
        }
    }
}
