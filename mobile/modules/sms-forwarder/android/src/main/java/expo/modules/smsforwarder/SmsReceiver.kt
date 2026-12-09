package expo.modules.smsforwarder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val app = context.applicationContext
    if (!Forwarder.prefs(app).getBoolean("enabled", false)) return
    val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    val bySender = linkedMapOf<String, StringBuilder>()
    for (m in messages) {
      if (m == null) continue
      val sender = m.originatingAddress ?: ""
      bySender.getOrPut(sender) { StringBuilder() }.append(m.messageBody ?: "")
    }
    var queued = false
    for ((sender, body) in bySender) {
      val text = body.toString()
      if (Forwarder.looksLikeBankSms(sender, text)) {
        Forwarder.enqueue(app, text)
        queued = true
      }
    }
    if (!queued) return
    val pending = goAsync()
    Thread {
      try {
        Forwarder.flush(app)
      } finally {
        pending.finish()
      }
    }.start()
  }
}
