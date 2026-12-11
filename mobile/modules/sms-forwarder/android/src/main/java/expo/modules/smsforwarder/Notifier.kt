package expo.modules.smsforwarder

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import org.json.JSONObject

// Shows the outcome of a forwarded bank SMS. Runs on the phone after the server replies, so it needs
// no push service: the SMS that started it is the trigger.
object Notifier {
  private const val CHANNEL = "buckme_savings"

  fun allowed(ctx: Context): Boolean {
    if (Build.VERSION.SDK_INT < 33) return true
    return ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
  }

  private fun rupees(paise: Long): String {
    val r = paise / 100
    val p = paise % 100
    return if (p == 0L) "₹$r" else "₹$r.${p.toString().padStart(2, '0')}"
  }

  /** Builds title and text from the server's /sms reply, or null when there is nothing worth saying. */
  fun describe(reply: String): Pair<String, String>? {
    val root = try { JSONObject(reply) } catch (e: Exception) { return null }
    val result = root.optJSONObject("result") ?: return null
    if (result.optBoolean("duplicate", false)) return null
    val proposal = result.optJSONObject("proposal") ?: return null
    val txn = result.optJSONObject("transaction")
    val amount = proposal.optLong("amount", 0)
    val explanation = proposal.optString("explanation", "")
    val paid = txn?.let { " on your ${rupees(it.optLong("amount", 0))} payment to ${it.optString("merchant", "").ifBlank { "someone" }}" } ?: ""
    return when (proposal.optString("status")) {
      "executed" -> {
        val auto = proposal.optString("policy_reason").contains("mandate")
        Pair(
          if (auto) "Saved ${rupees(amount)} automatically" else "Saved ${rupees(amount)}",
          explanation.ifBlank { "BuckMe set aside ${rupees(amount)}$paid." },
        )
      }
      "pending_approval" -> Pair(
        "${rupees(amount)} saving waits for your OK",
        "Round-up$paid. Tap to approve or decline.",
      )
      else -> null
    }
  }

  fun show(ctx: Context, reply: String) {
    if (!allowed(ctx)) return
    val (title, text) = describe(reply) ?: return
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Savings", NotificationManager.IMPORTANCE_DEFAULT).apply {
        description = "Savings BuckMe made or wants you to approve"
      })
    }
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("buckme://inbox")).setPackage(ctx.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(ctx)
    val n = builder
      .setSmallIcon(ctx.applicationInfo.icon)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setContentIntent(tap)
      .setAutoCancel(true)
      .build()
    try {
      nm.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), n)
    } catch (e: SecurityException) {
      // permission was revoked between the check and the call
    }
  }
}
