package com.personal.myexpensetracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.Calendar
import java.util.concurrent.TimeUnit

class ArthlyNotificationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  init {
    activeReactContext = reactContext
    ensureChannels(reactContext)
  }

  override fun getName(): String = "ArthlyNotificationModule"

  @ReactMethod
  fun getInitialNotificationRoute(promise: Promise) {
    val route = pendingActionRoute
    pendingActionRoute = null
    promise.resolve(route)
  }

  @ReactMethod
  fun isPermissionGranted(promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        reactContext,
        "android.permission.POST_NOTIFICATIONS"
      ) == PackageManager.PERMISSION_GRANTED
      promise.resolve(granted)
    } else {
      promise.resolve(NotificationManagerCompat.from(reactContext).areNotificationsEnabled())
    }
  }

  @ReactMethod
  fun configureBackgroundSync(apiBaseUrl: String, accessToken: String, dailyHour: Int, dailyMinute: Int, enabled: Boolean) {
    val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit()
      .putString(KEY_API_URL, apiBaseUrl.trimEnd('/'))
      .putString(KEY_ACCESS_TOKEN, accessToken)
      .putBoolean(KEY_BG_ENABLED, enabled)
      .putInt(KEY_DAILY_HOUR, dailyHour)
      .putInt(KEY_DAILY_MIN, dailyMinute)
      .apply()

    val wm = WorkManager.getInstance(reactContext)
    if (!enabled || accessToken.isBlank()) {
      wm.cancelUniqueWork(WORK_PERIODIC_SYNC)
      wm.cancelUniqueWork(WORK_DAILY_REMINDER)
      return
    }

    val constraints = Constraints.Builder()
      .setRequiredNetworkType(NetworkType.CONNECTED)
      .build()

    val periodicReq = PeriodicWorkRequestBuilder<ArthlyNotificationWorker>(4, TimeUnit.HOURS)
      .setConstraints(constraints)
      .build()
    wm.enqueueUniquePeriodicWork(WORK_PERIODIC_SYNC, ExistingPeriodicWorkPolicy.UPDATE, periodicReq)

    // Schedule daily evening/preferred reminder
    val now = Calendar.getInstance()
    val target = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, dailyHour.coerceIn(0, 23))
      set(Calendar.MINUTE, dailyMinute.coerceIn(0, 59))
      set(Calendar.SECOND, 0)
      if (before(now)) add(Calendar.DAY_OF_YEAR, 1)
    }
    val initialDelayMin = ((target.timeInMillis - now.timeInMillis) / 60000L).coerceAtLeast(1L)

    val dailyReq = PeriodicWorkRequestBuilder<ArthlyNotificationWorker>(24, TimeUnit.HOURS)
      .setInitialDelay(initialDelayMin, TimeUnit.MINUTES)
      .build()
    wm.enqueueUniquePeriodicWork(WORK_DAILY_REMINDER, ExistingPeriodicWorkPolicy.UPDATE, dailyReq)
  }

  @ReactMethod
  fun triggerBackgroundSyncNow() {
    val req = OneTimeWorkRequestBuilder<ArthlyNotificationWorker>().build()
    WorkManager.getInstance(reactContext).enqueue(req)
  }

  @ReactMethod
  fun clearSession() {
    val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    prefs.edit().remove(KEY_ACCESS_TOKEN).putBoolean(KEY_BG_ENABLED, false).apply()
    val wm = WorkManager.getInstance(reactContext)
    wm.cancelUniqueWork(WORK_PERIODIC_SYNC)
    wm.cancelUniqueWork(WORK_DAILY_REMINDER)
  }

  @ReactMethod
  fun showLocalNotification(
    title: String,
    body: String,
    channelId: String?,
    actionRoute: String?,
    dedupKey: String?
  ) {
    val ch = channelId ?: CHANNEL_REMINDERS
    val key = dedupKey ?: "${title.hashCode()}_${System.currentTimeMillis() / 60000}"
    displayNotification(reactContext, title, body, ch, actionRoute ?: "/notifications", key)
  }

  @ReactMethod
  fun addListener(eventName: String) {
  }

  @ReactMethod
  fun removeListeners(count: Int) {
  }

  companion object {
    const val PREFS_NAME = "arthly_notif_prefs"
    const val KEY_API_URL = "api_url"
    const val KEY_ACCESS_TOKEN = "access_token"
    const val KEY_BG_ENABLED = "bg_enabled"
    const val KEY_DAILY_HOUR = "daily_hour"
    const val KEY_DAILY_MIN = "daily_min"
    const val KEY_SHOWN_IDS = "shown_notif_ids"

    const val CHANNEL_ALERTS = "arthly_alerts"
    const val CHANNEL_SUMMARIES = "arthly_summaries"
    const val CHANNEL_REMINDERS = "arthly_reminders"

    const val EXTRA_ACTION_ROUTE = "arthly_action_route"
    private const val WORK_PERIODIC_SYNC = "arthly_bg_alerts_sync"
    private const val WORK_DAILY_REMINDER = "arthly_daily_spending_reminder"

    @Volatile
    private var pendingActionRoute: String? = null

    @Volatile
    private var activeReactContext: ReactApplicationContext? = null

    fun ensureChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

      val chAlerts = NotificationChannel(
        CHANNEL_ALERTS,
        "Budget & Spending Alerts",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Budget threshold warnings, unusual spending alerts, and auto-saved UPI expenses"
      }
      val chSummaries = NotificationChannel(
        CHANNEL_SUMMARIES,
        "Daily & Monthly Summaries",
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        description = "Daily expense summaries and monthly income/savings reports"
      }
      val chReminders = NotificationChannel(
        CHANNEL_REMINDERS,
        "Smart Reminders & AI Tips",
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        description = "Savings goal progress, recurring bill reminders, and AI tips"
      }

      nm.createNotificationChannel(chAlerts)
      nm.createNotificationChannel(chSummaries)
      nm.createNotificationChannel(chReminders)
    }

    fun hasBeenShown(context: Context, key: String): Boolean {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val existing = prefs.getStringSet(KEY_SHOWN_IDS, emptySet()) ?: emptySet()
      return existing.contains(key)
    }

    fun markShown(context: Context, key: String) {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val existing = (prefs.getStringSet(KEY_SHOWN_IDS, emptySet()) ?: emptySet()).toMutableList()
      if (!existing.contains(key)) {
        existing.add(key)
        val trimmed = if (existing.size > 200) existing.takeLast(200) else existing
        prefs.edit().putStringSet(KEY_SHOWN_IDS, trimmed.toSet()).apply()
      }
    }

    fun displayNotification(
      context: Context,
      title: String,
      body: String,
      channelId: String,
      actionRoute: String,
      dedupKey: String
    ) {
      if (dedupKey.isNotBlank() && hasBeenShown(context, dedupKey)) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val granted = ContextCompat.checkSelfPermission(
          context,
          "android.permission.POST_NOTIFICATIONS"
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return
      }

      ensureChannels(context)

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        putExtra(EXTRA_ACTION_ROUTE, actionRoute)
      } ?: Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        putExtra(EXTRA_ACTION_ROUTE, actionRoute)
      }

      val notifId = dedupKey.hashCode()
      val pendingIntent = PendingIntent.getActivity(
        context,
        notifId,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )

      val builder = NotificationCompat.Builder(context, channelId)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)
        .setPriority(
          if (channelId == CHANNEL_ALERTS) NotificationCompat.PRIORITY_HIGH
          else NotificationCompat.PRIORITY_DEFAULT
        )

      try {
        NotificationManagerCompat.from(context).notify(notifId, builder.build())
        if (dedupKey.isNotBlank()) markShown(context, dedupKey)
      } catch (_: SecurityException) {
      }
    }

    fun handleTapIntent(intent: Intent?) {
      val route = intent?.getStringExtra(EXTRA_ACTION_ROUTE) ?: return
      if (route.isBlank()) return
      val ctx = activeReactContext
      if (ctx != null && ctx.hasActiveReactInstance()) {
        ctx
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit("ArthlyNotificationTap", route)
      } else {
        pendingActionRoute = route
      }
    }
  }
}
