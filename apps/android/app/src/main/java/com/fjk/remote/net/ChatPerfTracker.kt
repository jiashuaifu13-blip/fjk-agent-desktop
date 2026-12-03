package com.fjk.remote.net

/** Main-thread confined. Pure Kotlin so correlation can be regression-tested on JVM.
 * Times are monotonic nanoseconds; null means unobserved, never zero-filled.
 * No user text, token, session key or gateway run ID leaves this class in logs.
 */
internal class ChatPerfTracker(private val emit: (Sample) -> Unit) {
    data class Sample(
        val traceId: String, val outcome: String,
        val enqueueMs: Long?, val ackMs: Long?, val ttftMs: Long?,
        val uiFirstMs: Long?, val batchMs: Long?, val totalMs: Long?
    )
    private data class Observation(
        var key: String? = null, var first: Long? = null, var ui: Long? = null,
        var terminal: Long? = null, var outcome: String? = null
    )
    private data class Trace(
        val id: String, val key: String, val start: Long,
        var run: String? = null, var rpc: String? = null,
        var sent: Long? = null, var ack: Long? = null,
        val observed: Observation = Observation()
    )
    private val traces = linkedMapOf<String, Trace>()
    private val rpcIds = mutableMapOf<String, String>()
    private val candidates = linkedMapOf<String, Observation>()

    fun start(id: String, key: String, at: Long) {
        if (traces.size >= 64) finish(traces.values.first(), "tracker_capacity", at)
        traces[id] = Trace(id, key, at)
    }
    fun sent(id: String, rpcId: String, at: Long) {
        val t = traces[id] ?: return
        t.sent = at; t.rpc = rpcId; rpcIds[rpcId] = id
    }
    fun hasRpc() = rpcIds.isNotEmpty()
    fun ack(rpcId: String, runId: String?, ok: Boolean, at: Long) {
        val id = rpcIds.remove(rpcId) ?: return
        val t = traces[id] ?: return
        t.ack = at
        if (!ok) { finish(t, "rpc_rejected", at); return }
        // A matching idempotency key is safe even before ACK; a different run
        // may only be bound by the explicit ACK. Never guess by arrival order.
        t.run = runId?.takeIf { it.isNotBlank() } ?: id
        val candidate = candidates.remove(t.run)
        if (candidate != null && (candidate.key == null || candidate.key == t.key)) {
            val o = t.observed
            o.first = earliest(o.first, candidate.first?.takeIf { it >= t.start })
            o.ui = earliest(o.ui, candidate.ui?.takeIf { it >= t.start })
            if (o.terminal == null && candidate.terminal != null && candidate.terminal!! >= t.start) {
                o.terminal = candidate.terminal; o.outcome = candidate.outcome
            }
        }
        maybeFinish(t)
    }
    private fun earliest(a: Long?, b: Long?): Long? = when {
        a == null -> b
        b == null -> a
        else -> minOf(a, b)
    }
    private fun matches(run: String, key: String?): Trace? = traces.values.singleOrNull {
        (it.run ?: it.id) == run && (key.isNullOrBlank() || it.key == key)
    }
    private fun update(run: String, key: String?, at: Long, change: (Observation) -> Unit) {
        if (run.isBlank()) return
        val t = matches(run, key)
        if (t != null) {
            if (at < t.start) return
            change(t.observed); maybeFinish(t); return
        }
        // Buffer bounded pre-ACK observations. Unrelated runs never become
        // samples unless an ACK explicitly supplies their run ID.
        if (traces.values.none { it.ack == null && at >= it.start && (key.isNullOrBlank() || it.key == key) }) return
        val o = candidates.getOrPut(run) { Observation(key?.takeIf { it.isNotBlank() }) }
        if (!key.isNullOrBlank() && o.key != null && o.key != key) return
        if (o.key == null) o.key = key?.takeIf { it.isNotBlank() }
        change(o)
        while (candidates.size > 128) candidates.remove(candidates.keys.first())
    }
    fun firstText(run: String, key: String?, at: Long) = update(run, key, at) { it.first = earliest(it.first, at) }
    fun uiPublished(run: String, key: String?, at: Long) = update(run, key, at) { it.ui = earliest(it.ui, at) }
    fun terminal(run: String, key: String?, outcome: String, at: Long) = update(run, key, at) {
        if (it.terminal == null) { it.terminal = at; it.outcome = outcome }
    }
    fun fail(id: String, outcome: String, at: Long) { traces[id]?.let { finish(it, outcome, at) } }
    fun endAll(outcome: String, at: Long) {
        traces.values.toList().forEach { finish(it, outcome, at) }
        candidates.clear()
    }
    private fun maybeFinish(t: Trace) {
        val end = t.observed.terminal ?: return
        if (t.ack != null) finish(t, t.observed.outcome ?: "unknown", end)
    }
    private fun ms(a: Long?, b: Long?): Long? = if (a == null || b == null || b < a) null else (b - a) / 1_000_000
    private fun finish(t: Trace, outcome: String, at: Long) {
        if (traces.remove(t.id) == null) return
        t.rpc?.let { rpcIds.remove(it) }; t.run?.let { candidates.remove(it) }
        if (traces.isEmpty()) candidates.clear()
        val o = t.observed
        emit(Sample(t.id, outcome, ms(t.start,t.sent), ms(t.sent,t.ack), ms(t.start,o.first),
            ms(t.start,o.ui), ms(o.first,o.ui), ms(t.start,at)))
    }
}
