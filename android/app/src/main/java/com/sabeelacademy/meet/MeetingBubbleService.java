package com.sabeelacademy.meet;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import android.content.pm.ServiceInfo;

/**
 * Keeps the meeting process alive while the student is outside the app. It is
 * also the home of the floating share chip: one overlay surface, not two
 * competing badges. A foreground service with the correct media/microphone/
 * camera types is started as soon as the lesson joins, before the app can be
 * backgrounded — Android 14+ forbids starting microphone services afterwards.
 */
public class MeetingBubbleService extends Service {
    private static final String CHANNEL_ID = "sabeel_meeting";
    private static final int NOTIFICATION_ID = 1002;
    private static final long KEEP_ALIVE_MS = 5000;

    private static MeetingBubbleService instance;
    private static String latestLabel = "سبيل";

    private WindowManager windowManager;
    private View bubble;
    private WindowManager.LayoutParams bubbleParams;
    private TextView labelView;
    private View speakingDot;

    private View shareChip;
    private WindowManager.LayoutParams shareChipParams;
    private TextView shareChipLabel;
    private boolean sharingScreen;

    private final Handler keepAliveHandler = new Handler(Looper.getMainLooper());
    private final Runnable keepAlive = new Runnable() {
        @Override
        public void run() {
            MeetingBubblePlugin.pingWebView();
            keepAliveHandler.postDelayed(this, KEEP_ALIVE_MS);
        }
    };

    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioManager.OnAudioFocusChangeListener focusListener;
    private boolean audioFocused;

    public static boolean isRunning() {
        return instance != null;
    }

    public static MeetingBubbleService instance() {
        return instance;
    }

    /** Called from the JS bridge whenever speaker activity changes. */
    public static void update(String label, boolean speaking) {
        if (label != null) latestLabel = label;
        final MeetingBubbleService service = instance;
        if (service == null || service.bubble == null) return;
        service.bubble.post(() -> {
            if (service.labelView != null && label != null) {
                service.labelView.setText(label);
            }
            if (service.speakingDot != null) {
                service.speakingDot.setScaleX(speaking ? 1.5f : 1f);
                service.speakingDot.setScaleY(speaking ? 1.5f : 1f);
                service.speakingDot.setAlpha(speaking ? 1f : 0.45f);
            }
        });
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createNotificationChannel();
        acquireAudioFocus();
        acquireWakeLock();
        keepAliveHandler.post(keepAlive);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String label = intent != null && intent.getStringExtra("label") != null
                ? intent.getStringExtra("label") : "سبيل";
        latestLabel = label;
        startForegroundWithTypes();
        return START_STICKY;
    }

