package com.fjk.remote.net

/** Single-owner accumulator. schedule must enqueue, not invoke the callback inline. */
internal class DeltaBatcher(
    private val schedule: (Long, () -> Unit) -> (() -> Unit),
    private val publish: (Map<String, String>) -> Unit,
    private val windowMs: Long = 60L
) {
    private val pending = linkedMapOf<String, StringBuilder>()
    private var cancelTimer: (() -> Unit)? = null
    private var generation = 0L

    fun append(id: String, delta: String) {
        if (delta.isEmpty()) return
        pending.getOrPut(id) { StringBuilder() }.append(delta)
        if (cancelTimer == null) {
            val ticket = ++generation
            cancelTimer = schedule(windowMs) {
                if (ticket == generation) flush()
            }
        }
    }

    fun flush() {
        generation++
        cancelTimer?.invoke()
        cancelTimer = null
        if (pending.isEmpty()) return
        val batch = pending.mapValues { it.value.toString() }
        pending.clear()
        publish(batch)
    }
}
