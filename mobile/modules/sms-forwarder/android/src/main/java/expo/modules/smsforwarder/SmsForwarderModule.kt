package expo.modules.smsforwarder

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsForwarderModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SmsForwarder")

    AsyncFunction("configure") { url: String, token: String, user: String, enabled: Boolean ->
      Forwarder.prefs(context).edit()
        .putString("url", url)
        .putString("token", token)
        .putString("user", user)
        .putBoolean("enabled", enabled)
        .apply()
      Forwarder.status(context)
    }

    AsyncFunction("status") {
      Forwarder.status(context) + mapOf("notifications" to Notifier.allowed(context))
    }

    AsyncFunction("flush") {
      Forwarder.flush(context)
      Forwarder.status(context)
    }

    AsyncFunction("check") { sender: String, body: String ->
      Forwarder.looksLikeBankSms(sender, body)
    }
  }
}
