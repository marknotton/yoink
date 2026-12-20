import { formatDuration } from "./format"

// ── Download only part of a video ────────────────────────────────
// yt-dlp's --download-sections hands the cut to ffmpeg, which seeks into the
// stream and fetches only that stretch, so an hour from a 12-hour video is an
// hour's worth of data, not the whole thing then trimmed.

export type SectionUnit = "time" | "percent"
export type SectionInput = { unit: SectionUnit; from: string; to: string }
/** seconds from the start; end null means "to the end of the video" */
export type SectionRange = { start: number; end: number | null }
export type SectionResult =
  | { ok: true; range: SectionRange; whole: boolean; length: number | null; label: string }
  | { ok: false; error: string }

const round = (n: number) => Math.round(n * 1000) / 1000

// "90", "1:30", "1:02:03", "1h30m", "45m", "90s", "1.5h" → seconds
export function parseTime(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "")
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s)) {
    const parts = s.split(":").map(Number)
    if (parts.slice(1).some((p) => p >= 60)) return null
    return parts.reduce((total, p) => total * 60 + p, 0)
  }
  // "1h30" reads as 1h30m, not 1h30s
  const hm = /^(\d+)h(\d{1,2})$/.exec(s)
  if (hm) return Number(hm[1]) * 3600 + Number(hm[2]) * 60
  const m = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s?)?$/.exec(s)
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

// "10", "10%", "12.5 %" → 10, 12.5. Only 0–100.
export function parsePercent(raw: string): number | null {
  const s = raw.trim().replace(/\s*%$/, "")
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return n <= 100 ? n : null
}

// filename-safe and colon-free: 3690 → "1h01m30s", 90 → "1m30s", 3600 → "1h"
export function compactTime(seconds: number): string {
  const t = Math.round(seconds)
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const sec = t % 60
  if (!h && !m) return `${sec}s`
  const pad = (n: number) => String(n).padStart(2, "0")
  let out = h ? `${h}h` : ""
  if (m || sec) out += h ? `${pad(m)}m` : `${m}m`
  if (sec) out += `${pad(sec)}s`
  return out
}

const clock = (seconds: number) => (seconds > 0 ? formatDuration(seconds) : "0:00")

export function rangeLabel(range: SectionRange): string {
  return `${clock(range.start)}–${range.end === null ? "end" : clock(range.end)}`
}

export function resolveSection(input: SectionInput, duration?: number): SectionResult {
  const known = typeof duration === "number" && Number.isFinite(duration) && duration > 0
  let start: number
  let end: number | null

  if (input.unit === "percent") {
    if (!known) return { ok: false, error: "This video doesn’t say how long it is, so use times instead." }
    const from = input.from.trim() ? parsePercent(input.from) : 0
    const to = input.to.trim() ? parsePercent(input.to) : 100
    if (from === null || to === null) return { ok: false, error: "Use a percentage between 0 and 100." }
    start = (duration * from) / 100
    end = (duration * to) / 100
  } else {
    const from = input.from.trim() ? parseTime(input.from) : 0
    const to = input.to.trim() ? parseTime(input.to) : null
    if (from === null) return { ok: false, error: "Couldn’t read the start time. Try 1:30, 90 or 1h30m." }
    if (input.to.trim() && to === null) return { ok: false, error: "Couldn’t read the end time. Try 1:30, 90 or 1h30m." }
    start = from
    end = to
  }

  if (known && start >= duration) return { ok: false, error: `The video is only ${formatDuration(duration)} long.` }
  if (end !== null && known && end >= duration) end = null
  if (end !== null && end <= start) return { ok: false, error: "The end has to come after the start." }

  const range = { start: round(start), end: end === null ? null : round(end) }
  const length = range.end !== null ? range.end - range.start : known ? duration - range.start : null
  return { ok: true, range, whole: range.start === 0 && range.end === null, length, label: rangeLabel(range) }
}

// Extra yt-dlp args for a section. The title gets a "[clip …]" prefix so the
// file can't collide with (or be mistaken for) a full download of the same video;
// a prefix rather than a suffix because the output template cuts titles at 60 chars.
export function sectionArgs(range: SectionRange): string[] {
  const tag = `${compactTime(range.start)}-${range.end === null ? "end" : compactTime(range.end)}`
  return [
    "--download-sections",
    `*${range.start}-${range.end === null ? "inf" : range.end}`,
    // FROM:TO, where FROM is a template and TO a field. No colons in the tag, or it'd split there.
    "--parse-metadata",
    `[clip ${tag}] %(title)s:title`,
  ]
}
