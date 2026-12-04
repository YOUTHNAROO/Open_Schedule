package kr.or.youthnaroo.space;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.onesignal.Continue;
import com.onesignal.OneSignal;

@CapacitorPlugin(name = "OneSignalPush")
public class OneSignalPushPlugin extends Plugin {
    private static final String TAG = "OneSignalPushPlugin";
    private static volatile boolean initialized = false;
    private static volatile String currentAppId = null;

    @PluginMethod
    public void initialize(PluginCall call) {
        String appId = call.getString("appId", "");
        if (appId == null || appId.trim().isEmpty()) {
            call.reject("appId is required");
            return;
        }
        try {
            if (!initialized || !appId.equals(currentAppId)) {
                Context appCtx = getContext().getApplicationContext();
                OneSignal.initWithContext(appCtx, appId.trim());
                initialized = true;
                currentAppId = appId.trim();
                Log.i(TAG, "OneSignal initialized");
            }
            JSObject ret = new JSObject();
            ret.put("initialized", true);
            call.resolve(ret);
        } catch (Throwable t) {
            Log.w(TAG, "OneSignal initialize failed (check google-services.json)", t);
            JSObject ret = new JSObject();
            ret.put("initialized", false);
            ret.put("error", t.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void login(PluginCall call) {
        String externalId = call.getString("externalId", "");
        if (externalId == null || externalId.trim().isEmpty()) {
            call.reject("externalId is required");
            return;
        }
        try {
            if (initialized) {
                OneSignal.login(externalId.trim());
            }
            JSObject ret = new JSObject();
            ret.put("ok", initialized);
            call.resolve(ret);
        } catch (Throwable t) {
            Log.w(TAG, "OneSignal login failed", t);
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void logout(PluginCall call) {
        try {
            if (initialized) {
                OneSignal.logout();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            Log.w(TAG, "OneSignal logout failed", t);
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean osEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean runtimeGranted = ContextCompat.checkSelfPermission(
                ctx, Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
            osEnabled = osEnabled && runtimeGranted;
        }

        boolean sdkPerm = osEnabled;
        boolean optedIn = false;
        boolean canRequest = !osEnabled;
        if (initialized) {
            try {
                sdkPerm = OneSignal.getNotifications().getPermission() && osEnabled;
                optedIn = OneSignal.getUser().getPushSubscription().getOptedIn();
                canRequest = OneSignal.getNotifications().getCanRequestPermission();
            } catch (Throwable t) {
                Log.w(TAG, "OneSignal status check fallback", t);
            }
        }

        JSObject ret = new JSObject();
        ret.put("initialized", initialized);
        ret.put("granted", sdkPerm);
        ret.put("optedIn", optedIn);
        ret.put("canRequest", canRequest);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        boolean fallbackToSettings = Boolean.TRUE.equals(call.getBoolean("fallbackToSettings", true));
        if (!initialized) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("reason", "not_initialized");
            call.resolve(ret);
            return;
        }
        try {
            OneSignal.getNotifications().requestPermission(
                fallbackToSettings,
                Continue.with(result -> {
                    boolean granted = result.isSuccess() && Boolean.TRUE.equals(result.getData());
                    if (granted) {
                        try {
                            OneSignal.getUser().getPushSubscription().optIn();
                        } catch (Throwable ignored) {}
                    }
                    JSObject ret = new JSObject();
                    ret.put("granted", granted);
                    call.resolve(ret);
                })
            );
        } catch (Throwable t) {
            Log.w(TAG, "OneSignal requestPermission failed", t);
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("error", t.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void optIn(PluginCall call) {
        try {
            if (initialized) {
                OneSignal.getUser().getPushSubscription().optIn();
            }
            call.resolve(new JSObject().put("ok", initialized));
        } catch (Throwable t) {
            call.resolve(new JSObject().put("ok", false));
        }
    }

    @PluginMethod
    public void optOut(PluginCall call) {
        try {
            if (initialized) {
                OneSignal.getUser().getPushSubscription().optOut();
            }
            call.resolve(new JSObject().put("ok", initialized));
        } catch (Throwable t) {
            call.resolve(new JSObject().put("ok", false));
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent.setAction("android.settings.APP_NOTIFICATION_SETTINGS");
                intent.putExtra("app_package", ctx.getPackageName());
                intent.putExtra("app_uid", ctx.getApplicationInfo().uid);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve(new JSObject().put("ok", true));
        } catch (Throwable t) {
            Log.w(TAG, "Failed to open notification settings", t);
            call.resolve(new JSObject().put("ok", false));
        }
    }
}
