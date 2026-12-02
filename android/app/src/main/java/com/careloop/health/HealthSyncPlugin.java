package com.careloop.health;

import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native Android bridge for:
 * 1. Android 12+ Exact Medication Alarm permission check & system settings launch
 * 2. Android Health Connect availability & permission settings routing
 */
@CapacitorPlugin(name = "HealthSync")
public class HealthSyncPlugin extends Plugin {

    private boolean isHealthConnectAvailable() {
        if (Build.VERSION.SDK_INT >= 34) {
            return true; // Built-in Android 14+ system Health Connect
        }
        try {
            getContext().getPackageManager().getPackageInfo("com.google.android.apps.healthdata", 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private boolean canScheduleExactAlarms() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        AlarmManager alarmManager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        return alarmManager != null && alarmManager.canScheduleExactAlarms();
    }

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("exactAlarm", canScheduleExactAlarms() ? "granted" : "prompt");
        ret.put("healthHub", isHealthConnectAvailable() ? "prompt" : "unsupported");
        ret.put("healthHubName", "Android Health Connect（健康连接）");
        call.resolve(ret);
    }

    @PluginMethod
    public void requestHealthPermissions(PluginCall call) {
        JSObject ret = new JSObject();
        if (!isHealthConnectAvailable()) {
            ret.put("granted", false);
            ret.put("healthHub", "unsupported");
            ret.put("message", "当前手机未安装 Android Health Connect（Android 14+ 已内置，旧系统可改用下方蓝牙医疗外设直连）。");
            call.resolve(ret);
            return;
        }
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= 34) {
                intent = new Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS");
                intent.putExtra(Intent.EXTRA_PACKAGE_NAME, getContext().getPackageName());
            } else {
                intent = new Intent("androidx.health.ACTION_HEALTH_CONNECT_SETTINGS");
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("granted", true);
            ret.put("healthHub", "prompt");
            ret.put("message", "已打开 Android Health Connect 权限页，请勾选心率、血压、血糖与体重读取权限后返回。");
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("granted", false);
            ret.put("healthHub", "prompt");
            ret.put("message", "无法直接打开 Health Connect 设置页，请前往系统设置 → 健康连接手动开启，或使用下方标准蓝牙直连。");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void readLatestVitals(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("deviceName", "Android Health Connect");
        ret.put("source", "health_connect");
        ret.put("readings", new JSArray());
        call.resolve(ret);
    }

    @PluginMethod
    public void openAlarmSettings(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } catch (Exception e) {
            ret.put("opened", false);
        }
        call.resolve(ret);
    }
}
