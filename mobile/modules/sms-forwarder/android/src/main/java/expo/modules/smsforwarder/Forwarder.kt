package expo.modules.smsforwarder

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object Forwarder {
  private const val PREFS = "buckme_sms"
  private const val MAX_QUEUE = 50
  private val lock = Any()

  private val txnWord = Regex("(?i)\\b(debited|credited|sent|received|spent|paid|withdrawn|deposited)\\b")
  private val money = Regex("(?i)(rs\\.?|inr|₹)\\s*[0-9]")
  private val secretCode = Regex("(?i)(otp|one[ -]?time|code|password|passcode)[^0-9]{0,25}\\b[0-9]{4,8}\\b")
  private val phoneNumber = Regex("^\\+?[0-9 ]{6,}$")

  fun prefs(ctx: Context): SharedPreferences = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun looksLikeBankSms(sender: String, body: String): Boolean {
    if (sender.isBlank() || phoneNumber.matches(sender.trim())) return false
    if (secretCode.containsMatchIn(body)) return false
    return txnWord.containsMatchIn(body) && money.containsMatchIn(body)
  }

  fun enqueue(ctx: Context, body: String) {
    synchronized(lock) {
      val p = prefs(ctx)
      val q = JSONArray(p.getString("queue", "[]"))
      q.put(body.take(1000))
      val trimmed = JSONArray()
      val start = maxOf(0, q.length() - MAX_QUEUE)
      for (i in start until q.length()) trimmed.put(q.getString(i))
      p.edit().putString("queue", trimmed.toString()).apply()
    }
  }

  fun pendingCount(ctx: Context): Int = JSONArray(prefs(ctx).getString("queue", "[]")).length()

  fun status(ctx: Context): Map<String, Any> {
    val p = prefs(ctx)
    return mapOf(
      "enabled" to p.getBoolean("enabled", false),
      "last" to (p.getString("last", "") ?: ""),
      "forwarded" to p.getInt("forwarded", 0),
      "pending" to pendingCount(ctx),
    )
  }

  fun flush(ctx: Context) {
    synchronized(lock) {
      val p = prefs(ctx)
      if (!p.getBoolean("enabled", false)) return
      val url = p.getString("url", "") ?: ""
      val token = p.getString("token", "") ?: ""
      val user = p.getString("user", "") ?: ""
      if (url.isBlank() || token.isBlank() || user.isBlank()) return
      val q = JSONArray(p.getString("queue", "[]"))
      val keep = JSONArray()
      var sent = 0
      var last = p.getString("last", "") ?: ""
      for (i in 0 until q.length()) {
        val body = q.getString(i)
        val (code, reply) = post(url, token, user, body)
        when {
          code in 200..299 -> {
            sent++
            last = "sent at ${now()}"
            Notifier.show(ctx, reply)
          }
          code == 400 || code == 422 -> last = "skipped one SMS the server could not read (${now()})"
          else -> {
            keep.put(body)
            last = if (code == 401) "wrong access token (${now()})" else "server unreachable, will retry (${now()})"
          }
        }
      }
      p.edit()
        .putString("queue", keep.toString())
        .putInt("forwarded", p.getInt("forwarded", 0) + sent)
        .putString("last", last)
        .apply()
    }
  }

  private fun now(): String = SimpleDateFormat("d MMM HH:mm", Locale.getDefault()).format(Date())

  private fun post(base: String, token: String, user: String, body: String): Pair<Int, String> {
    var conn: HttpURLConnection? = null
    return try {
      val path = base.trimEnd('/') + "/api/users/" + URLEncoder.encode(user, "UTF-8") + "/sms"
      conn = URL(path).openConnection() as HttpURLConnection
      conn.requestMethod = "POST"
      conn.connectTimeout = 15000
      // A free hosted server can take ~60 s to wake up.
      conn.readTimeout = 75000
      conn.doOutput = true
      conn.setRequestProperty("Content-Type", "application/json")
      conn.setRequestProperty("Authorization", "Bearer $token")
      conn.setRequestProperty("ngrok-skip-browser-warning", "1")
      val payload = JSONObject().put("text", body).toString().toByteArray(Charsets.UTF_8)
      conn.outputStream.use { it.write(payload) }
      val code = conn.responseCode
      val reply = if (code in 200..299) conn.inputStream.bufferedReader().use { it.readText().take(20000) } else ""
      Pair(code, reply)
    } catch (e: Exception) {
      Pair(-1, "")
    } finally {
      conn?.disconnect()
    }
  }
}