    /**
     * Only claim types we really hold runtime permissions for. Declaring a
     * microphone/camera FGS without the matching grant throws SecurityException
     * on Android 14+, which would kill the keep-alive service entirely.
     */
    private int currentTypes() {
        int types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED) {
            types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
        }
        return types;
    }

    private void startForegroundWithTypes() {
        Notification notification = buildNotification(latestLabel);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, currentTypes());
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    /** Re-run when a permission is granted or the mic/camera state changes. */
    public void syncTypes() {
        if (instance == this) startForegroundWithTypes();
    }

    private void acquireAudioFocus() {
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build();
        focusListener = focusChange -> {
            // Never abandon the lesson because another app briefly asked for
            // focus; keeping our request alive lets Android duck *them*, not us.
        };
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attributes)
                    .setOnAudioFocusChangeListener(focusListener)
                    .build();
            audioFocused = audioManager.requestAudioFocus(audioFocusRequest)
                    == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } else {
            audioFocused = audioManager.requestAudioFocus(
                    focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN)
                    == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
    }

    private void acquireWakeLock() {
        PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (powerManager == null) return;
        wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sabeel:meeting");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Sabeel meeting", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Keeps your Sabeel meeting connected in the background");
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private Notification buildNotification(String label) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent contentIntent = PendingIntent.getActivity(this, 7, open, flags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setContentTitle("سبيل ميت")
                .setContentText("الاجتماع متصل · " + label)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private boolean canOverlay() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
    }

    private WindowManager window() {
        if (windowManager == null) {
            windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        }
        return windowManager;
    }

    private int overlayType() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
    }

    private void addBubble(String label) {
        if (bubble != null || !canOverlay() || window() == null) return;

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.HORIZONTAL);
        container.setGravity(Gravity.CENTER_VERTICAL);
        container.setPadding(dp(10), dp(6), dp(12), dp(6));
        GradientDrawable background = new GradientDrawable();
        background.setShape(GradientDrawable.OVAL);
        background.setColor(Color.parseColor("#121212"));
        background.setStroke(dp(1), Color.parseColor("#8FD3FF"));
        container.setBackground(background);

        speakingDot = new View(this);
        LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotParams.setMargins(0, 0, dp(6), 0);
        speakingDot.setLayoutParams(dotParams);
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(Color.parseColor("#8FD3FF"));
        speakingDot.setBackground(dot);
        speakingDot.setAlpha(0.45f);
        container.addView(speakingDot);

        labelView = new TextView(this);
        labelView.setText(label);
        labelView.setTextColor(Color.parseColor("#8FD3FF"));
        labelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        labelView.setMaxWidth(dp(150));
        labelView.setSingleLine(true);
        labelView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        container.addView(labelView);

        bubbleParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        bubbleParams.gravity = Gravity.TOP | Gravity.START;
        bubbleParams.x = dp(12);
        bubbleParams.y = dp(120);
        makeDraggable(container, bubbleParams, false);
        bubble = container;
        try {
            window().addView(bubble, bubbleParams);
        } catch (Exception ignored) {
            bubble = null;
        }
    }

    private void makeDraggable(View view, WindowManager.LayoutParams params, boolean tapOnly) {
        final float[] down = new float[2];
        final int[] start = new int[2];
        final boolean[] moved = new boolean[1];
        view.setOnTouchListener((v, event) -> {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    down[0] = event.getRawX();
                    down[1] = event.getRawY();
                    start[0] = params.x;
                    start[1] = params.y;
                    moved[0] = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    int dx = Math.round(event.getRawX() - down[0]);
                    int dy = Math.round(event.getRawY() - down[1]);
                    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved[0] = true;
                    params.x = Math.max(0, start[0] + dx);
                    params.y = Math.max(0, start[1] + dy);
                    if (windowManager != null && v.getParent() != null) {
                        windowManager.updateViewLayout(v, params);
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                    if (!moved[0] && tapOnly) v.performClick();
                    return true;
                default:
                    return false;
            }
        });
    }

    private void removeView(View view) {
        if (view == null) return;
        try {
            if (view.getParent() != null && windowManager != null) windowManager.removeView(view);
        } catch (Exception ignored) {
            // The window may already have been removed by the system.
        }
    }

    public void showBubble(String label) {
        keepAliveHandler.post(this::showBubbleNow);
        final MeetingBubbleService service = this;
        if (label != null) latestLabel = label;
        keepAliveHandler.post(() -> {
            if (service.labelView != null && label != null) service.labelView.setText(label);
        });
    }

    private void showBubbleNow() {
        addBubble(latestLabel);
    }

    public void hideBubble() {
        keepAliveHandler.post(() -> {
            removeView(bubble);
            bubble = null;
            labelView = null;
            speakingDot = null;
        });
    }

    /** Small floating control shown when Share is pressed inside Android PiP. */
    public void showShareChip() {
        keepAliveHandler.post(() -> {
            if (shareChip != null || !canOverlay() || window() == null) return;
            LinearLayout container = new LinearLayout(this);
            container.setOrientation(LinearLayout.HORIZONTAL);
            container.setGravity(Gravity.CENTER);
            container.setPadding(dp(12), dp(8), dp(12), dp(8));
            GradientDrawable background = new GradientDrawable();
            background.setShape(GradientDrawable.RECTANGLE);
            background.setCornerRadius(dp(18));
            background.setColor(Color.parseColor("#121212"));
            background.setStroke(dp(1), Color.parseColor("#8FD3FF"));
            container.setBackground(background);

            shareChipLabel = new TextView(this);
            shareChipLabel.setTextColor(Color.parseColor("#8FD3FF"));
            shareChipLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            shareChipLabel.setSingleLine(true);
            container.addView(shareChipLabel);
            updateShareChipLabel();

            shareChipParams = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    overlayType(),
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                    PixelFormat.TRANSLUCENT);
            shareChipParams.gravity = Gravity.TOP | Gravity.START;
            shareChipParams.x = dp(12);
            shareChipParams.y = dp(170);
            makeDraggable(container, shareChipParams, true);
            container.setOnClickListener(v -> {
                if (ScreenCaptureService.isRunning()) {
                    ScreenCapturePlugin.stopFromWidget();
                    sharingScreen = false;
                    updateShareChipLabel();
                } else {
                    ScreenCapturePlugin.requestFromWidget(this);
                }
            });

            shareChip = container;
            try {
                window().addView(shareChip, shareChipParams);
            } catch (Exception ignored) {
                shareChip = null;
            }
        });
    }

    public void hideShareChip() {
        keepAliveHandler.post(() -> {
            removeView(shareChip);
            shareChip = null;
            shareChipLabel = null;
            sharingScreen = false;
        });
    }

    public void setSharing(boolean sharing) {
        sharingScreen = sharing;
        keepAliveHandler.post(this::updateShareChipLabel);
    }

    private void updateShareChipLabel() {
        if (shareChipLabel != null) {
            shareChipLabel.setText(sharingScreen ? "إيقاف المشاركة" : "مشاركة الشاشة");
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        keepAliveHandler.removeCallbacks(keepAlive);
        hideBubble();
        hideShareChip();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else if (focusListener != null) {
                audioManager.abandonAudioFocus(focusListener);
                audioFocused = false;
            }
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
