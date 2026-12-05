package com.sabeelacademy.meet;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;

/**
 * Transparent host for Android's MediaProjection consent sheet. It is launched
 * from the floating share chip so the student can accept without opening the
 * lesson, then hands the grant straight to ScreenCaptureService.
 */
public class ScreenCaptureRequestActivity extends Activity {
    private static final int REQUEST_CAPTURE = 4401;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        MediaProjectionManager manager =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            ScreenCapturePlugin.handleWidgetResult(RESULT_CANCELED, null);
            finish();
            return;
        }
        startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CAPTURE);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_CAPTURE) {
            ScreenCapturePlugin.handleWidgetResult(resultCode, data);
            finish();
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }
}
