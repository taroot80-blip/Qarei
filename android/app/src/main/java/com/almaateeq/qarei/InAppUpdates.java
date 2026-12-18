package com.almaateeq.qarei;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Application;
import android.os.Bundle;
import android.os.SystemClock;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * تحديثات Google Play من داخل التطبيق، بسطر واحد في الشاشة الرئيسية: InAppUpdates.attach(this)
 * - مرن (الافتراضي): يُنزَّل التحديث في الخلفية ويُكمل المستخدم استعمال التطبيق، ثم يُسأل عن إعادة التشغيل.
 * - إجباري: حين تُرفع النسخة بأولوية تحديث 4 أو 5 (inAppUpdatePriority في Play)، تُغطّى الشاشة حتى يكتمل التحديث،
 *   ومن ألغاه يُعرض عليه من جديد عند عودته إلى التطبيق.
 * لا يعمل إلا في نسخة مثبّتة من Google Play؛ وفي غيرها يُتجاهل بصمت.
 */
final class InAppUpdates implements Application.ActivityLifecycleCallbacks {
    static final int REQ_UPDATE = 9021;
    /** الأولوية من 0 إلى 5 تُحدَّد عند الرفع؛ 4 فما فوق = تحديث ضروري إجباري. */
    static final int FORCED_PRIORITY = 4;

    private final Activity activity;
    private final AppUpdateManager manager;
    private boolean forcedShown = false;
    private boolean askedRestart = false;
    private long lastStart = 0;

    private final InstallStateUpdatedListener listener = state -> {
        if (state.installStatus() == InstallStatus.DOWNLOADED) askRestart();
    };

    /** يُستدعى مرة واحدة بعد super.onCreate في الشاشة الرئيسية. */
    static void attach(Activity a) {
        try {
            InAppUpdates u = new InAppUpdates(a);
            a.getApplication().registerActivityLifecycleCallbacks(u);
            u.check();
        } catch (Throwable ignored) { }
    }

    private InAppUpdates(Activity a) {
        activity = a;
        manager = AppUpdateManagerFactory.create(a.getApplicationContext());
        manager.registerListener(listener);
    }

    private void check() {
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return;
            boolean forced = info.updatePriority() >= FORCED_PRIORITY;
            if (forced && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) start(info, AppUpdateType.IMMEDIATE);
            else if (info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) start(info, AppUpdateType.FLEXIBLE);
        });
    }

    private void start(AppUpdateInfo info, int type) {
        long now = SystemClock.elapsedRealtime();
        if (now - lastStart < 3000) return;
        lastStart = now;
        try {
            if (type == AppUpdateType.IMMEDIATE) forcedShown = true;
            manager.startUpdateFlowForResult(info, activity, AppUpdateOptions.newBuilder(type).build(), REQ_UPDATE);
        } catch (Exception ignored) { }
    }

    private void askRestart() {
        if (askedRestart || activity.isFinishing() || activity.isDestroyed()) return;
        askedRestart = true;
        activity.runOnUiThread(() -> {
            try {
                new AlertDialog.Builder(activity)
                        .setTitle("التحديث جاهز")
                        .setMessage("نُزِّلت النسخة الجديدة. أعد تشغيل التطبيق الآن لتثبيتها؟")
                        .setPositiveButton("إعادة التشغيل", (d, w) -> manager.completeUpdate())
                        .setNegativeButton("لاحقًا", (d, w) -> askedRestart = false)
                        .setCancelable(true)
                        .show();
            } catch (Exception ignored) { askedRestart = false; }
        });
    }

    /** عند العودة إلى التطبيق: يكمل التحديث الإجباري إن قُطع أو أُلغي، ويذكّر بتثبيت المرن إن اكتمل تنزيله. */
    @Override public void onActivityResumed(Activity a) {
        if (a != activity) return;
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            if (info.installStatus() == InstallStatus.DOWNLOADED) { askRestart(); return; }
            if (info.updatePriority() < FORCED_PRIORITY) return;
            int av = info.updateAvailability();
            if (av == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                    || (forcedShown && av == UpdateAvailability.UPDATE_AVAILABLE
                        && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE))) start(info, AppUpdateType.IMMEDIATE);
        });
    }

    @Override public void onActivityDestroyed(Activity a) {
        if (a != activity) return;
        try { manager.unregisterListener(listener); } catch (Exception ignored) { }
        a.getApplication().unregisterActivityLifecycleCallbacks(this);
    }

    @Override public void onActivityCreated(Activity a, Bundle b) { }
    @Override public void onActivityStarted(Activity a) { }
    @Override public void onActivityPaused(Activity a) { }
    @Override public void onActivityStopped(Activity a) { }
    @Override public void onActivitySaveInstanceState(Activity a, Bundle b) { }
}
