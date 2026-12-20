import { test } from "node:test"
import assert from "node:assert/strict"
import { loadLib } from "./load-ts.mjs"

const { parseTime, parsePercent, compactTime, resolveSection, sectionArgs } = await loadLib("section")

const TWELVE_HOURS = 12 * 3600

test("reads times the way people type them", () => {
  assert.equal(parseTime("90"), 90)
  assert.equal(parseTime("1:30"), 90)
  assert.equal(parseTime("1:02:03"), 3723)
  assert.equal(parseTime("1h30m"), 5400)
  assert.equal(parseTime("1h30"), 5400)
  assert.equal(parseTime("1h 5m 10s"), 3910)
  assert.equal(parseTime("45m"), 2700)
  assert.equal(parseTime("90s"), 90)
  assert.equal(parseTime("1.5h"), 5400)
  assert.equal(parseTime("0"), 0)
  for (const bad of ["", "abc", "1:75", "1::2", "-5", "h", "10%"]) assert.equal(parseTime(bad), null, bad)
})

test("reads percentages, 0 to 100 only", () => {
  assert.equal(parsePercent("10"), 10)
  assert.equal(parsePercent("12.5 %"), 12.5)
  assert.equal(parsePercent("100%"), 100)
  assert.equal(parsePercent("101"), null)
  assert.equal(parsePercent("-1"), null)
  assert.equal(parsePercent("ten"), null)
})

test("compact, colon-free labels for filenames", () => {
  assert.equal(compactTime(0), "0s")
  assert.equal(compactTime(45), "45s")
  assert.equal(compactTime(90), "1m30s")
  assert.equal(compactTime(3600), "1h")
  assert.equal(compactTime(3690), "1h01m30s")
  assert.equal(compactTime(43200), "12h")
})

test("first hour of a 12-hour video", () => {
  const r = resolveSection({ unit: "time", from: "0", to: "60m" }, TWELVE_HOURS)
  assert.equal(r.ok, true)
  assert.deepEqual(r.range, { start: 0, end: 3600 })
  assert.equal(r.length, 3600)
  assert.equal(r.label, "0:00–1:00:00")
})

test("last 10 percent, end left open", () => {
  const r = resolveSection({ unit: "percent", from: "90", to: "" }, TWELVE_HOURS)
  assert.equal(r.ok, true)
  assert.deepEqual(r.range, { start: 38880, end: null })
  assert.equal(r.length, 4320)
  assert.equal(r.label, "10:48:00–end")
})

test("empty fields mean start and end; an end past the video is the end", () => {
  assert.deepEqual(resolveSection({ unit: "time", from: "", to: "5:00" }, 600).range, { start: 0, end: 300 })
  assert.deepEqual(resolveSection({ unit: "time", from: "5:00", to: "99:00" }, 600).range, { start: 300, end: null })
  const whole = resolveSection({ unit: "time", from: "", to: "" }, 600)
  assert.equal(whole.ok && whole.whole, true)
  assert.equal(resolveSection({ unit: "percent", from: "0", to: "100" }, 600).whole, true)
})

test("refuses ranges that can't work", () => {
  assert.equal(resolveSection({ unit: "time", from: "10:00", to: "5:00" }, 3600).ok, false)
  assert.equal(resolveSection({ unit: "time", from: "5:00", to: "5:00" }, 3600).ok, false)
  assert.equal(resolveSection({ unit: "time", from: "2h", to: "" }, 3600).ok, false)
  assert.equal(resolveSection({ unit: "time", from: "soon", to: "" }, 3600).ok, false)
  assert.equal(resolveSection({ unit: "percent", from: "50", to: "40" }, 3600).ok, false)
  // percentages need a known length
  assert.equal(resolveSection({ unit: "percent", from: "10", to: "20" }, undefined).ok, false)
})

test("times still work when the length is unknown", () => {
  const r = resolveSection({ unit: "time", from: "1:00", to: "" }, undefined)
  assert.equal(r.ok, true)
  assert.deepEqual(r.range, { start: 60, end: null })
  assert.equal(r.length, null)
})

test("yt-dlp args: section plus a [clip] title prefix with no colon in FROM", () => {
  const args = sectionArgs({ start: 3600, end: 5430.5 })
  assert.deepEqual(args, ["--download-sections", "*3600-5430.5", "--parse-metadata", "[clip 1h-1h30m31s] %(title)s:title"])
  assert.deepEqual(sectionArgs({ start: 38880, end: null }).slice(0, 2), ["--download-sections", "*38880-inf"])
  // yt-dlp splits FROM:TO on the first unescaped colon, so FROM must hold none
  const meta = args[3]
  assert.equal(meta.indexOf(":"), meta.lastIndexOf(":"))
  assert.ok(meta.endsWith(":title"))
  // Android pairs a flag with the next arg unless it starts with "-"
  for (let i = 1; i < args.length; i += 2) assert.ok(!args[i].startsWith("-"))
})
