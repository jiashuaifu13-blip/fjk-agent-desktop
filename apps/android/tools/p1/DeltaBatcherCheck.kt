package com.fjk.remote.net

private class Clock {
    var now = 0L
    private data class Task(val time: Long, val action: () -> Unit, var cancelled: Boolean = false)
    private val tasks = mutableListOf<Task>()
    fun schedule(delay: Long, action: () -> Unit): () -> Unit {
        val task = Task(now + delay, action)
        tasks.add(task)
        return { task.cancelled = true }
    }
    fun advance(target: Long) {
        require(target >= now)
        while (true) {
            val task = tasks.filter { it.time <= target }.minByOrNull { it.time } ?: break
            tasks.remove(task)
            now = task.time
            if (!task.cancelled) task.action()
        }
        now = target
    }
}

fun main() {
    val clock = Clock()
    val emissions = mutableListOf<Map<String, String>>()
    val batcher = DeltaBatcher(clock::schedule, { emissions.add(it) })
    val expected = StringBuilder()
    repeat(500) { i ->
        clock.advance(i.toLong())
        val delta = if (i % 5 == 0) " \n" else "字$i"
        expected.append(delta)
        batcher.append("run", delta)
    }
    batcher.flush()
    check(emissions.size == 9) { "expected 9 publishes, got ${emissions.size}" }
    check(emissions.joinToString("") { it.getValue("run") } == expected.toString())
    clock.advance(1000)
    check(emissions.size == 9)
    batcher.append("a", "甲")
    batcher.append("b", "乙")
    batcher.append("a", "丙")
    clock.advance(1059)
    check(emissions.size == 9)
    clock.advance(1060)
    check(emissions.last() == linkedMapOf("a" to "甲丙", "b" to "乙"))
    batcher.append("old", "旧")
    batcher.flush()
    batcher.append("new", "新")
    clock.advance(1119)
    check(emissions.last() == mapOf("old" to "旧"))
    clock.advance(1120)
    check(emissions.last() == mapOf("new" to "新"))
    batcher.flush()
    check(emissions.size == 12)
    println("PASS: 500 deltas -> 9 publishes; exact text; multiple runs; timer cancellation; terminal flush")
}
