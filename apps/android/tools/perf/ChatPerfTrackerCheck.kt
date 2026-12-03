package com.fjk.remote.net

private fun ns(ms: Long) = ms * 1_000_000L
fun main() {
    val samples = mutableListOf<ChatPerfTracker.Sample>()
    val t = ChatPerfTracker(samples::add)
    t.start("a", "s", ns(100)); t.sent("a", "1", ns(105))
    t.firstText("unrelated", "s", ns(110))
    t.firstText("run-a", "s", ns(130)); t.uiPublished("run-a", "s", ns(160))
    t.terminal("run-a", "s", "completed", ns(190))
    check(samples.isEmpty())
    t.ack("1", "run-a", true, ns(200))
    check(samples.single().let { it.ttftMs == 30L && it.ackMs == 95L && it.enqueueMs == 5L && it.uiFirstMs == 60L && it.batchMs == 30L && it.totalMs == 90L && it.outcome == "completed" })
    t.terminal("run-a", "s", "completed", ns(210)); check(samples.size == 1)

    t.start("b", "s", ns(300)); t.sent("b", "2", ns(310))
    t.start("c", "s", ns(320)); t.sent("c", "3", ns(330))
    t.firstText("run-c", "wrong-session", ns(340))
    t.firstText("b", "s", ns(350)); t.uiPublished("b", "s", ns(360))
    t.ack("3", "run-c", true, ns(370)); t.ack("2", "b", true, ns(380))
    t.firstText("run-c", "s", ns(400)); t.uiPublished("run-c", "s", ns(410))
    t.terminal("b", "s", "completed", ns(420)); t.terminal("run-c", "s", "completed", ns(430))
    check(samples[1].traceId == "b" && samples[1].ttftMs == 50L)
    check(samples[2].traceId == "c" && samples[2].ttftMs == 80L)

    t.start("d", "s", ns(500)); t.sent("d", "4", ns(505)); t.ack("4", "d", false, ns(510))
    check(samples.last().outcome == "rpc_rejected" && samples.last().ttftMs == null)
    t.start("e", "s", ns(600)); t.sent("e", "5", ns(610)); t.ack("5", "e", true, ns(620)); t.endAll("disconnected", ns(630))
    check(samples.last().outcome == "disconnected" && samples.last().ttftMs == null)
    t.start("f", "s", ns(700)); t.sent("f", "6", ns(710)); t.ack("6", null, true, ns(720)); t.terminal("f", "s", "completed", ns(730))
    check(samples.last().outcome == "completed" && samples.last().ttftMs == null)
    t.start("g", "s", ns(800)); t.sent("g", "7", ns(810)); t.ack("7", "g", true, ns(820)); t.terminal("g", "s", "abort_ack", ns(830))
    check(samples.last().outcome == "abort_ack")
    t.start("h", "s", ns(900)); t.fail("h", "observation_timeout", ns(1000))
    check(samples.last().outcome == "observation_timeout" && samples.last().ackMs == null)
    check(samples.size == 8)
    println("ChatPerfTrackerCheck PASS: pre-ACK, exact run binding, overlapping runs, wrong session, duplicate terminal, rejection, disconnect, no-text, abort, timeout")
}
