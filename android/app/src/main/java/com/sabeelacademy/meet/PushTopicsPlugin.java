package com.sabeelacademy.meet;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

/** Subscribes the installed APK to the update-announcement FCM topic. */
@CapacitorPlugin(name = "PushTopics")
public class PushTopicsPlugin extends Plugin {
    @PluginMethod
    public void subscribe(PluginCall call) {
        String topic = call.getString("topic", "sabeel-updates");
        FirebaseMessaging.getInstance().subscribeToTopic(topic)
                .addOnCompleteListener(task -> {
                    if (task.isSuccessful()) {
                        call.resolve(new JSObject().put("subscribed", true));
                    } else {
                        call.reject("Could not subscribe to update notifications");
                    }
                });
    }
}
