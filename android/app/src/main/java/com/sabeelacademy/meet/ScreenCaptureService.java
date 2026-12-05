package com.sabeelacademy.meet;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/** Foreground service that mirrors the phone screen into JPEG frames for the WebView. */
public class ScreenCaptureService extends Service {
    private static ScreenCaptureService instance;
    private static final String CHANNEL_ID = "sabeel_screen_capture";
    private static final int NOTIFICATION_ID = 9002;
    // 960x540 at ~12 fps is enough for slides and avoids flooding the WebView
    // bridge with JPEGs that arrive after the lesson has already moved on.
    private static final int MAX_WIDTH = 960;
    private static final long FRAME_INTERVAL_MS = 83;

    private MediaProjection projection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread handlerThread;
    private Handler handler;
    private Bitmap bitmap;
    private ByteArrayOutputStream output = new ByteArrayOutputStream();
    private long lastFrameAt;

    public static boolean isRunning() {
        return instance != null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        handlerThread = new HandlerThread("sabeel-screen-capture");
        handlerThread.start();
        handler = new Handler(handlerThread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        showForegroundNotification();
        if (intent == null || !intent.hasExtra("data")) {
            stopSelf();
            return START_NOT_STICKY;
        }
        Intent resultData;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            resultData = intent.getParcelableExtra("data", Intent.class);
        } else {
            resultData = intent.getParcelableExtra("data");
        }
        if (resultData == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        WindowManager windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        DisplayMetrics metrics = new DisplayMetrics();
        windowManager.getDefaultDisplay().getRealMetrics(metrics);
        int width = metrics.widthPixels;
        int height = metrics.heightPixels;
        int density = metrics.densityDpi;
        if (width > MAX_WIDTH) {
            height = Math.round(height * (MAX_WIDTH / (float) width));
            width = MAX_WIDTH;
        }
        final int captureWidth = width & ~1;
        final int captureHeight = height & ~1;
        final int captureDensity = density;

        MediaProjectionManager manager =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(Activity.RESULT_OK, resultData);
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopSelf();
            }
        }, handler);

        imageReader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            Image image = reader.acquireLatestImage();
            if (image == null) return;
            try {
                long now = System.currentTimeMillis();
                if (now - lastFrameAt < FRAME_INTERVAL_MS) return;
                lastFrameAt = now;

                Image.Plane plane = image.getPlanes()[0];
                ByteBuffer buffer = plane.getBuffer();
                int rowStride = plane.getRowStride();
                int pixelStride = plane.getPixelStride();

                if (bitmap == null || bitmap.getWidth() != captureWidth
                        || bitmap.getHeight() != captureHeight) {
                    bitmap = Bitmap.createBitmap(captureWidth, captureHeight, Bitmap.Config.ARGB_8888);
                }
                bitmap.eraseColor(Color.BLACK);
                if (pixelStride == 4 && rowStride == captureWidth * 4) {
                    buffer.rewind();
                    bitmap.copyPixelsFromBuffer(buffer);
                } else {
                    int[] pixels = new int[captureWidth * captureHeight];
                    byte[] row = new byte[captureWidth * 4];
                    for (int y = 0; y < captureHeight; y++) {
                        buffer.position(y * rowStride);
                        buffer.get(row, 0, captureWidth * 4);
                        for (int x = 0; x < captureWidth; x++) {
                            int offset = x * pixelStride;
                            int r = row[offset] & 0xFF;
                            int g = row[offset + 1] & 0xFF;
                            int b = row[offset + 2] & 0xFF;
                            int a = row[offset + 3] & 0xFF;
                            pixels[y * captureWidth + x] = (a << 24) | (r << 16) | (g << 8) | b;
                        }
                    }
                    bitmap.setPixels(pixels, 0, captureWidth, 0, 0, captureWidth, captureHeight);
                }

                output.reset();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 55, output);
                ScreenCapturePlugin.emitFrame(
                        Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
            } catch (Exception ignored) {
                // A dropped frame is harmless; the next one will arrive.
            } finally {
                image.close();
            }
        }, handler);

        virtualDisplay = projection.createVirtualDisplay(
                "SabeelScreenShare",
                captureWidth,
                captureHeight,
                captureDensity,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                handler);

        return START_NOT_STICKY;
    }

    private void showForegroundNotification() {
        NotificationManager manager =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel =
                    new NotificationChannel(CHANNEL_ID, "Sabeel screen sharing", NotificationManager.IMPORTANCE_LOW);
            manager.createNotificationChannel(channel);
        }
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        Notification notification = builder
                .setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentTitle("سبيل ميت")
                .setContentText("جارٍ مشاركة شاشة الجهاز")
                .setOngoing(true)
                .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @Override
    public void onDestroy() {
        if (virtualDisplay != null) {
            virtualDisplay.release();
            virtualDisplay = null;
        }
        if (imageReader != null) {
            imageReader.close();
            imageReader = null;
        }
        if (projection != null) {
            projection.stop();
            projection = null;
        }
        if (handlerThread != null) {
            handlerThread.quitSafely();
            handlerThread = null;
        }
        instance = null;
        ScreenCapturePlugin.notifyExternalStopped();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
