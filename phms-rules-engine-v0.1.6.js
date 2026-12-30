// PHMS Phase 1B — core data-processing engine with a unified
// Data Validation Layer and a platform-independent standard data
// interface (phms-rules-v0.1.6). Phase 1A (the synthetic demo, locked
// at v0.1.3) gains no new health-analysis features; v0.1.6 fixes the
// P1 findings from GPT-Fox's sixth independent review of v0.1.5
// (107/107 reproduced; Phase 1B not yet closed): the standard
// interface accepted semantically invalid input — a one-hour
// aggregation period claimed as a full calendar day, a nonexistent
// IANA time zone, and a wrong unit (HRV in seconds read as ms) all
// entered analysis. Every metric now carries an explicit semantic
// specification (legal unit, aggregation-period category and
// Asia/Taipei calendar attribution) enforced at every entry point,
// and an iPhone Shortcuts synthetic on-device test plan (fixed
// synthetic data, preview, cancel-without-transfer, manual share,
// in-page import) is prepared alongside. Muse is NOT connected
// to Apple Health and no real health data is obtained.
//
// Everything in this file is deterministic and runs in the Space frontend
// (the browser / in-app WebView on the device that opened the page). The
// synthetic series is generated in code from a fixed seed, is never written
// to the artifact database, never sent to a server, and never mixed into
// the user's real weight/walk records. No generative AI is called anywhere
// here: classification is plain statistics + explicit rules, versioned
// below. Apple Health is NOT connected; "real mode" below is only the
// validated import interface a future Phase 2 would have to use, tested
// here exclusively with synthetic fixtures.
//
// v0.1.6 semantic validation (systemic, not per-case patches): each
// DailyField declares its canonical unit (aliases of the same unit
// only — no silent conversion, so HRV "s", sleep "minutes" or energy
// "kJ" are rejected, never reinterpreted), its aggregation category
// (calendar-day total / sleep session / point summary / exercise
// session) and its calendar attribution. A calendar-day total that
// claims a complete day must aggregate exactly [date 00:00, next
// date 00:00) Asia/Taipei; a 00:00-01:00 subtotal can never pose as
// a full day. The declared timeZone must be a real IANA zone and
// must be Asia/Taipei, the dataset calendar zone — other zones are
// rejected explicitly instead of being silently reinterpreted into
// Taipei dates. The same checks run in validateStandardImport,
// validateSampleImport, validateShortcutPayload and on provenance
// carried into validateDailyImport, so forged provenance cannot
// bypass them; usableFieldValue/freshness re-check aggregate
// semantics before any statistic consumes a value.
// v0.1.5 systemic fixes (not per-case patches): (1) selection is now
// per field, not per whole record — usability/completeness are judged
// before source priority, so an invalid or unconfirmed copy can never
// replace a usable confirmed value from another copy/source;
// (2) every dedup/multi-source conflict is recorded as a structured
// ConflictRecord embedded in the standardized record, so the conflict,
// its candidates and the selection reason survive re-import exactly
// once (never lost, never double-counted, statistics unchanged);
// (3) panel, weekly report and trend windows consume ONE standardized
// dataset snapshot (same selection, source policy, rules version,
// assessedAt and 7-calendar-day coverage denominator 35), so they can
// no longer select different data. The standard interface separates
// individual samples, daily aggregates (aggregation period + timezone
// are not a measurement time) and manual entries (enteredAt is not a
// measurement time); a date-only aggregate may join confirmed-day
// trend statistics but never poses as a fresh today signal.
// v0.1.4 fixed the remaining P1 findings from GPT-Fox's fourth
// independent review of v0.1.3 (74/74 reproduced; v0.1.3 locked as the
// synthetic demo baseline, Phase 1 not yet closed): invalid historical
// measurements still fed baselines, quality flags vanished on
// re-import, equivalent timestamps double-counted, and the real-mode
// entry trusted self-declared mode/source. The fix is systemic, not
// per-case: one per-field usability rule (value + timestamp) gates
// baselines, trends, today status and the weekly report alike; quality
// flags survive normalization/re-import; timestamps are canonicalized
// to UTC instants before deduplication; real mode requires a valid
// assessedAt, explicit mode/source, a trusted import path and an
// allowlisted source. v0.1.3 introduced the unified Data Validation
// Layer (validateDailyImport / validateSampleImport) that all analysis
// entry points pass through:
//   - No default measurement time or default value is ever substituted,
//     in either mode: a missing timestamp judges 未知
//     (missing-timestamp), a missing exerciseMinutes stays null.
//   - Future timestamps are never clamped to age 0: within the clock-skew
//     tolerance they judge 未知 (clock-skew, explicitly labelled), beyond
//     it 未知 (future); neither can trigger a load-increase suggestion.
//   - Timestamps and calendar dates are parsed strictly: nonexistent
//     dates (2026-02-30), hour 24, leap seconds, date-only strings and
//     offset-less datetimes are invalid, never normalized by Date.
//   - A day whose completeness is not explicitly confirmed
//     (dayComplete === true) never enters complete-day statistics,
//     baselines or trend windows.
//   - Daily records are deduplicated by (date, source); raw samples by
//     (source, sample id) or a composite key. Re-importing the same data
//     is idempotent: duplicates and input order never change the result.
//   - A single clearly adverse signal first prompts verifying the
//     measurement; no exercise minutes are prescribed from one reading.
//   - Synthetic and real modes are fully isolated: records carrying the
//     other mode (or the reserved synthetic source) are rejected, and
//     synthetic scenario overrides never apply in real mode.
// Thresholds are unchanged engineering assumptions, adjustable in the UI,
// and carry no clinical validation claim.
export const RULES_VERSION = "phms-rules-v0.1.6";
export const PREVIOUS_RULES_VERSION = "phms-rules-v0.1.5";
/** Platform-independent standard data interface version. */
export const STANDARD_INTERFACE_VERSION = "phms-standard-v0.1.6";
/** iPhone Shortcuts payload format version (synthetic validation first). */
export const SHORTCUT_PAYLOAD_VERSION = "0.1.6";
/** Fields the Shortcuts MVP may carry — nothing else. */
export const SHORTCUT_FIELDS = ["hrvMs", "restingHr", "sleepHours", "activeKcal"];
/** All calendar-day selection uses this zone, whatever the device zone is. */
export const PHMS_TIME_ZONE = "Asia/Taipei";
/**
 * Clock-skew allowance: a timestamp ahead of the assessment by at most
 * this many minutes is labelled clock-skew instead of future. Both judge
 * 未知 with ageHours null — the tolerance never makes data "fresh".
 */
export const FUTURE_TOLERANCE_MINUTES = 5;
/** Reserved source id of the synthetic generator; rejected in real mode. */
export const SYNTHETIC_SOURCE = "phms-synthetic";
/** Single-signal clearly-adverse (severe) engineering thresholds. */
export const SEVERE_SLEEP_HOURS = 4;
export const SEVERE_DEVIATION_MULTIPLIER = 2;
/** Fixed comparison precision: deviations/ratios rounded to 6 decimals. */
export const COMPARISON_DECIMALS = 6;
export const SYNTHETIC_SEED = 20261216;
/** Minimum valid baseline samples for any baseline-based classification. */
export const MIN_BASELINE_SAMPLES = 7;
export const SLEEP_HIGH_HOURS = 9.5;
export const LOAD_LOW_RATIO = 0.6;
export const DEFAULT_THRESHOLDS = {
    hrvDeviationPct: 15,
    rhrDeviationPct: 7,
    sleepLowHours: 6.5,
    staleHours: 12,
    loadHighRatio: 1.4,
};
export const DAILY_FIELDS = [
    "sleepHours",
    "sleepEfficiency",
    "hrvMs",
    "restingHr",
    "steps",
    "activeKcal",
    "exerciseMinutes",
    "exerciseAvgHr",
    "exercisePeakHr",
    "dietKcal",
    "weightKg",
];
// ---------- date helpers (Asia/Taipei calendar days, strict parsing) ----------
const pad2 = (n) => String(n).padStart(2, "0");
/** Strict YYYY-MM-DD with a real calendar date (2026-02-30 is invalid). */
export function isValidDateStr(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const [y = 0, m = 0, d = 0] = value.split("-").map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31)
        return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d);
}
const TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;
/**
 * Strict ISO 8601 timestamp parser. Unlike `new Date(raw)`, nonexistent
 * dates (2026-02-30), hour 24, minute/second 60 (leap seconds included),
 * date-only strings, space separators and offset-less datetimes are all
 * rejected instead of being silently normalized or interpreted in the
 * device timezone.
 */
export function parsePhmsTimestamp(raw) {
    if (typeof raw !== "string")
        return null;
    const match = TIMESTAMP_RE.exec(raw.trim());
    if (!match)
        return null;
    const [, yS, moS, dS, hS, miS, sS, fracS, offsetS] = match;
    const datePart = `${yS}-${moS}-${dS}`;
    if (!isValidDateStr(datePart))
        return null;
    const hour = Number(hS);
    const minute = Number(miS);
    const second = sS === undefined ? 0 : Number(sS);
    if (hour > 23 || minute > 59 || second > 59)
        return null;
    let offsetMinutes = 0;
    if (offsetS !== "Z") {
        const sign = offsetS?.startsWith("-") ? -1 : 1;
        const [oh = 0, om = 0] = (offsetS ?? "").slice(1).split(":").map(Number);
        if (oh > 14 || om > 59 || (oh === 14 && om !== 0))
            return null;
        offsetMinutes = sign * (oh * 60 + om);
    }
    const millis = fracS === undefined ? 0 : Number(fracS.padEnd(3, "0"));
    const utcMs = Date.UTC(Number(yS), Number(moS) - 1, Number(dS), hour, minute, second, millis) -
        offsetMinutes * 60_000;
    const parsed = new Date(utcMs);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
}
/** Calendar date of an instant in Asia/Taipei, regardless of device zone. */
export function taipeiDateStr(instant) {
    const shifted = new Date(instant.getTime() + 8 * 3_600_000);
    return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}
export function toDateStr(d) {
    return taipeiDateStr(d);
}
/** Pure calendar arithmetic on YYYY-MM-DD (no timezone drift). */
export function addDaysStr(value, days) {
    const d = new Date(`${value}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}
export function dayOfWeekStr(value) {
    return new Date(`${value}T00:00:00Z`).getUTCDay();
}
/** Instant of a Taipei wall-clock time on a calendar date. */
export function taipeiInstant(date, time) {
    return new Date(`${date}T${time}+08:00`);
}
export function localTimeZone() {
    return PHMS_TIME_ZONE;
}
/** Fixed-precision rounding for threshold comparisons (float boundary). */
export function roundForComparison(value) {
    const f = 10 ** COMPARISON_DECIMALS;
    return Math.round(value * f) / f;
}
// ---------- value validity ----------
/**
 * Generous plausibility ranges. A value outside its range, a non-number,
 * NaN or ±Infinity is invalid: it is excluded from every statistic and its
 * classification is 未知 — it can never fall through to 正常. Numeric
 * strings are not coerced; they are invalid.
 */
export const FIELD_RANGES = {
    sleepHours: { min: 0, max: 24, minExclusive: true },
    sleepEfficiency: { min: 0, max: 100 },
    hrvMs: { min: 0, max: 500, minExclusive: true },
    restingHr: { min: 20, max: 220 },
    steps: { min: 0, max: 200000 },
    activeKcal: { min: 0, max: 20000 },
    exerciseMinutes: { min: 0, max: 1440 },
    exerciseAvgHr: { min: 20, max: 250 },
    exercisePeakHr: { min: 20, max: 250 },
    dietKcal: { min: 0, max: 20000 },
    weightKg: { min: 0, max: 500, minExclusive: true },
};
export function isValidValue(field, value) {
    if (typeof value !== "number" || !Number.isFinite(value))
        return false;
    const range = FIELD_RANGES[field];
    if (range.minExclusive ? value <= range.min : value < range.min)
        return false;
    return value <= range.max;
}
/** Valid number or null; invalid and missing both become null for statistics. */
export function validOrNull(field, value) {
    return isValidValue(field, value) ? value : null;
}
export const FIELD_SEMANTICS = {
    sleepHours: {
        unit: "hours",
        unitAliases: ["hour", "h", "小時"],
        aggregate: "sleep-session",
        periodRule: "睡眠時段彙總：期間為入睡至醒來，結束的台北日必須等於歸屬日（醒來日），開始日在歸屬日或前一日，期間長度不得短於睡眠時數、不得超過 24 小時",
    },
    sleepEfficiency: {
        unit: "percent",
        unitAliases: ["%", "百分比"],
        aggregate: "sleep-session",
        periodRule: "睡眠時段彙總：期間為在床時段，結束的台北日必須等於歸屬日（醒來日），期間不得超過 24 小時；效率以百分比（0–100）表示，小數比例（fraction）不接受",
    },
    hrvMs: {
        unit: "ms",
        unitAliases: ["millisecond", "milliseconds", "毫秒"],
        aggregate: "point-summary",
        periodRule: "休息／睡眠量測窗格彙總：期間須落在歸屬日前一日 00:00 至歸屬日次日 00:00（台北）內且不超過 24 小時；秒（s）等其他單位不接受、不換算",
    },
    restingHr: {
        unit: "bpm",
        unitAliases: ["beats/min", "次/分"],
        aggregate: "point-summary",
        periodRule: "休息／睡眠量測窗格彙總：期間須落在歸屬日前一日 00:00 至歸屬日次日 00:00（台北）內且不超過 24 小時",
    },
    steps: {
        unit: "steps",
        unitAliases: ["step", "count", "步"],
        aggregate: "calendar-day-total",
        periodRule: "日曆日總量：期間必須自歸屬日台北 00:00 起算；宣稱完整日必須恰為 [歸屬日 00:00, 次日 00:00)，部分日只能是自 00:00 起的未完結窗格",
    },
    activeKcal: {
        unit: "kcal",
        unitAliases: ["大卡"],
        aggregate: "calendar-day-total",
        periodRule: "日曆日總量：期間必須自歸屬日台北 00:00 起算；宣稱完整日必須恰為 [歸屬日 00:00, 次日 00:00)，00:00–01:00 之類子時段小計不得冒充全日總量",
    },
    exerciseMinutes: {
        unit: "minutes",
        unitAliases: ["minute", "min", "分鐘"],
        aggregate: "calendar-day-total",
        periodRule: "日曆日總量：期間必須自歸屬日台北 00:00 起算；宣稱完整日必須恰為 [歸屬日 00:00, 次日 00:00)",
    },
    exerciseAvgHr: {
        unit: "bpm",
        unitAliases: ["beats/min", "次/分"],
        aggregate: "exercise-session",
        periodRule: "運動時段彙總：期間必須完整落在歸屬日台北日曆日內且不超過 24 小時",
    },
    exercisePeakHr: {
        unit: "bpm",
        unitAliases: ["beats/min", "次/分"],
        aggregate: "exercise-session",
        periodRule: "運動時段彙總：期間必須完整落在歸屬日台北日曆日內且不超過 24 小時",
    },
    dietKcal: {
        unit: "kcal",
        unitAliases: ["大卡"],
        aggregate: "calendar-day-total",
        periodRule: "日曆日總量：期間必須自歸屬日台北 00:00 起算；宣稱完整日必須恰為 [歸屬日 00:00, 次日 00:00)",
    },
    weightKg: {
        unit: "kg",
        unitAliases: ["kilogram", "kilograms", "公斤"],
        aggregate: "point-summary",
        periodRule: "量測窗格彙總：期間須落在歸屬日前一日 00:00 至歸屬日次日 00:00（台北）內且不超過 24 小時；磅（lb）不接受、不換算",
    },
};
/**
 * Canonical unit for a declared unit string, or null when the unit is
 * missing or not a legal unit for the field. Only the canonical unit
 * and its same-unit aliases pass; there is no unit conversion.
 */
export function canonicalUnit(field, unit) {
    if (typeof unit !== "string")
        return null;
    const declared = unit.trim();
    if (!declared)
        return null;
    const spec = FIELD_SEMANTICS[field];
    if (declared === spec.unit || spec.unitAliases.includes(declared))
        return spec.unit;
    // ASCII unit names are case-insensitive ("MS", "Kcal"); symbols and
    // CJK names above already matched exactly.
    const lower = declared.toLowerCase();
    if (lower === spec.unit.toLowerCase())
        return spec.unit;
    if (spec.unitAliases.some((a) => a.toLowerCase() === lower))
        return spec.unit;
    return null;
}
const IANA_TIME_ZONE_RE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/;
/**
 * Canonical IANA time-zone name, or null. "Not/AZone", offset strings
 * ("+08:00"), abbreviations ("CST") and empty values are not IANA
 * zone names and are rejected; a real zone canonicalizes through
 * Intl ("asia/taipei" -> "Asia/Taipei", "UTC" stays "UTC").
 */
export function canonicalIanaTimeZone(timeZone) {
    if (typeof timeZone !== "string")
        return null;
    const declared = timeZone.trim();
    if (declared !== "UTC" && !IANA_TIME_ZONE_RE.test(declared))
        return null;
    try {
        return new Intl.DateTimeFormat("en-US", { timeZone: declared }).resolvedOptions()
            .timeZone;
    }
    catch {
        return null;
    }
}
/**
 * Semantic check for one daily-aggregate field: declared time zone,
 * aggregation period and calendar attribution must agree with the
 * field's specification. Returns the issue, or null when the
 * aggregate means what it claims. `completeClaim` is the record's
 * dayComplete/aggregateComplete claim; `value` is checked against
 * the period where the field requires it (sleep duration).
 *
 * Time-zone rule: the dataset calendar is Asia/Taipei, so an
 * aggregate's declared zone must be a real IANA zone AND Asia/Taipei.
 * Another real zone (e.g. America/New_York) is rejected explicitly
 * (unsupported-timezone) rather than silently reinterpreted into
 * Taipei dates; senders convert calendar attribution before import.
 * Period instants themselves may be written with any offset — what
 * matters is where the interval falls in Taipei time.
 */
export function aggregateSemanticIssue(args) {
    const { field, date, completeClaim, assessedAt } = args;
    const label = fieldLabel(field);
    const zone = canonicalIanaTimeZone(args.timeZone);
    if (!zone) {
        return {
            code: "invalid-timezone",
            message: `${date} ${label}彙總時區「${String(args.timeZone)}」不是合法 IANA 時區名稱，已拒絕該欄位；不以裝置時區或偏移字串猜測。`,
        };
    }
    if (zone !== PHMS_TIME_ZONE) {
        return {
            code: "unsupported-timezone",
            message: `${date} ${label}彙總時區 ${zone} 不是資料集日曆時區 ${PHMS_TIME_ZONE}，已拒絕該欄位；不把其他時區的日曆歸屬默默改寫成台北日期，送出端須先換算歸屬。`,
        };
    }
    const start = parsePhmsTimestamp(args.periodStart);
    const end = parsePhmsTimestamp(args.periodEnd);
    if (!start || !end || !isValidDateStr(date)) {
        return {
            code: "invalid-aggregate-period",
            message: `${date} ${label}彙總期間不合法（periodStart／periodEnd 須為嚴格 ISO 時間戳、date 須為合法日曆日），已拒絕該欄位。`,
        };
    }
    const spec = FIELD_SEMANTICS[field];
    const dayStart = taipeiInstant(date, "00:00:00").getTime();
    const dayEnd = taipeiInstant(addDaysStr(date, 1), "00:00:00").getTime();
    const startMs = start.getTime();
    const endMs = end.getTime();
    const invalid = (why) => ({
        code: "invalid-aggregate-period",
        message: `${date} ${label}彙總期間語意不成立（${why}；${spec.periodRule}），已拒絕該欄位，不計入任何統計。`,
    });
    if (endMs <= startMs)
        return invalid("periodEnd 不晚於 periodStart");
    if (endMs - startMs > 24 * 3_600_000)
        return invalid("每日彙總期間超過 24 小時");
    if (isValidInstant(assessedAt) && startMs > assessedAt.getTime()) {
        return invalid("彙總期間尚未開始（periodStart 在評估時間之後）");
    }
    const endInFuture = isValidInstant(assessedAt) && endMs > assessedAt.getTime();
    switch (spec.aggregate) {
        case "calendar-day-total": {
            if (startMs !== dayStart) {
                return invalid("日曆日總量期間未自歸屬日台北 00:00 起算");
            }
            if (endMs > dayEnd)
                return invalid("日曆日總量期間超出歸屬日");
            if (completeClaim && endMs !== dayEnd) {
                return invalid("宣稱完整日但期間不是完整日曆日，子時段小計不得冒充全日總量");
            }
            if (completeClaim && endInFuture) {
                return invalid("宣稱完整日但彙總期間尚未結束");
            }
            // A partial (not complete-claimed) current-day window may extend
            // to the coming midnight: it is the day window so far, never a
            // complete-day total, and stays unusable as one.
            return null;
        }
        case "sleep-session": {
            if (completeClaim && endInFuture)
                return invalid("宣稱完整但睡眠時段尚未結束");
            if (taipeiDateStr(end) !== date) {
                return invalid("睡眠時段結束的台北日不等於歸屬日（醒來日）");
            }
            const startDate = taipeiDateStr(start);
            if (startDate !== date && startDate !== addDaysStr(date, -1)) {
                return invalid("睡眠時段開始日不在歸屬日或前一日");
            }
            if (field === "sleepHours" &&
                typeof args.value === "number" &&
                Number.isFinite(args.value) &&
                args.value > (endMs - startMs) / 3_600_000 + 1 / 60) {
                return invalid("睡眠時數超過彙總期間長度");
            }
            return null;
        }
        case "point-summary": {
            if (completeClaim && endInFuture)
                return invalid("宣稱完整但量測窗格尚未結束");
            if (startMs < dayStart - 24 * 3_600_000 || endMs > dayEnd) {
                return invalid("量測窗格落在歸屬日曆歸屬範圍之外");
            }
            return null;
        }
        case "exercise-session": {
            if (completeClaim && endInFuture)
                return invalid("宣稱完整但運動時段尚未結束");
            if (startMs < dayStart || endMs > dayEnd) {
                return invalid("運動時段未完整落在歸屬日台北日曆日內");
            }
            return null;
        }
    }
}
/**
 * Whether provenance actually claims an aggregation period. Merged
 * selection provenance for plain daily records carries no period;
 * there is no aggregate claim to validate until period/time-zone/
 * completeness fields are present.
 */
function hasAggregateClaim(prov) {
    return (prov?.kind === "daily-aggregate" &&
        (prov.periodStart !== undefined ||
            prov.periodEnd !== undefined ||
            prov.timeZone !== undefined ||
            prov.aggregateComplete !== undefined));
}
/**
 * The single per-field usability rule every statistic obeys (baselines,
 * trends, today status, weekly report, coverage): a field value is
 * usable only when the value itself is valid AND its measurement
 * timestamp is present, strictly parsable, not ahead of the assessment
 * (future/clock-skew excluded), consistent with its sync timestamp,
 * and belongs to the record's calendar day (±1 day for sleep/session
 * attribution). Invalid data therefore cannot influence any statistic,
 * however it was imported. Returns the value or null.
 */
export function usableFieldValue(day, field, assessedAt) {
    if (!isValidInstant(assessedAt))
        return null; // no default evaluation time
    if (day.invalidFields?.includes(field))
        return null;
    const value = day[field];
    if (!isValidValue(field, value))
        return null;
    // A declared unit that is not legal for the field makes the value
    // meaningless (e.g. HRV seconds stored as ms): never usable,
    // however it was imported. Internal daily records encode the unit
    // in the field name; provenance carries it when an external entry
    // declared one.
    const declaredUnit = day.fieldProvenance?.[field]?.unit;
    if (declaredUnit !== undefined && canonicalUnit(field, declaredUnit) === null) {
        return null;
    }
    const measuredRaw = day.measuredAt?.[field];
    if (measuredRaw === undefined) {
        // Daily-aggregate exception (standard interface): a confirmed-
        // complete day's aggregate whose aggregation period has ended is
        // usable for confirmed-day statistics (baseline/trend/load/
        // coverage) — only when the period/time-zone/attribution
        // semantics actually hold for this field (v0.1.6: a one-hour
        // period, a nonexistent zone or a wrong unit never qualifies).
        // The period end is an aggregation boundary, NOT a measurement
        // time: freshnessFor still judges such a field
        // missing-timestamp, so a date-only aggregate never poses as a
        // fresh today signal. Manual entries get no such allowance —
        // enteredAt is not a measurement time.
        const prov = day.fieldProvenance?.[field];
        if (prov?.kind === "daily-aggregate" &&
            prov.aggregateComplete === true &&
            day.dayComplete === true &&
            prov.periodEnd !== undefined &&
            prov.periodStart !== undefined &&
            aggregateSemanticIssue({
                field,
                date: day.date,
                periodStart: prov.periodStart,
                periodEnd: prov.periodEnd,
                timeZone: prov.timeZone,
                completeClaim: true,
                value,
                assessedAt,
            }) === null) {
            return value;
        }
        return null; // missing timestamp: unusable
    }
    // With a measurement timestamp, an aggregate provenance must still
    // be semantically valid: a false period/zone claim invalidates the
    // field instead of being ignored in favour of the timestamp.
    const provWithStamp = day.fieldProvenance?.[field];
    if (provWithStamp !== undefined &&
        hasAggregateClaim(provWithStamp) &&
        aggregateSemanticIssue({
            field,
            date: day.date,
            periodStart: provWithStamp.periodStart,
            periodEnd: provWithStamp.periodEnd,
            timeZone: provWithStamp.timeZone,
            completeClaim: provWithStamp.aggregateComplete === true || day.dayComplete === true,
            value,
            assessedAt,
        }) !== null) {
        return null;
    }
    const measured = parsePhmsTimestamp(measuredRaw);
    if (!measured)
        return null;
    if (measured.getTime() > assessedAt.getTime())
        return null; // future / skew
    const measuredDate = taipeiDateStr(measured);
    if (isValidDateStr(day.date) &&
        (measuredDate < addDaysStr(day.date, -1) || measuredDate > addDaysStr(day.date, 1))) {
        return null; // timestamp does not belong to this calendar day
    }
    const syncedRaw = day.syncedAt?.[field];
    if (syncedRaw !== undefined) {
        const synced = parsePhmsTimestamp(syncedRaw);
        if (!synced || synced.getTime() < measured.getTime() || synced.getTime() > assessedAt.getTime()) {
            return null;
        }
    }
    return value;
}
function validThreshold(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
}
const FIELD_LABELS = {
    sleepHours: "睡眠",
    sleepEfficiency: "睡眠效率",
    hrvMs: "HRV",
    restingHr: "靜息心率",
    steps: "步數",
    activeKcal: "活動熱量",
    exerciseMinutes: "運動分鐘",
    exerciseAvgHr: "運動平均心率",
    exercisePeakHr: "運動最高心率",
    dietKcal: "飲食估算",
    weightKg: "體重",
};
export function fieldLabel(field) {
    return FIELD_LABELS[field] ?? field;
}
// ---------- Data Validation Layer ----------
//
// Every analysis entry point (assessToday, summarizeWindow,
// summarizeCompleteDays, phmWeeklyMarkdown) runs its input through this
// layer first, so invalid-data handling exists in exactly one place.
// Guarantees:
//   - Mode isolation: a record tagged with the other mode, or carrying
//     the reserved synthetic source in real mode (or a non-synthetic
//     source in synthetic mode), is rejected — never silently merged.
//   - No defaults: missing timestamps/values stay missing and judge
//     未知 downstream; nothing is filled with synthetic 07:12 or 0.
//   - Strict dates/timestamps (see parsePhmsTimestamp); future-dated
//     daily records are rejected; a day claiming completeness before it
//     has ended is downgraded to unconfirmed.
//   - Completeness is opt-in: only dayComplete === true counts.
//   - Deduplication by (date, source) for daily records and by
//     (source, id) / composite key for samples, with deterministic,
//     input-order-independent conflict resolution — re-importing the
//     same data (idempotency) never changes the analysis result.
//   - Unknown extra fields are dropped, not carried through.
const ALLOWED_DAY_KEYS = new Set([
    "date",
    "source",
    "sources",
    "mode",
    "kind",
    "channel",
    "measuredAt",
    "syncedAt",
    "dayComplete",
    "invalidFields",
    "unconfirmedComplete",
    "qualityFlags",
    "fieldProvenance",
    "conflicts",
    ...DAILY_FIELDS,
]);
/** Fields whose freshness drives classification; timestamps are required. */
function isPlainObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isValidInstant(value) {
    return value instanceof Date && Number.isFinite(value.getTime());
}
/**
 * Batch-level admission gate, checked before any record is read:
 * explicit valid mode, explicit valid assessedAt (no default
 * evaluation time in either mode), and a trusted import path matching
 * the mode (real mode additionally requires a non-empty source
 * allowlist). Returns the rejection issue, or null when admitted.
 */
function importGateIssue(options) {
    if (options.mode !== "synthetic" && options.mode !== "real") {
        return {
            code: "invalid-mode-option",
            severity: "error",
            message: "匯入未明確指定有效模式（synthetic／real），整批拒絕，不以預設模式代替。",
        };
    }
    if (!isValidInstant(options.assessedAt)) {
        return {
            code: "missing-assessed-at",
            severity: "error",
            message: "匯入未提供有效評估時間 assessedAt，整批拒絕；真實與合成模式皆不以預設評估時間代替。",
        };
    }
    if (options.mode === "synthetic" && options.importPath !== "synthetic-generator") {
        return {
            code: "untrusted-import-path",
            severity: "error",
            message: "合成資料只能經 synthetic-generator 可信路徑匯入，整批拒絕；資料自我聲明的模式／來源不足以放行。",
        };
    }
    if (options.mode === "real") {
        const trusted = (options.trustedSources ?? []).filter((t) => typeof t === "string" && t.trim());
        if (options.importPath !== "trusted-real-import" || trusted.length === 0) {
            return {
                code: "untrusted-import-path",
                severity: "error",
                message: "真實資料只能經 trusted-real-import 可信路徑且附來源白名單匯入，整批拒絕；資料自我聲明的模式／來源不足以放行。",
            };
        }
    }
    return null;
}
/** Deterministic canonical form for dedup/conflict resolution. */
function canonical(value) {
    if (value === null || typeof value !== "object")
        return JSON.stringify(value) ?? "null";
    if (Array.isArray(value))
        return `[${value.map(canonical).join(",")}]`;
    const entries = Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}
function issueCounts(issues) {
    const counts = {};
    for (const issue of issues)
        counts[issue.code] = (counts[issue.code] ?? 0) + 1;
    return counts;
}
function validFieldCount(day, assessedAt) {
    return DAILY_FIELDS.filter((f) => usableFieldValue(day, f, assessedAt) != null).length;
}
/**
 * Deterministic winner among conflicting records for the same key:
 * more valid fields, then later sync/measurement, then canonical form.
 * Independent of input order, so re-imports are idempotent.
 */
function pickWinner(candidates, score) {
    const sorted = [...candidates].sort((a, b) => {
        const [av, at, ac] = score(a);
        const [bv, bt, bc] = score(b);
        if (av !== bv)
            return bv - av;
        if (at !== bt)
            return bt - at;
        return ac < bc ? -1 : ac > bc ? 1 : 0;
    });
    return sorted[0];
}
// ---------- per-field selection + conflict traceability (v0.1.5) ----------
/** Deterministic short id for a conflict (FNV-1a over canonical form). */
function conflictId(parts) {
    const text = canonical(parts);
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return `cf-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
const RECORD_KINDS = ["sample", "daily-aggregate", "manual-entry"];
/** Keep only well-formed provenance entries; drop anything else. */
function sanitizeProvenance(raw) {
    if (!isPlainObject(raw))
        return undefined;
    const out = {};
    for (const field of DAILY_FIELDS) {
        const entry = raw[field];
        if (!isPlainObject(entry))
            continue;
        if (typeof entry.source !== "string" || !entry.source.trim())
            continue;
        if (!RECORD_KINDS.includes(entry.kind))
            continue;
        const prov = {
            source: entry.source.trim(),
            kind: entry.kind,
            selectionReason: typeof entry.selectionReason === "string" && entry.selectionReason.trim()
                ? entry.selectionReason.trim().slice(0, 300)
                : "標準化資料集選取",
        };
        if (entry.aggregateComplete === true)
            prov.aggregateComplete = true;
        if (typeof entry.unit === "string" && entry.unit.trim()) {
            // Canonicalize same-unit aliases; keep an illegal unit verbatim
            // so validation can flag it instead of silently dropping it.
            prov.unit = canonicalUnit(field, entry.unit) ?? entry.unit.trim().slice(0, 40);
        }
        for (const key of ["channel", "measuredAt", "syncedAt", "periodStart", "periodEnd", "timeZone", "enteredAt"]) {
            const v = entry[key];
            if (typeof v === "string" && v.trim())
                prov[key] = v.trim().slice(0, 120);
        }
        if (prov.timeZone !== undefined) {
            const zone = canonicalIanaTimeZone(prov.timeZone);
            if (zone)
                prov.timeZone = zone;
        }
        // Canonicalize parseable instants so equivalent offsets stay identical.
        for (const key of ["measuredAt", "syncedAt", "periodStart", "periodEnd", "enteredAt"]) {
            const v = prov[key];
            if (v !== undefined) {
                const parsed = parsePhmsTimestamp(v);
                if (parsed)
                    prov[key] = parsed.toISOString();
            }
        }
        out[field] = orderProvenance(prov);
    }
    return Object.keys(out).length ? out : undefined;
}
/** Keep only well-formed conflict records; ids are recomputed canonically. */
function sanitizeConflicts(raw, date) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const item of raw) {
        if (!isPlainObject(item))
            continue;
        if (item.date !== date)
            continue;
        const field = item.field;
        if (field !== "dayComplete" && !DAILY_FIELDS.includes(field))
            continue;
        if (item.scope !== "duplicate" && item.scope !== "multi-source")
            continue;
        if (!Array.isArray(item.candidates) || item.candidates.length < 2)
            continue;
        const candidates = [];
        let ok = true;
        for (const c of item.candidates) {
            if (!isPlainObject(c) || typeof c.source !== "string" || !c.source.trim()) {
                ok = false;
                break;
            }
            candidates.push({
                source: c.source.trim(),
                ...(RECORD_KINDS.includes(c.kind) ? { kind: c.kind } : {}),
                value: typeof c.value === "number" && Number.isFinite(c.value) ? c.value : null,
                usable: c.usable === true,
                dayComplete: c.dayComplete === true,
                unconfirmedComplete: c.unconfirmedComplete === true,
                measuredAt: typeof c.measuredAt === "string" ? c.measuredAt : null,
                syncedAt: typeof c.syncedAt === "string" ? c.syncedAt : null,
                outcome: typeof c.outcome === "string" ? c.outcome.slice(0, 200) : "",
            });
        }
        if (!ok)
            continue;
        if (typeof item.selectedSource !== "string" || !item.selectedSource.trim())
            continue;
        const record = {
            id: "",
            date,
            field: field,
            scope: item.scope,
            candidates,
            selectedSource: item.selectedSource.trim(),
            selectedValue: typeof item.selectedValue === "number" && Number.isFinite(item.selectedValue)
                ? item.selectedValue
                : null,
            reason: typeof item.reason === "string" ? item.reason.slice(0, 400) : "",
        };
        record.id = conflictId([record.date, record.field, record.scope, record.candidates, record.selectedSource, record.selectedValue]);
        out.push(record);
    }
    return out;
}
function mergeConflicts(...lists) {
    const byId = new Map();
    for (const list of lists)
        for (const c of list)
            if (!byId.has(c.id))
                byId.set(c.id, c);
    return [...byId.values()].sort((a, b) => a.date === b.date
        ? a.field === b.field
            ? a.id < b.id ? -1 : 1
            : a.field < b.field ? -1 : 1
        : a.date < b.date ? -1 : 1);
}
/**
 * Rank one field candidate. Usability and completeness are judged
 * BEFORE source priority (Phase 2A standard 2): an invalid or
 * unconfirmed copy can never replace a usable confirmed value, even
 * from a higher-priority source. Source priority only breaks ties
 * among equally usable candidates.
 */
function rankFieldCandidate(day, field, assessedAt, priority) {
    const value = day[field];
    const usable = usableFieldValue(day, field, assessedAt) != null;
    const valid = isValidValue(field, value);
    const invalid = day.invalidFields?.includes(field) === true || (value != null && !valid);
    const sourceRank = priority.indexOf(day.source ?? "");
    const synced = parsePhmsTimestamp(day.syncedAt?.[field] ?? day.measuredAt?.[field]);
    return {
        day,
        field,
        value: valid ? value : null,
        usable,
        valid,
        invalid,
        rank: [
            usable ? 1 : 0,
            day.dayComplete === true ? 1 : 0,
            valid ? 1 : 0,
            sourceRank === -1 ? -priority.length - 1 : -sourceRank,
            synced ? synced.getTime() : Number.NEGATIVE_INFINITY,
            canonical({
                source: day.source ?? "",
                value: day[field],
                measuredAt: day.measuredAt?.[field] ?? null,
                syncedAt: day.syncedAt?.[field] ?? null,
                dayComplete: day.dayComplete === true,
                invalid,
            }),
        ],
        outcome: "",
    };
}
function compareRank(a, b) {
    for (let i = 0; i < 5; i++) {
        const av = a.rank[i];
        const bv = b.rank[i];
        if (av !== bv)
            return bv - av;
    }
    const ac = a.rank[5];
    const bc = b.rank[5];
    return ac < bc ? -1 : ac > bc ? 1 : 0;
}
function candidateOutcome(c, winner) {
    if (c === winner)
        return "selected";
    if (winner.usable && !c.usable)
        return c.invalid ? "invalid value cannot replace a usable value" : "unusable (missing/invalid/future timestamp or unconfirmed aggregate) cannot replace a usable value";
    if (winner.day.dayComplete === true && c.day.dayComplete !== true)
        return "unconfirmed/partial copy cannot replace a confirmed-complete value";
    if (winner.valid && !c.valid)
        return "invalid/missing cannot replace a valid value";
    return "equally usable: source priority / later sync / deterministic order";
}
/** Fixed key order so re-imported standardized records are byte-identical. */
function orderProvenance(prov) {
    return {
        source: prov.source,
        kind: prov.kind,
        ...(prov.channel ? { channel: prov.channel } : {}),
        ...(prov.unit ? { unit: prov.unit } : {}),
        ...(prov.measuredAt ? { measuredAt: prov.measuredAt } : {}),
        ...(prov.syncedAt ? { syncedAt: prov.syncedAt } : {}),
        ...(prov.periodStart ? { periodStart: prov.periodStart } : {}),
        ...(prov.periodEnd ? { periodEnd: prov.periodEnd } : {}),
        ...(prov.timeZone ? { timeZone: prov.timeZone } : {}),
        ...(prov.enteredAt ? { enteredAt: prov.enteredAt } : {}),
        ...(prov.aggregateComplete ? { aggregateComplete: true } : {}),
        selectionReason: prov.selectionReason,
    };
}
function orderDay(day) {
    const provenance = day.fieldProvenance
        ? Object.fromEntries(DAILY_FIELDS.filter((f) => day.fieldProvenance?.[f]).map((f) => [
            f,
            orderProvenance(day.fieldProvenance?.[f]),
        ]))
        : undefined;
    return {
        date: day.date,
        source: day.source,
        mode: day.mode,
        sleepHours: day.sleepHours,
        sleepEfficiency: day.sleepEfficiency,
        hrvMs: day.hrvMs,
        restingHr: day.restingHr,
        steps: day.steps,
        activeKcal: day.activeKcal,
        exerciseMinutes: day.exerciseMinutes,
        exerciseAvgHr: day.exerciseAvgHr,
        exercisePeakHr: day.exercisePeakHr,
        dietKcal: day.dietKcal,
        weightKg: day.weightKg,
        ...(day.measuredAt ? { measuredAt: day.measuredAt } : {}),
        ...(day.syncedAt ? { syncedAt: day.syncedAt } : {}),
        dayComplete: day.dayComplete,
        ...(day.invalidFields?.length ? { invalidFields: day.invalidFields } : {}),
        ...(day.unconfirmedComplete ? { unconfirmedComplete: true } : {}),
        ...(day.qualityFlags?.length ? { qualityFlags: day.qualityFlags } : {}),
        ...(day.kind ? { kind: day.kind } : {}),
        ...(day.channel ? { channel: day.channel } : {}),
        ...(day.sources?.length ? { sources: day.sources } : {}),
        ...(provenance && Object.keys(provenance).length ? { fieldProvenance: provenance } : {}),
        ...(day.conflicts?.length ? { conflicts: day.conflicts } : {}),
    };
}
/**
 * Merge same-date records field by field into one standardized day.
 * Every field independently keeps its best candidate; differing
 * candidates produce a traceable ConflictRecord. Completeness of the
 * merged day is confirmed only when every selected usable field came
 * from a confirmed-complete record (conservative: mixing in an
 * unconfirmed field downgrades the day, never the reverse).
 */
function mergeDaysPerField(group, assessedAt, priority, scope) {
    const first = group[0];
    if (group.length === 1)
        return first;
    const merged = {
        date: first.date,
        source: first.source,
        mode: first.mode,
        sleepHours: null, sleepEfficiency: null, hrvMs: null, restingHr: null,
        steps: null, activeKcal: null, exerciseMinutes: null, exerciseAvgHr: null,
        exercisePeakHr: null, dietKcal: null, weightKg: null,
        dayComplete: false,
    };
    const measuredAt = {};
    const syncedAt = {};
    const provenance = {};
    const invalidFields = [];
    const conflicts = mergeConflicts(...group.map((d) => d.conflicts ?? []));
    const contributingSources = [];
    let allSelectedConfirmed = true;
    let anySelected = false;
    let anyUnconfirmed = group.some((d) => d.unconfirmedComplete === true);
    for (const field of DAILY_FIELDS) {
        const candidates = group
            .filter((d) => d[field] != null || d.invalidFields?.includes(field))
            .map((d) => rankFieldCandidate(d, field, assessedAt, priority))
            .sort(compareRank);
        const winner = candidates[0];
        if (!winner)
            continue;
        anySelected = true;
        merged[field] = winner.value;
        if (winner.invalid && !winner.valid)
            invalidFields.push(field);
        const wMeasured = winner.day.measuredAt?.[field];
        const wSynced = winner.day.syncedAt?.[field];
        if (wMeasured !== undefined && winner.value != null)
            measuredAt[field] = wMeasured;
        if (wSynced !== undefined && winner.value != null)
            syncedAt[field] = wSynced;
        if (winner.usable && winner.day.dayComplete !== true)
            allSelectedConfirmed = false;
        if (winner.day.unconfirmedComplete === true)
            anyUnconfirmed = true;
        const wSource = winner.day.source ?? "";
        if (wSource && !contributingSources.includes(wSource))
            contributingSources.push(wSource);
        const priorProv = winner.day.fieldProvenance?.[field];
        // A completeness-only disagreement is recorded once as the
        // dayComplete conflict below, not once per field.
        const differing = candidates.filter((c) => c !== winner && (c.value !== winner.value || c.usable !== winner.usable));
        const reason = differing.length
            ? `逐欄選取：先看可用性與完整度、再依來源優先序；採用「${wSource}」${winner.usable ? "可用" : "最佳可用"}值，未採用副本見 conflicts`
            : (priorProv?.selectionReason ?? "逐欄選取：唯一候選");
        const mergedProv = {
            ...(priorProv ?? {
                source: wSource,
                kind: winner.day.kind ?? (wMeasured !== undefined ? "sample" : "daily-aggregate"),
            }),
            source: priorProv?.source ?? wSource,
            ...(winner.day.channel && !priorProv?.channel ? { channel: winner.day.channel } : {}),
            ...(wMeasured !== undefined ? { measuredAt: wMeasured } : {}),
            ...(wSynced !== undefined ? { syncedAt: wSynced } : {}),
            selectionReason: reason,
        };
        // aggregateComplete is honoured only for a confirmed-complete
        // day whose aggregate semantics actually hold (v0.1.6); a stale
        // or forged flag from a copy never carries through a merge.
        if (winner.day.dayComplete === true &&
            mergedProv.kind === "daily-aggregate" &&
            aggregateSemanticIssue({
                field,
                date: first.date,
                periodStart: mergedProv.periodStart,
                periodEnd: mergedProv.periodEnd,
                timeZone: mergedProv.timeZone,
                completeClaim: true,
                value: winner.value,
                assessedAt,
            }) === null) {
            mergedProv.aggregateComplete = true;
        }
        else {
            delete mergedProv.aggregateComplete;
        }
        provenance[field] = orderProvenance(mergedProv);
        if (differing.length) {
            const record = {
                id: "",
                date: first.date,
                field,
                scope,
                candidates: candidates.map((c) => ({
                    source: c.day.source ?? "",
                    ...(c.day.kind ? { kind: c.day.kind } : {}),
                    value: c.value,
                    usable: c.usable,
                    dayComplete: c.day.dayComplete === true,
                    unconfirmedComplete: c.day.unconfirmedComplete === true,
                    measuredAt: c.day.measuredAt?.[field] ?? null,
                    syncedAt: c.day.syncedAt?.[field] ?? null,
                    outcome: candidateOutcome(c, winner),
                })),
                selectedSource: wSource,
                selectedValue: winner.value,
                reason,
            };
            record.id = conflictId([record.date, record.field, record.scope, record.candidates, record.selectedSource, record.selectedValue]);
            if (!conflicts.some((c) => c.id === record.id))
                conflicts.push(record);
        }
    }
    // Completeness conflict: copies disagree on confirmed completeness.
    const completeStates = new Set(group.map((d) => d.dayComplete === true));
    merged.dayComplete = anySelected && allSelectedConfirmed && group.some((d) => d.dayComplete === true);
    if (!merged.dayComplete && anyUnconfirmed)
        merged.unconfirmedComplete = true;
    if (completeStates.size > 1) {
        const record = {
            id: "",
            date: first.date,
            field: "dayComplete",
            scope,
            candidates: group.map((d) => ({
                source: d.source ?? "",
                ...(d.kind ? { kind: d.kind } : {}),
                value: null,
                usable: validFieldCount(d, assessedAt) > 0,
                dayComplete: d.dayComplete === true,
                unconfirmedComplete: d.unconfirmedComplete === true,
                measuredAt: null,
                syncedAt: null,
                outcome: d.dayComplete === true ? "confirmed-complete copy" : "unconfirmed/partial copy cannot downgrade confirmed fields",
            })),
            selectedSource: contributingSources[0] ?? first.source ?? "",
            selectedValue: null,
            reason: merged.dayComplete
                ? "逐欄選取保留已確認完整欄位；未確認副本不降級已確認資料，衝突留痕"
                : "選取欄位含未確認來源，合併日不宣稱完整；衝突留痕",
        };
        record.id = conflictId([record.date, record.field, record.scope, record.candidates, record.selectedSource, record.selectedValue]);
        if (!conflicts.some((c) => c.id === record.id))
            conflicts.push(record);
    }
    if (Object.keys(measuredAt).length)
        merged.measuredAt = measuredAt;
    if (Object.keys(syncedAt).length)
        merged.syncedAt = syncedAt;
    if (invalidFields.length)
        merged.invalidFields = invalidFields;
    if (Object.keys(provenance).length)
        merged.fieldProvenance = provenance;
    const sortedConflicts = mergeConflicts(conflicts);
    if (sortedConflicts.length)
        merged.conflicts = sortedConflicts;
    // Primary source: highest-priority contributing source (stable for
    // single-source and priority-wins cases); all contributors listed.
    const primary = [...contributingSources].sort((a, b) => {
        const ra = priority.indexOf(a);
        const rb = priority.indexOf(b);
        const ka = ra === -1 ? priority.length + 1 : ra;
        const kb = rb === -1 ? priority.length + 1 : rb;
        return ka === kb ? (a < b ? -1 : 1) : ka - kb;
    })[0];
    if (primary)
        merged.source = primary;
    const allSources = [...new Set(group.flatMap((d) => d.sources ?? (d.source ? [d.source] : [])))].sort();
    if (allSources.length > 1)
        merged.sources = allSources;
    const kinds = new Set(group.map((d) => d.kind).filter(Boolean));
    if (kinds.size === 1)
        merged.kind = [...kinds][0];
    const channels = new Set(group.map((d) => d.channel).filter(Boolean));
    if (channels.size === 1)
        merged.channel = [...channels][0];
    const flags = new Set(group.flatMap((d) => d.qualityFlags ?? []));
    if (merged.unconfirmedComplete)
        flags.add("unconfirmed-complete");
    else
        flags.delete("unconfirmed-complete");
    // A field rescued by per-field selection is no longer invalid in
    // the standardized record; the rejected copy stays in conflicts.
    for (const f of DAILY_FIELDS) {
        if (!invalidFields.includes(f)) {
            flags.delete(`invalid-value:${f}`);
            flags.delete(`invalid-unit:${f}`);
            flags.delete(`invalid-timezone:${f}`);
            flags.delete(`unsupported-timezone:${f}`);
            flags.delete(`invalid-aggregate-period:${f}`);
        }
    }
    for (const f of invalidFields)
        flags.add(`invalid-value:${f}`);
    if (sortedConflicts.length)
        flags.add("selection-conflict");
    if (flags.size)
        merged.qualityFlags = [...flags].sort();
    return orderDay(merged);
}
export function validateDailyImport(input, options) {
    const issues = [];
    const mode = options.mode;
    const stats = {
        inputRecords: 0,
        acceptedRecords: 0,
        rejectedRecords: 0,
        duplicatesRemoved: 0,
        conflicts: 0,
        multiSourceDates: 0,
        issueCounts: {},
    };
    const finish = (days, analysisDays) => {
        stats.issueCounts = issueCounts(issues);
        const conflicts = mergeConflicts(...analysisDays.map((d) => d.conflicts ?? []));
        stats.conflicts = conflicts.length;
        return { mode, days, analysisDays, issues, stats, conflicts };
    };
    // Admission gate first: explicit mode, valid assessedAt and a trusted
    // import path are required before any record is read (no defaults).
    const gate = importGateIssue(options);
    if (gate) {
        issues.push(gate);
        stats.inputRecords = Array.isArray(input) ? input.length : 0;
        stats.rejectedRecords = stats.inputRecords;
        return finish([], []);
    }
    const assessedAt = options.assessedAt;
    const assessedDate = taipeiDateStr(assessedAt);
    const trustedSources = new Set((options.trustedSources ?? []).map((t) => t.trim()));
    if (!Array.isArray(input)) {
        issues.push({
            code: "invalid-input",
            severity: "error",
            message: "匯入資料不是陣列，整批拒絕，不以空資料或預設值代替。",
        });
        return finish([], []);
    }
    stats.inputRecords = input.length;
    const normalized = [];
    for (const rawRecord of input) {
        const issueStart = issues.length;
        if (!isPlainObject(rawRecord)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-record",
                severity: "error",
                message: "每日紀錄不是物件，已拒絕該筆。",
            });
            continue;
        }
        const date = rawRecord.date;
        if (!isValidDateStr(date)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-date",
                severity: "error",
                message: `日期「${String(date)}」不是合法日曆日（如 2/30 不存在），已拒絕該筆，不做正規化。`,
            });
            continue;
        }
        if (assessedDate && date > assessedDate) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "future-date",
                severity: "error",
                date,
                message: `${date} 晚於評估日 ${assessedDate}（台北日曆日），未來日期紀錄已拒絕。`,
            });
            continue;
        }
        // --- mode isolation: explicit mode required, never defaulted ---
        const recordMode = rawRecord.mode;
        if (recordMode === undefined) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "missing-mode",
                severity: "error",
                date,
                message: `${date} 未明確標示 mode，已拒絕該筆；缺失模式不以匯入模式或預設值代替。`,
            });
            continue;
        }
        if (recordMode !== "synthetic" && recordMode !== "real") {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-mode",
                severity: "error",
                date,
                message: `${date} 的 mode「${String(recordMode)}」無效，已拒絕該筆。`,
            });
            continue;
        }
        if (recordMode !== mode) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "mode-mismatch",
                severity: "error",
                date,
                message: `${date} 為 ${String(recordMode)} 模式紀錄，不得混入 ${mode} 模式，已拒絕該筆。`,
            });
            continue;
        }
        const rawSource = rawRecord.source;
        if (rawSource === undefined || (typeof rawSource === "string" && !rawSource.trim())) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "missing-source",
                severity: "error",
                date,
                message: `${date} 未明確標示 source，已拒絕該筆；缺失來源不以預設來源代替。`,
            });
            continue;
        }
        if (typeof rawSource !== "string") {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-source",
                severity: "error",
                date,
                message: `${date} 的 source 無效，已拒絕該筆。`,
            });
            continue;
        }
        const source = rawSource.trim();
        if (mode === "real" && !trustedSources.has(source)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "untrusted-source",
                severity: "error",
                date,
                source,
                message: `${date} 來源「${source}」不在可信匯入白名單，已拒絕該筆；自我聲明來源不足以放行。`,
            });
            continue;
        }
        if (mode === "real" && source === SYNTHETIC_SOURCE) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "mode-mismatch",
                severity: "error",
                date,
                source,
                message: `${date} 來自合成來源 ${SYNTHETIC_SOURCE}，不得進入真實模式，已拒絕該筆。`,
            });
            continue;
        }
        if (mode === "synthetic" && source !== SYNTHETIC_SOURCE) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "mode-mismatch",
                severity: "error",
                date,
                source,
                message: `${date} 來自非合成來源「${source}」，不得混入合成模式，已拒絕該筆。`,
            });
            continue;
        }
        const unknownKeys = Object.keys(rawRecord).filter((k) => !ALLOWED_DAY_KEYS.has(k));
        if (unknownKeys.length) {
            issues.push({
                code: "unknown-fields-dropped",
                severity: "info",
                date,
                source,
                message: `${date} 含未知欄位 ${unknownKeys.join("、")}，已丟棄不帶入分析。`,
            });
        }
        // --- field values: invalid stays distinguishable from missing ---
        const priorInvalid = new Set(Array.isArray(rawRecord.invalidFields)
            ? rawRecord.invalidFields.filter((f) => DAILY_FIELDS.includes(f))
            : []);
        const day = {
            date,
            source,
            mode,
            sleepHours: null,
            sleepEfficiency: null,
            hrvMs: null,
            restingHr: null,
            steps: null,
            activeKcal: null,
            exerciseMinutes: null,
            exerciseAvgHr: null,
            exercisePeakHr: null,
            dietKcal: null,
            weightKg: null,
            dayComplete: false,
        };
        const invalidFields = [];
        for (const field of DAILY_FIELDS) {
            const value = rawRecord[field];
            if (value === undefined || value === null) {
                if (priorInvalid.has(field)) {
                    invalidFields.push(field);
                    issues.push({
                        code: "invalid-value",
                        severity: "warning",
                        date,
                        field,
                        source,
                        message: `${date} ${fieldLabel(field)}先前匯入已標記無效（invalidFields 隨重匯保留），不計入統計且不視為正常。`,
                    });
                }
                day[field] = null;
            }
            else if (isValidValue(field, value)) {
                day[field] = value;
            }
            else {
                day[field] = null;
                invalidFields.push(field);
                issues.push({
                    code: "invalid-value",
                    severity: "warning",
                    date,
                    field,
                    source,
                    message: `${date} ${fieldLabel(field)}數值無效（非數字、非有限值或超出合理範圍），不計入統計且不視為正常。`,
                });
            }
        }
        if (invalidFields.length)
            day.invalidFields = invalidFields;
        // --- timestamps: canonicalized to UTC instants so equivalent
        // representations (+08:00 vs Z) deduplicate as the same sample;
        // invalid strings are kept verbatim so they stay invalid on
        // re-import. Never defaulted. ---
        for (const kind of ["measuredAt", "syncedAt"]) {
            const stamps = rawRecord[kind];
            if (stamps === undefined)
                continue;
            if (!isPlainObject(stamps)) {
                issues.push({
                    code: "invalid-timestamp-container",
                    severity: "warning",
                    date,
                    source,
                    message: `${date} ${kind} 不是逐欄位物件，已忽略；相關指標判未知。`,
                });
                continue;
            }
            const kept = {};
            for (const [field, raw] of Object.entries(stamps)) {
                if (!DAILY_FIELDS.includes(field))
                    continue;
                const f = field;
                if (typeof raw !== "string" || !raw.trim()) {
                    issues.push({
                        code: "invalid-timestamp",
                        severity: "warning",
                        date,
                        field: f,
                        source,
                        message: `${date} ${fieldLabel(f)}${kind === "measuredAt" ? "量測" : "同步"}時間戳無效，不以預設時間代替。`,
                    });
                    kept[f] = String(raw);
                    continue;
                }
                if (day[f] == null && !invalidFields.includes(f)) {
                    issues.push({
                        code: "orphan-timestamp",
                        severity: "info",
                        date,
                        field: f,
                        source,
                        message: `${date} ${fieldLabel(f)}無數值但有時間戳，已丟棄該時間戳。`,
                    });
                    continue;
                }
                const parsed = parsePhmsTimestamp(raw);
                if (!parsed) {
                    kept[f] = raw.trim();
                    issues.push({
                        code: "invalid-timestamp",
                        severity: "warning",
                        date,
                        field: f,
                        source,
                        message: `${date} ${fieldLabel(f)}${kind === "measuredAt" ? "量測" : "同步"}時間戳「${raw}」不合法（不存在日期、無時區偏移或格式錯誤），不做正規化，該欄位不計入任何統計。`,
                    });
                }
                else {
                    kept[f] = parsed.toISOString(); // canonical UTC instant
                    if (parsed.getTime() > assessedAt.getTime()) {
                        const aheadMinutes = (parsed.getTime() - assessedAt.getTime()) / 60_000;
                        issues.push({
                            code: aheadMinutes <= FUTURE_TOLERANCE_MINUTES ? "clock-skew" : "future-timestamp",
                            severity: "warning",
                            date,
                            field: f,
                            source,
                            message: aheadMinutes <= FUTURE_TOLERANCE_MINUTES
                                ? `${date} ${fieldLabel(f)}時間戳領先評估時間 ${aheadMinutes.toFixed(1)} 分鐘（時鐘偏差容差內），標示 clock-skew 判未知、不夾為 0 小時、不計入基準線／趨勢／週報。`
                                : `${date} ${fieldLabel(f)}時間戳在評估時間之後，判未知（future），年齡不夾為 0，不計入基準線／趨勢／週報。`,
                        });
                    }
                    if (kind === "measuredAt") {
                        const measuredDate = taipeiDateStr(parsed);
                        if (measuredDate < addDaysStr(date, -1) || measuredDate > addDaysStr(date, 1)) {
                            issues.push({
                                code: "timestamp-date-mismatch",
                                severity: "warning",
                                date,
                                field: f,
                                source,
                                message: `${date} ${fieldLabel(f)}量測時間（台北日 ${measuredDate}）不屬於該日曆日（容許前後一日歸屬），該欄位不計入任何統計。`,
                            });
                        }
                    }
                }
            }
            if (Object.keys(kept).length)
                day[kind] = kept;
        }
        // Sync-before-measured inconsistency, per field.
        for (const field of DAILY_FIELDS) {
            const measured = parsePhmsTimestamp(day.measuredAt?.[field]);
            const synced = parsePhmsTimestamp(day.syncedAt?.[field]);
            if (measured && synced && synced.getTime() < measured.getTime()) {
                issues.push({
                    code: "sync-before-measured",
                    severity: "warning",
                    date,
                    field,
                    source,
                    message: `${date} ${fieldLabel(field)}同步時間早於量測時間，時間不一致，該欄位不計入任何統計。`,
                });
            }
        }
        // Every field value needs its own measurement timestamp to be usable
        // anywhere (baseline/trend/today/weekly/coverage alike).
        for (const field of DAILY_FIELDS) {
            const provRaw = isPlainObject(rawRecord.fieldProvenance) ? rawRecord.fieldProvenance[field] : undefined;
            const aggregatePeriod = isPlainObject(provRaw) && provRaw.kind === "daily-aggregate" &&
                typeof provRaw.periodStart === "string" && typeof provRaw.periodEnd === "string";
            if (day[field] != null && day.measuredAt?.[field] === undefined && !aggregatePeriod) {
                issues.push({
                    code: "missing-timestamp",
                    severity: "warning",
                    date,
                    field,
                    source,
                    message: `${date} ${fieldLabel(field)}有數值但缺量測時間戳；不使用預設時間，該欄位不計入任何統計。`,
                });
            }
        }
        // --- completeness: explicit confirmation only ---
        if (rawRecord.dayComplete === true) {
            if (assessedDate && date >= assessedDate) {
                day.dayComplete = false;
                day.unconfirmedComplete = true;
                issues.push({
                    code: "complete-claimed-before-day-end",
                    severity: "warning",
                    date,
                    source,
                    message: `${date} 尚未結束卻標示完整日，已降為未確認完整，不納入完整日統計。`,
                });
            }
            else {
                day.dayComplete = true;
            }
        }
        else if (rawRecord.dayComplete === false) {
            // Explicitly partial (e.g. today so far): excluded from complete-day
            // statistics, but distinct from unconfirmed completeness below.
            // A normalized record carrying unconfirmedComplete=true keeps that
            // quality flag on re-import — normalization must not erase the
            // distinction between "unconfirmed" and "explicitly partial".
            day.dayComplete = false;
            if (rawRecord.unconfirmedComplete === true) {
                day.unconfirmedComplete = true;
                issues.push({
                    code: "unconfirmed-complete",
                    severity: "warning",
                    date,
                    source,
                    message: `${date} 完整性未確認（unconfirmedComplete 隨重匯保留），不納入完整日統計、基準線與趨勢。`,
                });
            }
        }
        else {
            day.dayComplete = false;
            day.unconfirmedComplete = true;
            if (!assessedDate || date < assessedDate) {
                issues.push({
                    code: "unconfirmed-complete",
                    severity: "warning",
                    date,
                    source,
                    message: `${date} 未確認完整（dayComplete 缺失或非 true），不納入完整日統計、基準線與趨勢。`,
                });
            }
        }
        // Preserve original quality flags + this pass's judgement reasons so
        // re-importing the normalized record loses no quality information.
        const priorFlags = Array.isArray(rawRecord.qualityFlags)
            ? rawRecord.qualityFlags.filter((f) => typeof f === "string" && /^[a-zA-Z0-9:_-]+$/.test(f))
            : [];
        const flags = new Set(priorFlags);
        for (const issue of issues.slice(issueStart)) {
            if (issue.date === date && issue.source === source && issue.severity !== "info") {
                flags.add(issue.field ? `${issue.code}:${issue.field}` : issue.code);
            }
        }
        if (day.unconfirmedComplete)
            flags.add("unconfirmed-complete");
        for (const f of invalidFields)
            flags.add(`invalid-value:${f}`);
        // Standard-interface metadata survives normalization/re-import.
        if (RECORD_KINDS.includes(rawRecord.kind))
            day.kind = rawRecord.kind;
        if (typeof rawRecord.channel === "string" && rawRecord.channel.trim())
            day.channel = rawRecord.channel.trim().slice(0, 60);
        if (Array.isArray(rawRecord.sources)) {
            const sources = [...new Set(rawRecord.sources.filter((x) => typeof x === "string" && !!x.trim()).map((x) => x.trim()))].sort();
            if (sources.length > 1)
                day.sources = sources;
        }
        const provenance = sanitizeProvenance(rawRecord.fieldProvenance);
        if (provenance) {
            // Semantic validation (v0.1.6) on provenance carried into the
            // daily import: forged or stale provenance cannot bypass the
            // unit / period / IANA-time-zone rules the standard interface
            // enforces. A semantically invalid field is nulled and marked
            // invalid (quality flag retained across re-import); it never
            // enters baselines, trends, today status, weekly or coverage.
            for (const field of DAILY_FIELDS) {
                const prov = provenance[field];
                if (!prov)
                    continue;
                let semanticIssue = null;
                if (prov.unit !== undefined && canonicalUnit(field, prov.unit) === null) {
                    semanticIssue = {
                        code: "invalid-unit",
                        message: `${date} ${fieldLabel(field)}單位「${prov.unit}」不是合法單位（須為 ${FIELD_SEMANTICS[field].unit}），已拒絕該欄位；不換算、不以其他單位解讀。`,
                    };
                }
                else if (hasAggregateClaim(prov)) {
                    semanticIssue = aggregateSemanticIssue({
                        field,
                        date,
                        periodStart: prov.periodStart,
                        periodEnd: prov.periodEnd,
                        timeZone: prov.timeZone,
                        completeClaim: prov.aggregateComplete === true || day.dayComplete === true,
                        value: day[field],
                        assessedAt,
                    });
                }
                else if (prov.kind === "manual-entry" && prov.enteredAt !== undefined) {
                    const entered = parsePhmsTimestamp(prov.enteredAt);
                    if (!entered || entered.getTime() > assessedAt.getTime()) {
                        semanticIssue = {
                            code: "invalid-entered-at",
                            message: `${date} ${fieldLabel(field)}手動輸入 enteredAt 不合法或在未來，已拒絕該欄位；輸入時間不冒充量測時間。`,
                        };
                    }
                }
                if (semanticIssue) {
                    issues.push({
                        code: semanticIssue.code,
                        severity: "warning",
                        date,
                        field,
                        source,
                        message: semanticIssue.message,
                    });
                    flags.add(`${semanticIssue.code}:${field}`);
                    if (day[field] != null) {
                        day[field] = null;
                        if (day.measuredAt)
                            delete day.measuredAt[field];
                        if (day.syncedAt)
                            delete day.syncedAt[field];
                    }
                    if (!invalidFields.includes(field))
                        invalidFields.push(field);
                    delete prov.aggregateComplete;
                }
                else if (prov.kind === "daily-aggregate") {
                    // Aggregate completeness follows the record's confirmed
                    // state and only when a full period claim is present and
                    // its semantics hold (checked above).
                    if (day.dayComplete === true &&
                        prov.periodStart !== undefined &&
                        prov.periodEnd !== undefined &&
                        prov.timeZone !== undefined) {
                        prov.aggregateComplete = true;
                    }
                    else {
                        delete prov.aggregateComplete;
                    }
                }
                provenance[field] = orderProvenance(prov);
            }
            if (day.measuredAt && Object.keys(day.measuredAt).length === 0)
                delete day.measuredAt;
            if (day.syncedAt && Object.keys(day.syncedAt).length === 0)
                delete day.syncedAt;
            if (invalidFields.length) {
                day.invalidFields = DAILY_FIELDS.filter((f) => invalidFields.includes(f));
                for (const f of invalidFields)
                    flags.add(`invalid-value:${f}`);
            }
            day.fieldProvenance = provenance;
        }
        const priorConflicts = sanitizeConflicts(rawRecord.conflicts, date);
        if (priorConflicts.length) {
            day.conflicts = mergeConflicts(priorConflicts);
            flags.add("selection-conflict");
            for (const c of day.conflicts) {
                issues.push({
                    code: "selection-conflict",
                    severity: "warning",
                    date,
                    field: c.field === "dayComplete" ? undefined : c.field,
                    source,
                    message: `${date} ${c.field === "dayComplete" ? "完整性" : fieldLabel(c.field)}選取衝突（${c.id}，隨重匯保留）：${c.reason}`,
                });
            }
        }
        if (flags.size)
            day.qualityFlags = [...flags].sort();
        normalized.push(orderDay(day));
    }
    // --- deduplicate by (date, source), per field (v0.1.5) ---
    // Identical copies collapse; conflicting copies merge field by
    // field (usability/completeness before source priority), so an
    // invalid or unconfirmed copy can never replace a usable confirmed
    // value. Every differing field leaves a traceable ConflictRecord
    // embedded in the standardized record. Idempotent & order-free.
    const priority = options.sourcePriority ?? [];
    const byKey = new Map();
    for (const day of normalized) {
        const key = `${day.date}|${day.source ?? ""}`;
        const group = byKey.get(key);
        if (group)
            group.push(day);
        else
            byKey.set(key, [day]);
    }
    const days = [];
    for (const group of byKey.values()) {
        const unique = new Map();
        for (const day of group)
            unique.set(canonical(day), day);
        stats.duplicatesRemoved += group.length - unique.size;
        if (group.length > unique.size) {
            const first = group[0];
            issues.push({
                code: "duplicate-identical",
                severity: "info",
                date: first.date,
                source: first.source,
                message: `${first.date}（來源 ${first.source}）有 ${group.length - unique.size} 筆完全相同重複匯入，已去重，結果不變。`,
            });
        }
        const candidates = [...unique.values()];
        if (candidates.length > 1) {
            const merged = mergeDaysPerField(candidates, assessedAt, priority, "duplicate");
            const newConflicts = (merged.conflicts ?? []).filter((c) => !candidates.some((d) => (d.conflicts ?? []).some((x) => x.id === c.id)));
            for (const c of newConflicts) {
                issues.push({
                    code: "duplicate-conflict",
                    severity: "warning",
                    date: c.date,
                    field: c.field === "dayComplete" ? undefined : c.field,
                    source: c.selectedSource,
                    message: `${c.date}（來源 ${c.selectedSource}）${c.field === "dayComplete" ? "完整性" : fieldLabel(c.field)}有 ${c.candidates.length} 筆衝突副本，逐欄選取（先可用性／完整度、後來源優先序）：${c.reason}（衝突 ${c.id}，候選與理由隨標準化資料保留，重匯可追溯且不重複累加）。`,
                });
            }
            days.push(merged);
        }
        else if (candidates[0]) {
            days.push(candidates[0]);
        }
    }
    days.sort((a, b) => a.date === b.date
        ? (a.source ?? "") < (b.source ?? "")
            ? -1
            : 1
        : a.date < b.date
            ? -1
            : 1);
    stats.acceptedRecords = days.length;
    // --- one standardized record per date (per-field multi-source) ---
    const byDate = new Map();
    for (const day of days) {
        const group = byDate.get(day.date);
        if (group)
            group.push(day);
        else
            byDate.set(day.date, [day]);
    }
    const analysisDays = [];
    for (const [date, group] of byDate) {
        if (group.length === 1) {
            analysisDays.push(group[0]);
            continue;
        }
        stats.multiSourceDates += 1;
        const merged = mergeDaysPerField(group, assessedAt, priority, "multi-source");
        const newConflicts = (merged.conflicts ?? []).filter((c) => !group.some((d) => (d.conflicts ?? []).some((x) => x.id === c.id)));
        issues.push({
            code: "multi-source-date",
            severity: "info",
            date,
            source: merged.source,
            message: `${date} 有 ${group.length} 個來源（${group.map((d) => d.source).join("、")}），逐欄選取合併為一筆標準化紀錄（先看每欄可用性與完整度、再依來源優先序；無效／未確認副本不得蓋過有效值），各來源原紀錄保留於 days，選取理由見 fieldProvenance，衝突見 conflicts。`,
        });
        for (const c of newConflicts) {
            issues.push({
                code: "multi-source-conflict",
                severity: "warning",
                date: c.date,
                field: c.field === "dayComplete" ? undefined : c.field,
                source: c.selectedSource,
                message: `${c.date} ${c.field === "dayComplete" ? "完整性" : fieldLabel(c.field)}多來源衝突，採用「${c.selectedSource}」：${c.reason}（衝突 ${c.id}，隨重匯保留）。`,
            });
        }
        analysisDays.push(merged);
    }
    analysisDays.sort((a, b) => (a.date < b.date ? -1 : 1));
    return finish(days, analysisDays);
}
/**
 * Validate and deduplicate raw samples. Identity is (source, sample id)
 * when an id is supplied, otherwise the composite
 * (source, field, measuredAt, value, unit). Samples without a strict,
 * non-future measurement timestamp are rejected, never defaulted.
 */
export function validateSampleImport(input, options) {
    const issues = [];
    const mode = options.mode;
    const stats = {
        inputRecords: 0,
        acceptedRecords: 0,
        rejectedRecords: 0,
        duplicatesRemoved: 0,
        conflicts: 0,
        multiSourceDates: 0,
        issueCounts: {},
    };
    const finish = (samples) => {
        stats.issueCounts = issueCounts(issues);
        stats.acceptedRecords = samples.length;
        const conflicts = mergeConflicts(...samples.map((x) => x.conflicts ?? []));
        stats.conflicts = conflicts.length;
        return { mode, samples, issues, stats, conflicts };
    };
    const gate = importGateIssue(options);
    if (gate) {
        issues.push(gate);
        stats.inputRecords = Array.isArray(input) ? input.length : 0;
        stats.rejectedRecords = stats.inputRecords;
        return finish([]);
    }
    const assessedAt = options.assessedAt;
    const trustedSources = new Set((options.trustedSources ?? []).map((t) => t.trim()));
    if (!Array.isArray(input)) {
        issues.push({
            code: "invalid-input",
            severity: "error",
            message: "原始樣本匯入不是陣列，整批拒絕。",
        });
        return finish([]);
    }
    stats.inputRecords = input.length;
    const normalized = [];
    for (const rawSample of input) {
        if (!isPlainObject(rawSample)) {
            stats.rejectedRecords += 1;
            issues.push({ code: "invalid-record", severity: "error", message: "原始樣本不是物件，已拒絕該筆。" });
            continue;
        }
        const fieldRaw = rawSample.field ?? rawSample.type;
        if (!DAILY_FIELDS.includes(fieldRaw)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-field",
                severity: "error",
                message: `原始樣本欄位「${String(fieldRaw)}」不在允許清單，已拒絕該筆。`,
            });
            continue;
        }
        const field = fieldRaw;
        const recordMode = rawSample.mode;
        if (recordMode === undefined) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "missing-mode",
                severity: "error",
                field,
                message: `${fieldLabel(field)}樣本未明確標示 mode，已拒絕；缺失模式不以預設值代替。`,
            });
            continue;
        }
        if (recordMode !== mode) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "mode-mismatch",
                severity: "error",
                field,
                message: `${fieldLabel(field)}樣本為 ${String(recordMode)} 模式，不得混入 ${mode} 模式，已拒絕。`,
            });
            continue;
        }
        if (typeof rawSample.source !== "string" || !rawSample.source.trim()) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "missing-source",
                severity: "error",
                field,
                message: `${fieldLabel(field)}樣本未明確標示 source，已拒絕；缺失來源不以預設來源代替。`,
            });
            continue;
        }
        const source = rawSample.source.trim();
        if (mode === "real" && !trustedSources.has(source)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "untrusted-source",
                severity: "error",
                field,
                source,
                message: `${fieldLabel(field)}樣本來源「${source}」不在可信匯入白名單，已拒絕。`,
            });
            continue;
        }
        if ((mode === "real" && source === SYNTHETIC_SOURCE) ||
            (mode === "synthetic" && source !== SYNTHETIC_SOURCE)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "mode-mismatch",
                severity: "error",
                field,
                source,
                message: `${fieldLabel(field)}樣本來源「${source}」與 ${mode} 模式不符，已拒絕。`,
            });
            continue;
        }
        if (!isValidValue(field, rawSample.value)) {
            stats.rejectedRecords += 1;
            issues.push({
                code: "invalid-value",
                severity: "error",
                field,
                source,
                message: `${fieldLabel(field)}樣本數值無效，已拒絕該筆。`,
            });
            continue;
        }
        // Unit is required and must be legal for the field (v0.1.6):
        // a missing unit is ambiguous and a wrong unit (HRV seconds)
        // must never be read as the canonical unit. No conversion.
        const sampleUnit = canonicalUnit(field, rawSample.unit);
        if (sampleUnit === null) {
            stats.rejectedRecords += 1;
            issues.push({
                code: rawSample.unit === undefined ? "missing-unit" : "invalid-unit",
                severity: "error",
                field,
                source,
                message: `${fieldLabel(field)}樣本${rawSample.unit === undefined ? "缺單位" : `單位「${String(rawSample.unit)}」不合法`}（須為 ${FIELD_SEMANTICS[field].unit}），已拒絕該筆；不換算、不猜測單位。`,
            });
            continue;
        }
        const measuredRaw = rawSample.measuredAt;
        const measured = parsePhmsTimestamp(measuredRaw);
        if (!measured) {
            stats.rejectedRecords += 1;
            issues.push({
                code: measuredRaw === undefined || measuredRaw === null ? "missing-timestamp" : "invalid-timestamp",
                severity: "error",
                field,
                source,
                message: `${fieldLabel(field)}樣本缺合法量測時間戳，已拒絕；不使用預設時間。`,
            });
            continue;
        }
        if (assessedAt && measured.getTime() > assessedAt.getTime()) {
            const aheadMinutes = (measured.getTime() - assessedAt.getTime()) / 60_000;
            stats.rejectedRecords += 1;
            issues.push({
                code: aheadMinutes <= FUTURE_TOLERANCE_MINUTES ? "clock-skew" : "future-timestamp",
                severity: "error",
                field,
                source,
                message: aheadMinutes <= FUTURE_TOLERANCE_MINUTES
                    ? `${fieldLabel(field)}樣本時間戳領先評估時間（時鐘偏差），已拒絕不用，不夾為 0 小時。`
                    : `${fieldLabel(field)}樣本時間戳在未來，已拒絕不用。`,
            });
            continue;
        }
        let syncedAt = null;
        if (rawSample.syncedAt !== undefined && rawSample.syncedAt !== null) {
            const synced = parsePhmsTimestamp(rawSample.syncedAt);
            if (!synced || synced.getTime() < measured.getTime()) {
                stats.rejectedRecords += 1;
                issues.push({
                    code: "invalid-timestamp",
                    severity: "error",
                    field,
                    source,
                    message: `${fieldLabel(field)}樣本同步時間戳無效或早於量測時間，已拒絕該筆。`,
                });
                continue;
            }
            if (assessedAt && synced.getTime() > assessedAt.getTime()) {
                stats.rejectedRecords += 1;
                issues.push({
                    code: "future-timestamp",
                    severity: "error",
                    field,
                    source,
                    message: `${fieldLabel(field)}樣本同步時間戳在未來，已拒絕該筆。`,
                });
                continue;
            }
            syncedAt = synced.toISOString(); // canonical UTC instant
        }
        const idRaw = rawSample.id;
        const id = typeof idRaw === "string" && idRaw.trim()
            ? idRaw.trim()
            : typeof idRaw === "number" && Number.isFinite(idRaw)
                ? String(idRaw)
                : null;
        const priorConflicts = sanitizeConflicts(rawSample.conflicts, taipeiDateStr(measured));
        normalized.push({
            id,
            source,
            mode,
            kind: "sample",
            ...(typeof rawSample.channel === "string" && rawSample.channel.trim()
                ? { channel: rawSample.channel.trim().slice(0, 60) }
                : {}),
            field,
            value: rawSample.value,
            measuredAt: measured.toISOString(), // canonical UTC instant: +08:00 and Z forms deduplicate
            syncedAt,
            unit: sampleUnit,
            ...(priorConflicts.length ? { conflicts: mergeConflicts(priorConflicts) } : {}),
        });
    }
    const keyOf = (s) => s.id !== null
        ? `${s.source}|id:${s.id}`
        : `${s.source}|${s.field}|${s.measuredAt}|${s.value}|${s.unit ?? ""}`;
    const byKey = new Map();
    for (const sample of normalized) {
        const group = byKey.get(keyOf(sample));
        if (group)
            group.push(sample);
        else
            byKey.set(keyOf(sample), [sample]);
    }
    const samples = [];
    for (const group of byKey.values()) {
        const unique = new Map();
        for (const sample of group)
            unique.set(canonical(sample), sample);
        stats.duplicatesRemoved += group.length - unique.size;
        const candidates = [...unique.values()];
        if (candidates.length > 1) {
            const winner = pickWinner(candidates, (s) => [
                0,
                parsePhmsTimestamp(s.syncedAt ?? s.measuredAt)?.getTime() ?? Number.NEGATIVE_INFINITY,
                canonical(s),
            ]);
            const record = {
                id: "",
                date: taipeiDateStr(parsePhmsTimestamp(winner.measuredAt)),
                field: winner.field,
                scope: "duplicate",
                candidates: candidates.map((c) => ({
                    source: c.source,
                    kind: "sample",
                    value: c.value,
                    usable: true,
                    dayComplete: false,
                    unconfirmedComplete: false,
                    measuredAt: c.measuredAt,
                    syncedAt: c.syncedAt,
                    outcome: c === winner ? "selected" : "same sample id: later sync / deterministic order",
                })),
                selectedSource: winner.source,
                selectedValue: winner.value,
                reason: "同 id 樣本衝突：確定性選取，候選與理由隨樣本保留、重匯可追溯且不重複累加",
            };
            record.id = conflictId([record.date, record.field, record.scope, record.candidates, record.selectedSource, record.selectedValue, winner.id]);
            const mergedWinner = {
                ...winner,
                conflicts: mergeConflicts(winner.conflicts ?? [], [record]),
            };
            issues.push({
                code: "duplicate-conflict",
                severity: "warning",
                field: winner.field,
                source: winner.source,
                message: `${fieldLabel(winner.field)}樣本（來源 ${winner.source}${winner.id ? `、id ${winner.id}` : ""}）有 ${candidates.length} 筆衝突，依確定性規則保留一筆（衝突 ${record.id} 隨樣本保留），與匯入順序無關。`,
            });
            samples.push(mergedWinner);
        }
        else if (candidates[0]) {
            samples.push(candidates[0]);
        }
    }
    samples.sort((a, b) => a.measuredAt === b.measuredAt
        ? a.field === b.field
            ? a.source < b.source
                ? -1
                : 1
            : a.field < b.field
                ? -1
                : 1
        : a.measuredAt < b.measuredAt
            ? -1
            : 1);
    return finish(samples);
}
/** Build the shared standardized snapshot from daily records. */
export function buildStandardizedDataset(input, options) {
    const validated = validateDailyImport(input, options);
    return {
        format: "PHMS-STANDARD-DATASET",
        version: STANDARD_INTERFACE_VERSION,
        rulesVersion: RULES_VERSION,
        mode: options.mode,
        assessedAt: isValidInstant(options.assessedAt)
            ? options.assessedAt.toISOString()
            : "",
        timeZone: PHMS_TIME_ZONE,
        importPath: options.importPath ?? null,
        trustedSources: [...(options.trustedSources ?? [])],
        sourcePriority: [...(options.sourcePriority ?? [])],
        days: validated.days,
        analysisDays: validated.analysisDays,
        issues: validated.issues,
        stats: validated.stats,
        conflicts: validated.conflicts,
    };
}
function standardFieldParts(raw) {
    if (isPlainObject(raw)) {
        return {
            value: raw.value,
            ...(typeof raw.measuredAt === "string" ? { measuredAt: raw.measuredAt } : {}),
            ...(typeof raw.syncedAt === "string" ? { syncedAt: raw.syncedAt } : {}),
            ...(typeof raw.unit === "string" ? { unit: raw.unit } : {}),
        };
    }
    return { value: raw };
}
/**
 * Validate standard-interface records (sample / daily-aggregate /
 * manual-entry) into the shared standardized dataset. Kind-specific
 * times stay distinct: a sample's measuredAt, an aggregate's period
 * (boundary, not measurement), a manual entry's enteredAt (not
 * measurement). A date-only aggregate can join confirmed-day trend
 * statistics but never poses as a fresh today signal.
 */
export function validateStandardImport(input, options) {
    const issues = [];
    const emptyDataset = () => ({
        format: "PHMS-STANDARD-DATASET",
        version: STANDARD_INTERFACE_VERSION,
        rulesVersion: RULES_VERSION,
        mode: options.mode,
        assessedAt: isValidInstant(options.assessedAt) ? options.assessedAt.toISOString() : "",
        timeZone: PHMS_TIME_ZONE,
        importPath: options.importPath ?? null,
        trustedSources: [...(options.trustedSources ?? [])],
        sourcePriority: [...(options.sourcePriority ?? [])],
        days: [],
        analysisDays: [],
        issues,
        stats: {
            inputRecords: Array.isArray(input) ? input.length : 0,
            acceptedRecords: 0,
            rejectedRecords: Array.isArray(input) ? input.length : 0,
            duplicatesRemoved: 0,
            conflicts: 0,
            multiSourceDates: 0,
            issueCounts: {},
        },
        conflicts: [],
    });
    const gate = importGateIssue(options);
    if (gate) {
        issues.push(gate);
        const dataset = emptyDataset();
        dataset.stats.issueCounts = issueCounts(issues);
        return { dataset, issues };
    }
    if (!Array.isArray(input)) {
        issues.push({
            code: "invalid-input",
            severity: "error",
            message: "標準介面匯入不是陣列，整批拒絕。",
        });
        const dataset = emptyDataset();
        dataset.stats.issueCounts = issueCounts(issues);
        return { dataset, issues };
    }
    const dailyRecords = [];
    for (const raw of input) {
        if (!isPlainObject(raw) || !RECORD_KINDS.includes(raw.kind)) {
            issues.push({
                code: "invalid-record-kind",
                severity: "error",
                message: "標準紀錄缺明確 kind（sample／daily-aggregate／manual-entry），已拒絕該筆；不以預設種類代替。",
            });
            continue;
        }
        const kind = raw.kind;
        const base = {
            source: raw.source,
            mode: raw.mode,
            kind,
            ...(typeof raw.channel === "string" ? { channel: raw.channel } : {}),
        };
        if (kind === "sample") {
            const field = raw.field;
            const measured = parsePhmsTimestamp(raw.measuredAt);
            if (!DAILY_FIELDS.includes(field) || !measured) {
                issues.push({
                    code: "invalid-sample",
                    severity: "error",
                    field: typeof field === "string" ? field : undefined,
                    message: "個別樣本缺合法欄位或量測時間戳，已拒絕；不使用預設時間。",
                });
                continue;
            }
            const f = field;
            const unit = canonicalUnit(f, raw.unit);
            if (unit === null) {
                issues.push({
                    code: raw.unit === undefined ? "missing-unit" : "invalid-unit",
                    severity: "error",
                    field: f,
                    message: `${fieldLabel(f)}個別樣本${raw.unit === undefined ? "缺單位" : `單位「${String(raw.unit)}」不合法`}（須為 ${FIELD_SEMANTICS[f].unit}），已拒絕該筆；不換算、不猜測單位。`,
                });
                continue;
            }
            dailyRecords.push({
                ...base,
                date: taipeiDateStr(measured),
                [f]: raw.value,
                measuredAt: { [f]: raw.measuredAt },
                ...(typeof raw.syncedAt === "string" ? { syncedAt: { [f]: raw.syncedAt } } : {}),
                fieldProvenance: {
                    [f]: {
                        source: raw.source,
                        kind,
                        ...(typeof raw.channel === "string" ? { channel: raw.channel } : {}),
                        unit,
                        measuredAt: raw.measuredAt,
                        ...(typeof raw.syncedAt === "string" ? { syncedAt: raw.syncedAt } : {}),
                        selectionReason: "個別樣本：以自身量測時間歸屬台北日曆日",
                    },
                },
            });
            continue;
        }
        // daily-aggregate / manual-entry share the fields shape.
        if (!isValidDateStr(raw.date) || !isPlainObject(raw.fields)) {
            issues.push({
                code: "invalid-record",
                severity: "error",
                message: `${kind} 紀錄缺合法 date 或 fields 物件，已拒絕該筆。`,
            });
            continue;
        }
        const record = { ...base, date: raw.date };
        const measuredAt = {};
        const syncedAt = {};
        const provenance = {};
        let periodStart;
        let periodEnd;
        let timeZone;
        let enteredAt;
        if (kind === "daily-aggregate") {
            if (typeof raw.periodStart !== "string" ||
                typeof raw.periodEnd !== "string" ||
                typeof raw.timeZone !== "string" ||
                !raw.timeZone.trim() ||
                !parsePhmsTimestamp(raw.periodStart) ||
                !parsePhmsTimestamp(raw.periodEnd)) {
                issues.push({
                    code: "invalid-aggregate-period",
                    severity: "error",
                    date: raw.date,
                    message: `${raw.date} 每日彙總缺合法彙總期間（periodStart／periodEnd／timeZone），已拒絕；日終是彙總界線，不冒充量測時間。`,
                });
                continue;
            }
            // IANA time-zone validation (v0.1.6): a nonexistent zone is
            // invalid; another real zone is unsupported for this Taipei-
            // calendar dataset. Neither is silently reinterpreted.
            const zone = canonicalIanaTimeZone(raw.timeZone);
            if (!zone) {
                issues.push({
                    code: "invalid-timezone",
                    severity: "error",
                    date: raw.date,
                    message: `${raw.date} 每日彙總時區「${raw.timeZone}」不是合法 IANA 時區名稱，已拒絕該筆；不以裝置時區或偏移字串猜測。`,
                });
                continue;
            }
            if (zone !== PHMS_TIME_ZONE) {
                issues.push({
                    code: "unsupported-timezone",
                    severity: "error",
                    date: raw.date,
                    message: `${raw.date} 每日彙總時區 ${zone} 不是資料集日曆時區 ${PHMS_TIME_ZONE}，已拒絕該筆；不把其他時區的日曆歸屬默默改寫成台北日期，送出端須先換算歸屬。`,
                });
                continue;
            }
            periodStart = raw.periodStart;
            periodEnd = raw.periodEnd;
            timeZone = zone;
            if (raw.dayComplete !== undefined)
                record.dayComplete = raw.dayComplete;
        }
        else {
            const entered = parsePhmsTimestamp(raw.enteredAt);
            if (typeof raw.enteredAt !== "string" || !entered) {
                issues.push({
                    code: "invalid-entered-at",
                    severity: "error",
                    date: raw.date,
                    message: `${raw.date} 手動輸入缺合法 enteredAt，已拒絕；輸入時間不冒充量測時間。`,
                });
                continue;
            }
            if (isValidInstant(options.assessedAt) && entered.getTime() > options.assessedAt.getTime()) {
                issues.push({
                    code: "invalid-entered-at",
                    severity: "error",
                    date: raw.date,
                    message: `${raw.date} 手動輸入 enteredAt 在評估時間之後，已拒絕該筆；輸入時間不冒充量測時間。`,
                });
                continue;
            }
            enteredAt = raw.enteredAt;
        }
        for (const [field, rawValue] of Object.entries(raw.fields)) {
            if (!DAILY_FIELDS.includes(field)) {
                issues.push({
                    code: "unknown-field-dropped",
                    severity: "info",
                    date: raw.date,
                    field,
                    message: `${raw.date} 未知欄位 ${field} 已丟棄不帶入分析。`,
                });
                continue;
            }
            const parts = standardFieldParts(rawValue);
            const f = field;
            if (parts.value !== null && parts.value !== undefined) {
                // Explicit legal unit required at the standard interface
                // (v0.1.6): a bare number or a wrong unit is ambiguous /
                // semantically invalid and the field is rejected, never
                // converted or reinterpreted.
                const unit = canonicalUnit(f, parts.unit);
                if (unit === null) {
                    issues.push({
                        code: parts.unit === undefined ? "missing-unit" : "invalid-unit",
                        severity: "error",
                        date: raw.date,
                        field: f,
                        message: `${raw.date} ${fieldLabel(f)}${parts.unit === undefined ? "缺單位" : `單位「${parts.unit}」不合法`}（須為 ${FIELD_SEMANTICS[f].unit}），已拒絕該欄位；不換算、不猜測單位。`,
                    });
                    continue;
                }
                if (kind === "daily-aggregate") {
                    const semanticIssue = aggregateSemanticIssue({
                        field: f,
                        date: raw.date,
                        periodStart,
                        periodEnd,
                        timeZone,
                        completeClaim: raw.dayComplete === true,
                        value: parts.value,
                        assessedAt: options.assessedAt,
                    });
                    if (semanticIssue) {
                        issues.push({
                            code: semanticIssue.code,
                            severity: "error",
                            date: raw.date,
                            field: f,
                            message: semanticIssue.message,
                        });
                        continue;
                    }
                }
                record[field] = parts.value;
                if (parts.measuredAt)
                    measuredAt[field] = parts.measuredAt;
                if (parts.syncedAt)
                    syncedAt[field] = parts.syncedAt;
                provenance[field] = {
                    source: raw.source,
                    kind,
                    ...(typeof raw.channel === "string" ? { channel: raw.channel } : {}),
                    unit,
                    ...(parts.measuredAt ? { measuredAt: parts.measuredAt } : {}),
                    ...(parts.syncedAt ? { syncedAt: parts.syncedAt } : {}),
                    ...(periodStart ? { periodStart, periodEnd, timeZone } : {}),
                    ...(enteredAt ? { enteredAt } : {}),
                    selectionReason: kind === "daily-aggregate"
                        ? "每日彙總：彙總期間與時區另記，日終不是量測時間"
                        : "手動輸入：enteredAt 是輸入時間，不是量測時間",
                };
            }
        }
        // A record whose fields were all rejected (or all null) carries
        // no usable data and must not enter the dataset as an empty
        // (possibly "complete") day.
        if (Object.keys(provenance).length === 0) {
            issues.push({
                code: "empty-record",
                severity: "error",
                date: raw.date,
                message: `${raw.date} ${kind} 紀錄無任何通過單位／期間語意驗證的欄位，已拒絕該筆，不以空紀錄占位。`,
            });
            continue;
        }
        if (Object.keys(measuredAt).length)
            record.measuredAt = measuredAt;
        if (Object.keys(syncedAt).length)
            record.syncedAt = syncedAt;
        record.fieldProvenance = provenance;
        dailyRecords.push(record);
    }
    const dataset = buildStandardizedDataset(dailyRecords, options);
    dataset.issues = [...issues, ...dataset.issues];
    dataset.stats.inputRecords = input.length;
    dataset.stats.issueCounts = issueCounts(dataset.issues);
    return { dataset, issues: dataset.issues };
}
export function validateShortcutPayload(payload, options) {
    const issues = [];
    const reject = (code, message) => {
        issues.push({ code, severity: "error", message });
        const dataset = buildStandardizedDataset([], options);
        dataset.issues = [...issues, ...dataset.issues];
        dataset.stats.issueCounts = issueCounts(dataset.issues);
        return { dataset, issues: dataset.issues };
    };
    if (!isPlainObject(payload))
        return reject("invalid-payload", "捷徑 payload 不是物件，整批拒絕。");
    if (payload.format !== "PHMS-SHORTCUT" || payload.version !== SHORTCUT_PAYLOAD_VERSION)
        return reject("invalid-payload-version", `捷徑 payload 格式／版本不符（需 PHMS-SHORTCUT ${SHORTCUT_PAYLOAD_VERSION}），整批拒絕。`);
    if (payload.channel !== "iphone-shortcuts")
        return reject("invalid-channel", "捷徑 payload channel 必須是 iphone-shortcuts，整批拒絕。");
    if (payload.mode !== options.mode)
        return reject("mode-mismatch", "捷徑 payload mode 與匯入模式不符，整批拒絕；合成與真實不混用。");
    const generatedAt = parsePhmsTimestamp(payload.generatedAt);
    if (!generatedAt)
        return reject("invalid-generated-at", "捷徑 payload 缺合法 generatedAt，整批拒絕；不以預設時間代替。");
    if (isValidInstant(options.assessedAt) && generatedAt.getTime() > options.assessedAt.getTime())
        return reject("future-generated-at", "捷徑 payload generatedAt 在評估時間之後，整批拒絕。");
    if (payload.timeZone !== PHMS_TIME_ZONE) {
        const zone = canonicalIanaTimeZone(payload.timeZone);
        return reject(zone ? "unsupported-timezone" : "invalid-timezone", zone
            ? `捷徑 payload timeZone ${zone} 不是資料集日曆時區 ${PHMS_TIME_ZONE}，整批拒絕；不把其他時區的日曆歸屬默默改寫成台北日期。`
            : `捷徑 payload timeZone「${String(payload.timeZone)}」不是合法 IANA 時區名稱（須明示 ${PHMS_TIME_ZONE}），整批拒絕；不以裝置時區猜測。`);
    }
    if (payload.previewConfirmed !== true)
        return reject("preview-not-confirmed", "捷徑資料未經手機預覽確認（previewConfirmed !== true），拒絕匯入；真實資料須先在手機預覽、經使用者確認才傳送，不自動上傳。");
    if (!Array.isArray(payload.records) || payload.records.length === 0)
        return reject("invalid-records", "捷徑 payload records 為空或不是陣列，整批拒絕。");
    // Four-field MVP boundary: any other field rejects the record.
    const records = [];
    for (const raw of payload.records) {
        if (!isPlainObject(raw)) {
            issues.push({ code: "invalid-record", severity: "error", message: "捷徑紀錄不是物件，已拒絕該筆。" });
            continue;
        }
        const fields = raw.kind === "sample"
            ? [raw.field]
            : isPlainObject(raw.fields)
                ? Object.keys(raw.fields)
                : [];
        const extra = fields.filter((f) => !SHORTCUT_FIELDS.includes(f));
        if (extra.length) {
            issues.push({
                code: "shortcut-field-out-of-scope",
                severity: "error",
                message: `捷徑 MVP 只允許 HRV、靜息心率、睡眠、活動熱量；欄位 ${extra.join("、")} 超出範圍，該筆拒絕。`,
            });
            continue;
        }
        records.push({ ...raw, source: payload.source, mode: payload.mode, channel: "iphone-shortcuts" });
    }
    const result = validateStandardImport(records, options);
    result.dataset.issues = [...issues, ...result.dataset.issues];
    result.dataset.stats.issueCounts = issueCounts(result.dataset.issues);
    return { dataset: result.dataset, issues: result.dataset.issues };
}
/**
 * Fixed synthetic Shortcut payload for format validation (snapshot
 * anchor 2026-12-17). Values mirror the pinned synthetic day; this
 * is NOT device data and proves nothing about on-device capability.
 */
export function buildSyntheticShortcutPayload() {
    return {
        format: "PHMS-SHORTCUT",
        version: SHORTCUT_PAYLOAD_VERSION,
        mode: "synthetic",
        source: SYNTHETIC_SOURCE,
        channel: "iphone-shortcuts",
        generatedAt: "2026-12-17T08:00:00+08:00",
        timeZone: PHMS_TIME_ZONE,
        previewConfirmed: true,
        records: [
            {
                kind: "sample",
                field: "hrvMs",
                value: 47,
                unit: "ms",
                measuredAt: "2026-12-17T07:12:00+08:00",
                syncedAt: "2026-12-17T07:20:00+08:00",
                source: SYNTHETIC_SOURCE,
                mode: "synthetic",
                channel: "iphone-shortcuts",
            },
            {
                kind: "sample",
                field: "restingHr",
                value: 64,
                unit: "bpm",
                measuredAt: "2026-12-17T07:12:00+08:00",
                syncedAt: "2026-12-17T07:20:00+08:00",
                source: SYNTHETIC_SOURCE,
                mode: "synthetic",
                channel: "iphone-shortcuts",
            },
            {
                kind: "daily-aggregate",
                date: "2026-12-17",
                periodStart: "2026-12-16T23:36:00+08:00",
                periodEnd: "2026-12-17T06:48:00+08:00",
                timeZone: PHMS_TIME_ZONE,
                fields: {
                    sleepHours: {
                        value: 7.2,
                        unit: "hours",
                        measuredAt: "2026-12-17T06:48:00+08:00",
                    },
                },
                source: SYNTHETIC_SOURCE,
                mode: "synthetic",
                channel: "iphone-shortcuts",
            },
            {
                kind: "daily-aggregate",
                date: "2026-12-16",
                periodStart: "2026-12-16T00:00:00+08:00",
                periodEnd: "2026-12-17T00:00:00+08:00",
                timeZone: PHMS_TIME_ZONE,
                dayComplete: true,
                fields: { activeKcal: { value: 430, unit: "kcal" } },
                source: SYNTHETIC_SOURCE,
                mode: "synthetic",
                channel: "iphone-shortcuts",
            },
            {
                kind: "daily-aggregate",
                date: "2026-12-17",
                periodStart: "2026-12-17T00:00:00+08:00",
                periodEnd: "2026-12-18T00:00:00+08:00",
                timeZone: PHMS_TIME_ZONE,
                dayComplete: false,
                fields: { activeKcal: { value: 210, unit: "kcal" } },
                source: SYNTHETIC_SOURCE,
                mode: "synthetic",
                channel: "iphone-shortcuts",
            },
        ],
    };
}
/**
 * Fixed human-readable preview text for the iPhone Shortcuts
 * synthetic on-device test (track B): the shortcut shows exactly
 * this summary in its preview alert before any sharing can happen.
 * Values mirror buildSyntheticShortcutPayload(); synthetic only, no
 * Apple Health action is involved in producing or showing it.
 */
export function buildSyntheticShortcutPreviewText() {
    return [
        "PHMS 合成資料預覽（v0.1.6）— 固定合成資料，非真實健康資料",
        "資料期間：2026-12-16 ～ 2026-12-17（Asia/Taipei）",
        "HRV：47 ms（2026-12-17 07:12 量測）",
        "靜息心率：64 bpm（2026-12-17 07:12 量測）",
        "睡眠：7.2 小時（2026-12-16 23:36 ～ 2026-12-17 06:48，歸屬 12-17）",
        "活動熱量：430 kcal（2026-12-16 全日 00:00～次日 00:00，已確認完整日）；210 kcal（2026-12-17 部分日，未完結）",
        "按「取消」即停止，不分享、不傳輸任何資料；按「好」才會出現手動分享表單。",
    ].join("\n");
}
// ---------- deterministic synthetic series ----------
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const round1 = (v) => Math.round(v * 10) / 10;
/**
 * 90 days of synthetic daily summaries ending today. A gentle improving
 * trend (HRV up, resting HR down, sleep longer, synthetic weight down) plus
 * weekly rhythm, noise, and deliberately missing fields — missing stays
 * null, it is never filled with 0. Every record is tagged
 * source=phms-synthetic, mode=synthetic so the validation layer can keep
 * it out of real mode. Historical days explicitly confirm completeness;
 * the last day is an unconfirmed partial day with explicit synthetic
 * measurement/sync timestamps (there is no default-time fallback: remove
 * them and the signals judge 未知).
 */
export function generateSyntheticSeries(today = toDateStr(new Date())) {
    const rand = mulberry32(SYNTHETIC_SEED);
    const days = [];
    const total = 90;
    for (let i = 0; i < total; i++) {
        const date = addDaysStr(today, i - (total - 1));
        const dow = dayOfWeekStr(date);
        const weekend = dow === 0 || dow === 6;
        const t = i / (total - 1); // 0 → 1 across the window
        const noise = (spread) => (rand() * 2 - 1) * spread;
        const sleepHours = round1(6.6 + 0.5 * t + (weekend ? 0.6 : 0) + noise(0.45));
        const hrvMs = Math.round(42 + 6 * t + noise(4.5));
        const restingHr = Math.round(68 - 4 * t + noise(2.2));
        const exerciseMinutes = dow >= 1 && dow <= 5 && rand() > 0.25 ? Math.round(28 + rand() * 18) : weekend && rand() > 0.6 ? Math.round(20 + rand() * 25) : 0;
        const steps = Math.round(5200 + 1600 * t + (weekend ? -700 : 0) + exerciseMinutes * 55 + noise(900));
        const activeKcal = Math.round(steps * 0.045 + exerciseMinutes * 6.5 + noise(40));
        const dietKcal = Math.round(2350 - 180 * t + (weekend ? 160 : 0) + noise(190));
        const weightKg = round1(95.8 - 3.4 * t + noise(0.35));
        const day = {
            date,
            source: SYNTHETIC_SOURCE,
            mode: "synthetic",
            // Deliberate gaps so completeness / unknown handling is exercised.
            sleepHours: i % 23 === 7 ? null : sleepHours,
            sleepEfficiency: i % 23 === 7 ? null : Math.round(84 + 5 * t + noise(3)),
            hrvMs: i % 17 === 5 ? null : hrvMs,
            restingHr: i % 17 === 5 ? null : restingHr,
            steps,
            activeKcal,
            exerciseMinutes,
            exerciseAvgHr: exerciseMinutes > 0 ? Math.round(112 + rand() * 16) : null,
            exercisePeakHr: exerciseMinutes > 0 ? Math.round(128 + rand() * 18) : null,
            dietKcal: i % 13 === 4 ? null : dietKcal,
            weightKg: i % 3 === 0 ? weightKg : null, // weighed ~every 3 days
            dayComplete: i < total - 1,
        };
        // Every non-null field carries an explicit synthetic measurement /
        // sync timestamp (morning fields 07:12/07:20, full-day fields
        // 23:59/next-day 00:10). There is no default-time fallback anywhere:
        // remove a timestamp and that field becomes unusable in every
        // statistic, baseline and trend included.
        const morning = ["sleepHours", "sleepEfficiency", "hrvMs", "restingHr", "weightKg"];
        day.measuredAt = {};
        day.syncedAt = {};
        for (const f of DAILY_FIELDS) {
            if (day[f] == null)
                continue;
            if (morning.includes(f)) {
                day.measuredAt[f] = `${date}T07:12:00+08:00`;
                day.syncedAt[f] = `${date}T07:20:00+08:00`;
            }
            else {
                day.measuredAt[f] = `${date}T23:59:00+08:00`;
                day.syncedAt[f] = `${addDaysStr(date, 1)}T00:10:00+08:00`;
            }
        }
        days.push(day);
    }
    // Pin "today" to a calm, near-baseline morning so the default scenario
    // reads as a normal day; scenarios override it explicitly.
    const last = days[days.length - 1];
    if (last) {
        last.sleepHours = 7.2;
        last.sleepEfficiency = 89;
        last.hrvMs = 47;
        last.restingHr = 64;
        last.steps = 4300; // partial day so far — not compared to full-day baseline
        last.activeKcal = 210;
        last.exerciseMinutes = 0;
        last.exerciseAvgHr = null;
        last.exercisePeakHr = null;
        last.dietKcal = null; // today not logged yet
        last.weightKg = 92.4;
        last.dayComplete = false; // partial day: shown daily, excluded from trends
        const measured = `${last.date}T07:12:00+08:00`;
        const synced = `${last.date}T07:20:00+08:00`;
        last.measuredAt = {
            sleepHours: measured,
            sleepEfficiency: measured,
            hrvMs: measured,
            restingHr: measured,
            steps: measured,
            activeKcal: measured,
            exerciseMinutes: measured,
            weightKg: measured,
        };
        last.syncedAt = {
            sleepHours: synced,
            sleepEfficiency: synced,
            hrvMs: synced,
            restingHr: synced,
            steps: synced,
            activeKcal: synced,
            exerciseMinutes: synced,
            weightKg: synced,
        };
    }
    const prev = days[days.length - 2];
    if (prev) {
        prev.steps = 6900;
        prev.activeKcal = 430;
        prev.exerciseMinutes = 34;
        prev.exerciseAvgHr = 118;
        prev.exercisePeakHr = 136;
        prev.dayComplete = true;
        const measured = `${prev.date}T07:12:00+08:00`;
        const synced = `${prev.date}T07:20:00+08:00`;
        prev.measuredAt = {
            ...prev.measuredAt,
            sleepHours: measured,
            hrvMs: measured,
            restingHr: measured,
            steps: `${prev.date}T23:59:00+08:00`,
            activeKcal: `${prev.date}T23:59:00+08:00`,
            exerciseMinutes: `${prev.date}T23:59:00+08:00`,
            exerciseAvgHr: `${prev.date}T23:59:00+08:00`,
            exercisePeakHr: `${prev.date}T23:59:00+08:00`,
        };
        prev.syncedAt = {
            ...prev.syncedAt,
            sleepHours: synced,
            hrvMs: synced,
            restingHr: synced,
            steps: `${addDaysStr(prev.date, 1)}T00:10:00+08:00`,
            activeKcal: `${addDaysStr(prev.date, 1)}T00:10:00+08:00`,
            exerciseMinutes: `${addDaysStr(prev.date, 1)}T00:10:00+08:00`,
            exerciseAvgHr: `${addDaysStr(prev.date, 1)}T00:10:00+08:00`,
            exercisePeakHr: `${addDaysStr(prev.date, 1)}T00:10:00+08:00`,
        };
    }
    return days;
}
// ---------- statistics ----------
/** Median of finite numbers only; non-numbers/NaN/Infinity never enter. */
export function median(values) {
    const present = values
        .filter((v) => typeof v === "number" && Number.isFinite(v))
        .sort((a, b) => a - b);
    if (present.length === 0)
        return { value: null, n: 0 };
    const mid = Math.floor(present.length / 2);
    const value = present.length % 2 === 1
        ? (present[mid] ?? null)
        : ((present[mid - 1] ?? 0) + (present[mid] ?? 0)) / 2;
    return { value: value != null && Number.isFinite(value) ? value : null, n: present.length };
}
export const COMPLETENESS_FIELDS = [
    "sleepHours",
    "hrvMs",
    "restingHr",
    "steps",
    "dietKcal",
];
/**
 * Coverage counter over already-validated days: usable values only
 * (valid value + valid non-future timestamp, see usableFieldValue);
 * invalid/missing-timestamp counts as not covered. assessedAt is
 * required — coverage without an evaluation instant is not computed
 * against a default time.
 */
export function fieldCoverage(days, assessedAt, fields = COMPLETENESS_FIELDS) {
    const out = {};
    for (const f of fields) {
        const present = days.filter((d) => usableFieldValue(d, f, assessedAt) != null).length;
        out[f] = {
            present,
            total: days.length,
            ratio: days.length ? present / days.length : 0,
        };
    }
    return out;
}
export function completeness(days, assessedAt) {
    if (days.length === 0)
        return 0;
    const coverage = fieldCoverage(days, assessedAt);
    const present = Object.values(coverage).reduce((s, c) => s + c.present, 0);
    return present / (days.length * COMPLETENESS_FIELDS.length);
}
const pct = (value, baseline) => ((value - baseline) / baseline) * 100;
const fmtPct = (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
// ---------- freshness & classification rules (v0.1.4) ----------
/**
 * Per-metric freshness with measurement, sync and assessment times kept
 * distinct. There is NO default measurement time in either mode: a
 * missing timestamp is missing-timestamp, an unparsable one invalid-time,
 * one ahead of the assessment clock-skew (within tolerance) or future
 * (beyond it) — all judge 未知 with ageHours null, never clamped to 0
 * and never fresh.
 */
function freshnessFor(field, day, now, staleHours) {
    const base = { assessedAt: now, syncedAt: null, syncAgeHours: null };
    const raw = day[field];
    if (day.invalidFields?.includes(field) || (raw != null && !isValidValue(field, raw))) {
        return { ...base, status: "invalid", measuredAt: null, ageHours: null, stale: false, timestampIssue: null };
    }
    if (raw == null) {
        return { ...base, status: "missing", measuredAt: null, ageHours: null, stale: false, timestampIssue: null };
    }
    if (!isValidDateStr(day.date)) {
        return { ...base, status: "invalid-time", measuredAt: null, ageHours: null, stale: false, timestampIssue: `日期「${String(day.date)}」無效` };
    }
    // Semantic validity (v0.1.6): a wrong declared unit or a false
    // aggregate period/time-zone claim judges invalid even when a
    // measurement timestamp is present.
    const semanticProv = day.fieldProvenance?.[field];
    if (semanticProv?.unit !== undefined && canonicalUnit(field, semanticProv.unit) === null) {
        return {
            ...base,
            status: "invalid",
            measuredAt: null,
            ageHours: null,
            stale: false,
            timestampIssue: `${fieldLabel(field)}單位「${semanticProv.unit}」不是合法單位（須為 ${FIELD_SEMANTICS[field].unit}），不換算、不參與判定`,
        };
    }
    if (semanticProv !== undefined && hasAggregateClaim(semanticProv)) {
        const semanticIssue = aggregateSemanticIssue({
            field,
            date: day.date,
            periodStart: semanticProv.periodStart,
            periodEnd: semanticProv.periodEnd,
            timeZone: semanticProv.timeZone,
            completeClaim: semanticProv.aggregateComplete === true || day.dayComplete === true,
            value: raw,
            assessedAt: now,
        });
        if (semanticIssue) {
            return {
                ...base,
                status: "invalid-time",
                measuredAt: null,
                ageHours: null,
                stale: false,
                timestampIssue: semanticIssue.message,
            };
        }
    }
    const stamped = day.measuredAt?.[field];
    if (stamped === undefined) {
        // Confirmed daily aggregate for a past day (e.g. yesterday's
        // active kcal): availability is judged from the aggregation
        // period end, explicitly NOT a measurement time. A same-day
        // date-only aggregate stays missing-timestamp so it can never
        // pose as a fresh today signal.
        const prov = day.fieldProvenance?.[field];
        const periodEnd = prov?.kind === "daily-aggregate" ? parsePhmsTimestamp(prov.periodEnd) : null;
        if (prov?.aggregateComplete === true &&
            day.dayComplete === true &&
            periodEnd &&
            day.date < taipeiDateStr(now) &&
            periodEnd.getTime() <= now.getTime() &&
            aggregateSemanticIssue({
                field,
                date: day.date,
                periodStart: prov.periodStart,
                periodEnd: prov.periodEnd,
                timeZone: prov.timeZone,
                completeClaim: true,
                value: raw,
                assessedAt: now,
            }) === null) {
            const ageHours = (now.getTime() - periodEnd.getTime()) / 3_600_000;
            const stale = !validThreshold(staleHours) || roundForComparison(ageHours) > staleHours;
            return {
                ...base,
                status: stale ? "stale" : "fresh",
                measuredAt: null,
                ageHours,
                stale,
                timestampIssue: `${fieldLabel(field)}為已確認完整日彙總，以彙總期間結束為可用時間（非量測時間）`,
            };
        }
        return {
            ...base,
            status: "missing-timestamp",
            measuredAt: null,
            ageHours: null,
            stale: false,
            timestampIssue: `${fieldLabel(field)}缺量測時間戳，不使用合成預設時間`,
        };
    }
    const measuredAt = parsePhmsTimestamp(stamped);
    if (!measuredAt) {
        return { ...base, status: "invalid-time", measuredAt: null, ageHours: null, stale: false, timestampIssue: `${fieldLabel(field)}量測時間戳不合法（${String(stamped)}）` };
    }
    let syncedAt = null;
    let syncAgeHours = null;
    const syncedRaw = day.syncedAt?.[field];
    if (syncedRaw !== undefined) {
        const parsedSync = parsePhmsTimestamp(syncedRaw);
        if (!parsedSync) {
            return { ...base, status: "invalid-time", measuredAt, ageHours: null, stale: false, timestampIssue: `${fieldLabel(field)}同步時間戳不合法（${String(syncedRaw)}）` };
        }
        syncedAt = parsedSync;
        if (syncedAt.getTime() < measuredAt.getTime()) {
            return { ...base, syncedAt, status: "invalid-time", measuredAt, ageHours: null, stale: false, timestampIssue: `${fieldLabel(field)}同步時間早於量測時間，時間不一致` };
        }
        syncAgeHours =
            syncedAt.getTime() <= now.getTime()
                ? (now.getTime() - syncedAt.getTime()) / 3_600_000
                : null;
    }
    const aheadStatus = (instant) => {
        const aheadMs = instant.getTime() - now.getTime();
        if (aheadMs <= 0)
            return null;
        return aheadMs <= FUTURE_TOLERANCE_MINUTES * 60_000 ? "clock-skew" : "future";
    };
    const measuredAhead = aheadStatus(measuredAt);
    if (measuredAhead) {
        return {
            ...base,
            syncedAt,
            syncAgeHours: null,
            status: measuredAhead,
            measuredAt,
            ageHours: null,
            stale: false,
            timestampIssue: measuredAhead === "clock-skew"
                ? `${fieldLabel(field)}量測時間領先評估時間（時鐘偏差容差 ${FUTURE_TOLERANCE_MINUTES} 分鐘內），標示時鐘偏差判未知，不夾為 0 小時`
                : `${fieldLabel(field)}量測時間在未來（評估時間之後），不視為目前狀態`,
        };
    }
    if (syncedAt) {
        const syncedAhead = aheadStatus(syncedAt);
        if (syncedAhead) {
            return {
                ...base,
                syncedAt,
                syncAgeHours: null,
                status: syncedAhead,
                measuredAt,
                ageHours: null,
                stale: false,
                timestampIssue: syncedAhead === "clock-skew"
                    ? `${fieldLabel(field)}同步時間領先評估時間（時鐘偏差），判未知`
                    : `${fieldLabel(field)}同步時間在未來，時間不一致`,
            };
        }
    }
    const ageHours = (now.getTime() - measuredAt.getTime()) / 3_600_000;
    const stale = !validThreshold(staleHours) || roundForComparison(ageHours) > staleHours;
    return { ...base, syncedAt, syncAgeHours, status: stale ? "stale" : "fresh", measuredAt, ageHours, stale, timestampIssue: null };
}
function isTimestampProblem(status) {
    return (status === "future" ||
        status === "clock-skew" ||
        status === "missing-timestamp" ||
        status === "invalid-time");
}
function timestampUnknownReason(field, freshness) {
    return `${freshness.timestampIssue ?? `${fieldLabel(field)}時間戳異常`}，不參與判定，也不視為正常。`;
}
function classifyDeviation(field, value, baseline, thresholdPct, unit, freshness) {
    const base = { baseline: baseline.value, baselineN: baseline.n, freshness };
    if (freshness.status === "invalid") {
        return {
            ...base,
            level: "未知",
            reason: `${fieldLabel(field)}數值無效（非數字、非有限值或超出合理範圍），不參與判定，也不視為正常。`,
            deviationPct: null,
        };
    }
    if (isTimestampProblem(freshness.status)) {
        return { ...base, level: "未知", reason: timestampUnknownReason(field, freshness), deviationPct: null };
    }
    if (freshness.status === "missing" || value == null) {
        return {
            ...base,
            level: "未知",
            reason: "今天沒有這項量測（缺失不以 0 計算，也不視為正常）。",
            deviationPct: null,
        };
    }
    if (freshness.stale) {
        return {
            ...base,
            level: "未知",
            reason: `這項量測已過期（距今約 ${freshness.ageHours?.toFixed(1)} 小時），不顯示為目前狀態；數值是最後一次量測。`,
            deviationPct: baseline.value != null && baseline.value > 0 && baseline.n >= MIN_BASELINE_SAMPLES
                ? pct(value, baseline.value)
                : null,
        };
    }
    if (!validThreshold(thresholdPct)) {
        return { ...base, level: "未知", reason: "判定門檻無效，無法分類。", deviationPct: null };
    }
    if (baseline.value == null || baseline.n < MIN_BASELINE_SAMPLES) {
        return {
            ...base,
            level: "未知",
            reason: `個人基準線有效樣本不足（n=${baseline.n}，需至少 ${MIN_BASELINE_SAMPLES} 個已確認完整日），不分類。`,
            deviationPct: null,
        };
    }
    if (!(baseline.value > 0) || !Number.isFinite(baseline.value)) {
        return {
            ...base,
            level: "未知",
            reason: "個人基準線為零或無效，無法計算偏離百分比，不分類。",
            deviationPct: null,
        };
    }
    const dev = roundForComparison(pct(value, baseline.value));
    if (!Number.isFinite(dev)) {
        return { ...base, level: "未知", reason: "偏離計算結果無效，不分類。", deviationPct: null };
    }
    const level = dev > thresholdPct ? "偏高" : dev < -thresholdPct ? "偏低" : "正常";
    const severe = (field === "hrvMs" && dev <= -SEVERE_DEVIATION_MULTIPLIER * thresholdPct) ||
        (field === "restingHr" && dev >= SEVERE_DEVIATION_MULTIPLIER * thresholdPct);
    return {
        ...base,
        level,
        severe,
        reason: `今日 ${value} ${unit}，28 日基準線 ${round1(baseline.value)} ${unit}（n=${baseline.n} 個已確認完整日），偏離 ${fmtPct(dev)}，門檻 ±${thresholdPct}%。`,
        deviationPct: dev,
    };
}
/** Synthetic scenario overrides — synthetic mode only, never real mode. */
function applyScenario(series, scenario, todayDate, yesterdayDate) {
    const days = series.map((d) => ({
        ...d,
        measuredAt: d.measuredAt ? { ...d.measuredAt } : undefined,
        syncedAt: d.syncedAt ? { ...d.syncedAt } : undefined,
    }));
    const today = days.find((d) => d.date === todayDate);
    const yesterday = days.find((d) => d.date === yesterdayDate);
    if (!today)
        return days;
    switch (scenario) {
        case "poor-recovery":
            today.sleepHours = 5.4;
            today.sleepEfficiency = 81;
            today.hrvMs = 34;
            today.restingHr = 71;
            break;
        case "missing":
            today.sleepHours = null;
            today.sleepEfficiency = null;
            today.hrvMs = null;
            today.restingHr = null;
            break;
        case "partial-stale":
            // HRV is yesterday morning's measurement; sleep/RHR are fresh today.
            today.measuredAt = { ...today.measuredAt, hrvMs: `${yesterdayDate}T05:40:00+08:00` };
            today.syncedAt = { ...today.syncedAt, hrvMs: `${yesterdayDate}T05:50:00+08:00` };
            break;
        case "stale": {
            const old = `${yesterdayDate}T05:40:00+08:00`;
            const oldSync = `${yesterdayDate}T05:50:00+08:00`;
            today.measuredAt = { sleepHours: old, hrvMs: old, restingHr: old };
            today.syncedAt = { sleepHours: oldSync, hrvMs: oldSync, restingHr: oldSync };
            break;
        }
        case "exercise":
            if (yesterday) {
                yesterday.steps = 11200;
                yesterday.activeKcal = 760;
                yesterday.exerciseMinutes = 52;
                yesterday.exerciseAvgHr = 138;
                yesterday.exercisePeakHr = 154;
            }
            today.exerciseMinutes = 45;
            today.exerciseAvgHr = 141;
            today.exercisePeakHr = 156;
            break;
        case "normal":
            break;
    }
    return days;
}
const EMPTY_DAY = (date, mode) => ({
    date,
    mode,
    sleepHours: null,
    sleepEfficiency: null,
    hrvMs: null,
    restingHr: null,
    steps: null,
    activeKcal: null,
    exerciseMinutes: null,
    exerciseAvgHr: null,
    exercisePeakHr: null,
    dietKcal: null,
    weightKg: null,
    dayComplete: false,
    unconfirmedComplete: true,
});
export function assessToday(series, scenario, thresholds, now, options = {}) {
    const mode = options.mode ?? "synthetic";
    // Unified Data Validation Layer first: mode isolation, strict
    // dates/timestamps, completeness confirmation and (date, source)
    // deduplication happen here for every caller. Re-importing the same
    // records therefore never changes the assessment. The synthetic demo
    // path defaults to the generator import path; real mode never
    // defaults its import path, source allowlist or assessedAt — missing
    // any of them rejects the batch and judges everything 未知.
    const validNow = isValidInstant(now);
    const importPath = options.importPath ?? (mode === "synthetic" ? "synthetic-generator" : undefined);
    // Shared standardized snapshot (v0.1.5): when the caller supplies
    // one, consume its per-field selection verbatim — panel, weekly
    // and trends then provably use the same data. A snapshot whose
    // mode/assessedAt does not match this assessment is rejected
    // (everything 未知) rather than silently re-selected.
    const supplied = options.dataset;
    const datasetMatches = supplied !== undefined &&
        supplied.mode === mode &&
        validNow &&
        supplied.assessedAt === now.toISOString() &&
        supplied.rulesVersion === RULES_VERSION;
    let dataset = supplied && datasetMatches
        ? supplied
        : buildStandardizedDataset(supplied ? [] : series, {
            mode,
            assessedAt: validNow ? now : undefined,
            importPath,
            trustedSources: options.trustedSources,
            sourcePriority: options.sourcePriority,
        });
    if (supplied && !datasetMatches) {
        dataset.issues.push({
            code: "dataset-mismatch",
            severity: "error",
            message: "共用標準化快照的 mode／assessedAt／rulesVersion 與本次評估不符，拒絕使用該快照並判未知；不自行重新選取資料。",
        });
        dataset.stats.issueCounts = issueCounts(dataset.issues);
    }
    const validation = {
        issues: dataset.issues,
        stats: dataset.stats,
        analysisDays: dataset.analysisDays,
    };
    // Today/yesterday are Asia/Taipei calendar dates derived from the
    // assessment instant — never the last two array elements. A series that
    // ends before today therefore yields missing/stale, not fresh, verdicts.
    const todayDate = validNow ? taipeiDateStr(now) : "";
    const yesterdayDate = validNow ? addDaysStr(todayDate, -1) : "";
    const effectiveScenario = mode === "synthetic" ? scenario : "normal";
    if (mode === "real" && scenario !== "normal") {
        validation.issues.push({
            code: "scenario-ignored-real-mode",
            severity: "warning",
            message: `真實模式不套用合成情境覆寫（${scenario}），已忽略。`,
        });
        validation.stats.issueCounts = issueCounts(validation.issues);
    }
    const days = mode === "synthetic"
        ? applyScenario(validation.analysisDays, effectiveScenario, todayDate, yesterdayDate)
        : validation.analysisDays;
    if (effectiveScenario !== "normal") {
        // Synthetic scenario overrides are part of the shared snapshot so
        // the weekly report shows the same selected data as the panel.
        dataset = { ...dataset, days, analysisDays: days };
    }
    const byDate = new Map(days.map((d) => [d.date, d]));
    const today = byDate.get(todayDate) ?? EMPTY_DAY(todayDate, mode);
    const yesterday = byDate.get(yesterdayDate) ?? EMPTY_DAY(yesterdayDate, mode);
    // Baselines are complete-day statistics: only explicitly confirmed
    // complete days in the window contribute samples.
    const baselineWindowBefore = (endExclusive, count) => days.filter((d) => d.dayComplete === true &&
        d.date < endExclusive &&
        d.date >= addDaysStr(endExclusive, -count));
    const baselineWindow = baselineWindowBefore(todayDate, 28);
    const freshness = {
        hrv: freshnessFor("hrvMs", today, now, thresholds.staleHours),
        restingHr: freshnessFor("restingHr", today, now, thresholds.staleHours),
        sleep: freshnessFor("sleepHours", today, now, thresholds.staleHours),
        load: freshnessFor("activeKcal", yesterday, now, 
        // Load describes yesterday's complete day; it only goes stale when
        // the assessment is more than ~2 days after that day ended.
        48),
    };
    // Baselines obey the same per-field usability rule as every other
    // statistic: a historical value with a missing/invalid/future/
    // mismatched timestamp never enters the baseline.
    const baselineOf = (field, window) => median(window.map((d) => usableFieldValue(d, field, now)));
    const hrv = classifyDeviation("hrvMs", validOrNull("hrvMs", today.hrvMs), baselineOf("hrvMs", baselineWindow), thresholds.hrvDeviationPct, "ms", freshness.hrv);
    const restingHr = classifyDeviation("restingHr", validOrNull("restingHr", today.restingHr), baselineOf("restingHr", baselineWindow), thresholds.rhrDeviationPct, "bpm", freshness.restingHr);
    // Sleep level uses an absolute threshold, so it does not need a baseline;
    // the baseline deviation is only reported with enough valid samples.
    const sleepBase = baselineOf("sleepHours", baselineWindow);
    const sleepValue = validOrNull("sleepHours", today.sleepHours);
    const sleepDeviation = sleepValue != null &&
        sleepBase.value != null &&
        sleepBase.value > 0 &&
        sleepBase.n >= MIN_BASELINE_SAMPLES
        ? roundForComparison(pct(sleepValue, sleepBase.value))
        : null;
    const sleep = freshness.sleep.status === "invalid"
        ? {
            level: "未知",
            reason: "睡眠數值無效（非數字、非有限值或超出 0–24 小時），不參與判定，也不視為正常。",
            baseline: sleepBase.value,
            baselineN: sleepBase.n,
            deviationPct: null,
            freshness: freshness.sleep,
        }
        : isTimestampProblem(freshness.sleep.status)
            ? {
                level: "未知",
                reason: timestampUnknownReason("sleepHours", freshness.sleep),
                baseline: sleepBase.value,
                baselineN: sleepBase.n,
                deviationPct: null,
                freshness: freshness.sleep,
            }
            : freshness.sleep.status === "missing" || sleepValue == null
                ? {
                    level: "未知",
                    reason: "昨晚沒有睡眠紀錄（缺失不以 0 小時計算，也不視為正常）。",
                    baseline: sleepBase.value,
                    baselineN: sleepBase.n,
                    deviationPct: null,
                    freshness: freshness.sleep,
                }
                : freshness.sleep.stale
                    ? {
                        level: "未知",
                        reason: `睡眠資料已過期（距今約 ${freshness.sleep.ageHours?.toFixed(1)} 小時），不顯示為昨晚狀態。`,
                        baseline: sleepBase.value,
                        baselineN: sleepBase.n,
                        deviationPct: sleepDeviation,
                        freshness: freshness.sleep,
                    }
                    : !validThreshold(thresholds.sleepLowHours)
                        ? {
                            level: "未知",
                            reason: "睡眠判定門檻無效，無法分類。",
                            baseline: sleepBase.value,
                            baselineN: sleepBase.n,
                            deviationPct: null,
                            freshness: freshness.sleep,
                        }
                        : {
                            level: roundForComparison(sleepValue) < thresholds.sleepLowHours
                                ? "偏低"
                                : roundForComparison(sleepValue) > SLEEP_HIGH_HOURS
                                    ? "偏高"
                                    : "正常",
                            severe: roundForComparison(sleepValue) < SEVERE_SLEEP_HOURS,
                            reason: `昨晚 ${sleepValue} 小時（效率 ${usableFieldValue(today, "sleepEfficiency", now) ?? "未知"}%），` +
                                (sleepDeviation != null && sleepBase.value != null
                                    ? `28 日基準線 ${round1(sleepBase.value)} 小時（n=${sleepBase.n} 個已確認完整日），偏離 ${fmtPct(sleepDeviation)}，`
                                    : `基準線有效樣本不足（n=${sleepBase.n}），不報偏離，`) +
                                `偏低門檻 ${thresholds.sleepLowHours} 小時。`,
                            baseline: sleepBase.value,
                            baselineN: sleepBase.n,
                            deviationPct: sleepDeviation,
                            freshness: freshness.sleep,
                        };
    // Recovery: adverse signals among HRV-low / RHR-high / sleep-low.
    // A single clearly adverse (severe) signal raises a priority alert and
    // judges 偏低 on its own — other normal signals cannot cancel it, and
    // the first action is verifying the measurement, not prescribing
    // exercise minutes from one reading. 正常 requires all three signals
    // valid and fresh — any missing, invalid, stale or timestamp-problem
    // signal makes recovery 未知 unless two adverse signals already
    // establish 偏低. Exercise HR is never a recovery signal.
    const signalRows = [
        { label: "HRV", classification: hrv, adverse: hrv.level === "偏低" },
        { label: "靜息心率", classification: restingHr, adverse: restingHr.level === "偏高" },
        { label: "睡眠", classification: sleep, adverse: sleep.level === "偏低" },
    ];
    const adverse = signalRows.filter((s) => s.adverse).map((s) => `${s.label}不利`);
    const severeRows = signalRows.filter((s) => s.adverse && s.classification.severe);
    const severeSignals = severeRows.map((s) => s.label);
    const priorityAlerts = severeRows.map((s) => `優先提示：有項指標明顯異常——${s.label}（${s.classification.reason}）請先核對量測（佩戴、量測時間與數值是否正確）；其他指標正常不抵銷此訊號，核對前不增加運動負荷，也不依單次讀數指定運動分鐘數。`);
    const unknownSignals = signalRows.filter((s) => s.classification.level === "未知");
    const validSignals = 3 - unknownSignals.length;
    const signalMeasuredTimes = [freshness.hrv, freshness.restingHr, freshness.sleep]
        .filter((f) => f.status === "fresh" || f.status === "stale")
        .map((f) => f.measuredAt)
        .filter((d) => d != null);
    const recoveryMeasuredAt = signalMeasuredTimes.length
        ? new Date(Math.max(...signalMeasuredTimes.map((d) => d.getTime())))
        : null;
    const recoveryFreshness = {
        status: unknownSignals.length > 0
            ? (unknownSignals[0]?.classification.freshness.status ?? "missing")
            : "fresh",
        measuredAt: recoveryMeasuredAt,
        syncedAt: null,
        assessedAt: now,
        ageHours: recoveryMeasuredAt
            ? (now.getTime() - recoveryMeasuredAt.getTime()) / 3_600_000
            : null,
        syncAgeHours: null,
        stale: unknownSignals.some((s) => s.classification.freshness.stale),
        timestampIssue: unknownSignals.find((s) => s.classification.freshness.timestampIssue)?.classification
            .freshness.timestampIssue ?? null,
    };
    const recovery = severeRows.length >= 1 && adverse.length < 2
        ? {
            level: "偏低",
            severe: true,
            reason: `單項明顯異常優先提示：${severeSignals.join("、")}已達明顯異常門檻，請先核對量測；即使其他訊號正常也不抵銷，判定恢復不足` +
                (unknownSignals.length
                    ? `；另有 ${unknownSignals.map((s) => s.label).join("、")}未知。`
                    : "。"),
            baseline: null,
            baselineN: validSignals,
            deviationPct: null,
            freshness: recoveryFreshness,
        }
        : adverse.length >= 2
            ? {
                level: "偏低",
                reason: `三項恢復訊號中 ${adverse.length} 項不利（${adverse.join("、")}），判定恢復不足` +
                    (unknownSignals.length
                        ? `；另有 ${unknownSignals.map((s) => s.label).join("、")}未知，不影響已成立的判定。`
                        : "。"),
                baseline: null,
                baselineN: validSignals,
                deviationPct: null,
                freshness: recoveryFreshness,
            }
            : unknownSignals.length >= 1
                ? {
                    level: "未知",
                    reason: adverse.length === 1
                        ? `一項訊號不利（${adverse[0]}），但${unknownSignals.map((s) => s.label).join("、")}缺失／無效／過期／時間戳異常，無法排除第二項不利，不標示為正常，恢復判未知。`
                        : `${unknownSignals.map((s) => s.label).join("、")}缺失／無效／過期／時間戳異常，證據不完整；缺失不視為正常，恢復判未知。`,
                    baseline: null,
                    baselineN: validSignals,
                    deviationPct: null,
                    freshness: recoveryFreshness,
                }
                : {
                    level: "正常",
                    reason: adverse.length === 1
                        ? `三項訊號皆有效，僅一項不利（${adverse[0]}），其餘在基準線範圍內，判定正常但留意。`
                        : "HRV、靜息心率、睡眠皆有效且在個人基準線範圍內。",
                    baseline: null,
                    baselineN: validSignals,
                    deviationPct: null,
                    freshness: recoveryFreshness,
                };
    // Load: yesterday's confirmed-complete-day active kcal vs its baseline.
    // The ratio uses active kcal only — steps/exercise minutes are context,
    // and exercise heart rate never enters the ratio or the recovery verdict.
    const loadBase = baselineOf("activeKcal", baselineWindowBefore(yesterdayDate, 28));
    const yesterdayKcal = validOrNull("activeKcal", yesterday.activeKcal);
    const load = freshness.load.status === "invalid"
        ? {
            level: "未知",
            reason: "昨日活動熱量無效（非數字、非有限值或超出合理範圍），無法判定生理負荷。",
            baseline: loadBase.value,
            baselineN: loadBase.n,
            deviationPct: null,
            freshness: freshness.load,
        }
        : isTimestampProblem(freshness.load.status)
            ? {
                level: "未知",
                reason: `昨日活動資料${freshness.load.timestampIssue ?? "時間戳異常"}，無法判定生理負荷，也不視為正常。`,
                baseline: loadBase.value,
                baselineN: loadBase.n,
                deviationPct: null,
                freshness: freshness.load,
            }
            : freshness.load.status === "missing" || yesterdayKcal == null
                ? {
                    level: "未知",
                    reason: "昨日活動資料缺失，無法判定生理負荷（缺失不視為正常）。",
                    baseline: loadBase.value,
                    baselineN: loadBase.n,
                    deviationPct: null,
                    freshness: freshness.load,
                }
                : yesterday.dayComplete !== true
                    ? {
                        level: "未知",
                        reason: yesterday.unconfirmedComplete
                            ? "昨日完整性未確認（dayComplete 缺失或非 true），不納入完整日統計，生理負荷判未知。"
                            : "昨日資料為未完結的部分日，不與全日基準線比較，生理負荷判未知。",
                        baseline: loadBase.value,
                        baselineN: loadBase.n,
                        deviationPct: null,
                        freshness: freshness.load,
                    }
                    : freshness.load.stale
                        ? {
                            level: "未知",
                            reason: "昨日活動資料已過期（評估時間距量測超過 48 小時），不顯示為目前負荷。",
                            baseline: loadBase.value,
                            baselineN: loadBase.n,
                            deviationPct: null,
                            freshness: freshness.load,
                        }
                        : loadBase.value == null || loadBase.n < MIN_BASELINE_SAMPLES
                            ? {
                                level: "未知",
                                reason: `活動負荷基準線有效樣本不足（n=${loadBase.n}，需至少 ${MIN_BASELINE_SAMPLES} 個已確認完整日），不分類。`,
                                baseline: loadBase.value,
                                baselineN: loadBase.n,
                                deviationPct: null,
                                freshness: freshness.load,
                            }
                            : !(loadBase.value > 0) || !Number.isFinite(loadBase.value)
                                ? {
                                    level: "未知",
                                    reason: "活動負荷基準線為零或無效，無法計算比值，不分類。",
                                    baseline: loadBase.value,
                                    baselineN: loadBase.n,
                                    deviationPct: null,
                                    freshness: freshness.load,
                                }
                                : !validThreshold(thresholds.loadHighRatio)
                                    ? {
                                        level: "未知",
                                        reason: "負荷判定門檻無效，無法分類。",
                                        baseline: loadBase.value,
                                        baselineN: loadBase.n,
                                        deviationPct: null,
                                        freshness: freshness.load,
                                    }
                                    : (() => {
                                        const ratio = roundForComparison(yesterdayKcal / loadBase.value);
                                        if (!Number.isFinite(ratio)) {
                                            return {
                                                level: "未知",
                                                reason: "負荷比值計算結果無效，不分類。",
                                                baseline: loadBase.value,
                                                baselineN: loadBase.n,
                                                deviationPct: null,
                                                freshness: freshness.load,
                                            };
                                        }
                                        return {
                                            level: (ratio > thresholds.loadHighRatio
                                                ? "偏高"
                                                : ratio < LOAD_LOW_RATIO
                                                    ? "偏低"
                                                    : "正常"),
                                            reason: `昨日完整日活動熱量 ${yesterdayKcal} kcal，28 日基準線 ${Math.round(loadBase.value)} kcal（n=${loadBase.n} 個已確認完整日），` +
                                                `比值 ${ratio.toFixed(2)}，偏高門檻 ${thresholds.loadHighRatio}、偏低門檻 ${LOAD_LOW_RATIO}。` +
                                                `比值僅以活動熱量計算；步數 ${usableFieldValue(yesterday, "steps", now) ?? "未知"}、運動 ${usableFieldValue(yesterday, "exerciseMinutes", now) ?? "未知"} 分鐘僅為背景，運動心率不參與比值、也不作壓力訊號。`,
                                            baseline: loadBase.value,
                                            baselineN: loadBase.n,
                                            deviationPct: roundForComparison((ratio - 1) * 100),
                                            freshness: freshness.load,
                                        };
                                    })();
    // ----- data quality (separate from health status) -----
    const todayFields = ["sleepHours", "hrvMs", "restingHr", "steps", "dietKcal"];
    const missingFields = todayFields
        .filter((f) => today[f] == null && !today.invalidFields?.includes(f))
        .map((f) => fieldLabel(f));
    const invalidFields = (today.invalidFields ?? []).map((f) => fieldLabel(f));
    const byStatus = (status) => [
        ...signalRows
            .filter((s) => s.classification.freshness.status === status)
            .map((s) => s.label),
        ...(freshness.load.status === status ? ["昨日活動負荷"] : []),
    ];
    const staleFields = byStatus("stale");
    const futureFields = byStatus("future");
    const clockSkewFields = byStatus("clock-skew");
    const missingTimestampFields = byStatus("missing-timestamp");
    const invalidTimestampFields = byStatus("invalid-time");
    if (freshness.load.status === "missing" && !missingFields.includes("昨日活動負荷")) {
        missingFields.push("昨日活動負荷");
    }
    if (freshness.load.status === "invalid" && !invalidFields.includes("昨日活動負荷")) {
        invalidFields.push("昨日活動負荷");
    }
    // Coverage denominator is the 7 Taipei calendar days ending today
    // (present/35), identical to the weekly report — missing dates are
    // gaps in the denominator, never silently dropped (v0.1.5 P1).
    // "Recent 7 calendar days" (coverage) stays distinct from "recent
    // 7 confirmed-complete days" (trend windows).
    const last7 = validNow
        ? Array.from({ length: 7 }, (_, i) => {
            const date = addDaysStr(todayDate, i - 6);
            return byDate.get(date) ?? EMPTY_DAY(date, mode);
        })
        : [];
    const completeness7d = completeness(last7, now);
    const completenessToday = completeness([today], now);
    const timestampProblemCount = futureFields.length +
        clockSkewFields.length +
        missingTimestampFields.length +
        invalidTimestampFields.length;
    const qualityLevel = timestampProblemCount > 0
        ? "含時間戳異常"
        : staleFields.length > 0
            ? "含過期資料"
            : validSignals === 3 && invalidFields.length === 0
                ? "完整"
                : validSignals <= 1
                    ? "嚴重缺失"
                    : "部分缺失";
    const dataQuality = {
        level: qualityLevel,
        completeness7d,
        completenessToday,
        fieldCoverage7d: fieldCoverage(last7, now),
        missingFields,
        invalidFields,
        staleFields,
        futureFields,
        clockSkewFields,
        missingTimestampFields,
        invalidTimestampFields,
        validRecoverySignals: validSignals,
        summary: `資料品質「${qualityLevel}」（以恢復訊號計）：恢復訊號 ${validSignals}/3 有效` +
            (missingFields.length
                ? `；今日缺失 ${missingFields.join("、")}${missingFields.every((f) => f === "飲食估算") ? "（尚未記錄，屬預期缺失）" : ""}`
                : "") +
            (invalidFields.length ? `；無效 ${invalidFields.join("、")}` : "") +
            (staleFields.length ? `；過期 ${staleFields.join("、")}` : "") +
            (futureFields.length ? `；未來時間戳 ${futureFields.join("、")}` : "") +
            (clockSkewFields.length ? `；時鐘偏差 ${clockSkewFields.join("、")}` : "") +
            (missingTimestampFields.length ? `；缺量測時間戳 ${missingTimestampFields.join("、")}` : "") +
            (invalidTimestampFields.length ? `；無效時間戳 ${invalidTimestampFields.join("、")}` : "") +
            (validation.stats.duplicatesRemoved > 0
                ? `；重複匯入已去重 ${validation.stats.duplicatesRemoved} 筆`
                : "") +
            (validation.stats.rejectedRecords > 0
                ? `；拒絕 ${validation.stats.rejectedRecords} 筆不合法／跨模式紀錄`
                : "") +
            `；近 7 個日曆日欄位完整度 ${Math.round(completeness7d * 100)}%（分母 35，與週報一致；趨勢另用近 7 個已確認完整日）。資料品質與健康狀態分開呈現，缺失不視為正常。`,
    };
    const stale = staleFields.length > 0;
    const measuredAt = recoveryMeasuredAt;
    const ageHours = measuredAt ? (now.getTime() - measuredAt.getTime()) / 3_600_000 : null;
    const canSuggestIncreaseLoad = recovery.level === "正常" &&
        adverse.length === 0 &&
        severeRows.length === 0 &&
        load.level !== "偏高" &&
        load.level !== "未知";
    const suggestion = severeRows.length >= 1
        ? `優先提示：有項指標明顯異常（${severeSignals.join("、")}），請先核對量測（佩戴、量測時間與數值是否正確）；核對前不增加運動負荷，也不依單次讀數指定運動分鐘數。若身體不適請休息，異常持續請就醫評估；其他指標正常不抵銷此訊號。`
        : recovery.level === "偏低"
            ? "恢復不足：先核對量測；今天不增加運動負荷，維持或降低原定強度、提早就寢，明早再看 HRV 與靜息心率。"
            : recovery.level === "未知"
                ? timestampProblemCount > 0 || stale
                    ? "部分量測過期或時間戳異常（缺失／無效／未來／時鐘偏差）：先同步裝置並核對時間戳再判讀，今天維持原定計畫即可，不因未知狀態增加運動負荷。"
                    : "資料不足以判定恢復：維持原定計畫，不因缺失資料增加運動負荷；確認手錶昨晚有佩戴。"
                : adverse.length === 1
                    ? `一項訊號不利（${adverse[0]}）：維持原定散步、不延長、不增加運動負荷，留意明早訊號。`
                    : load.level === "偏高"
                        ? "昨日負荷偏高但恢復正常：今天維持散步、不額外加量，補水與蛋白質。"
                        : load.level === "未知"
                            ? "昨日負荷資料不足：維持原定散步，不主動增加運動負荷。"
                            : "恢復正常且無不利訊號：照原定計畫晚餐後散步 15–20 分鐘，可視感受延長。";
    return {
        scenario: effectiveScenario,
        mode,
        importPath: importPath ?? null,
        trustedSources: mode === "real" ? [...(options.trustedSources ?? [])] : [],
        today,
        yesterday,
        measuredAt,
        ageHours,
        assessedAt: now,
        timeZone: PHMS_TIME_ZONE,
        todayDate,
        yesterdayDate,
        priorityAlerts,
        severeSignals,
        canSuggestIncreaseLoad,
        stale,
        freshness,
        recovery,
        load,
        hrv,
        restingHr,
        sleep,
        dataQuality,
        validation: { issues: validation.issues, stats: validation.stats },
        dataset,
        sourcePriority: [...dataset.sourcePriority],
        completeness7d,
        completenessToday,
        suggestion,
    };
}
function summarizeSlice(slice, days, offsetDays, partialDaysExcluded, validation, mode, assessedAt) {
    // Trends obey the same per-field usability rule: invalid or
    // bad-timestamp values never enter a median or a sample count.
    const med = (field) => median(slice.map((d) => usableFieldValue(d, field, assessedAt)));
    const sleep = med("sleepHours");
    const hrv = med("hrvMs");
    const restingHr = med("restingHr");
    const steps = med("steps");
    const activeKcal = med("activeKcal");
    const dietKcal = med("dietKcal");
    const weightKg = med("weightKg");
    const exercise = slice
        .map((d) => usableFieldValue(d, "exerciseMinutes", assessedAt))
        .filter((v) => v != null);
    return {
        mode,
        days,
        completeDays: slice.length,
        partialDaysExcluded,
        offsetDays,
        startDate: slice[0]?.date ?? null,
        endDate: slice[slice.length - 1]?.date ?? null,
        sleep: sleep.value,
        hrv: hrv.value,
        restingHr: restingHr.value,
        steps: steps.value,
        activeKcal: activeKcal.value,
        dietKcal: dietKcal.value,
        weightKg: weightKg.value,
        exerciseMinutesPerDay: exercise.length
            ? exercise.reduce((a, b) => a + b, 0) / exercise.length
            : null,
        sampleCounts: {
            sleepHours: sleep.n,
            hrvMs: hrv.n,
            restingHr: restingHr.n,
            steps: steps.n,
            activeKcal: activeKcal.n,
            dietKcal: dietKcal.n,
            weightKg: weightKg.n,
            exerciseMinutes: exercise.length,
        },
        completeness: completeness(slice, assessedAt),
        validation,
    };
}
function validatedAnalysisDays(series, options) {
    const mode = options.mode ?? "synthetic";
    if (options.dataset) {
        const ds = options.dataset;
        const matches = ds.mode === mode &&
            isValidInstant(options.assessedAt) &&
            ds.assessedAt === options.assessedAt.toISOString() &&
            ds.rulesVersion === RULES_VERSION;
        if (matches) {
            return {
                mode: ds.mode,
                days: ds.days,
                analysisDays: ds.analysisDays,
                issues: ds.issues,
                stats: ds.stats,
                conflicts: ds.conflicts,
            };
        }
        const rejected = validateDailyImport([], {
            mode,
            assessedAt: options.assessedAt,
            importPath: options.importPath ?? (mode === "synthetic" ? "synthetic-generator" : undefined),
            trustedSources: options.trustedSources,
            sourcePriority: options.sourcePriority,
        });
        rejected.issues.push({
            code: "dataset-mismatch",
            severity: "error",
            message: "共用標準化快照與趨勢評估的 mode／assessedAt／rulesVersion 不符，拒絕使用並回傳空彙總；不自行重新選取資料。",
        });
        rejected.stats.issueCounts = issueCounts(rejected.issues);
        return rejected;
    }
    return validateDailyImport(series, {
        mode,
        // assessedAt is required: without a valid evaluation instant the
        // gate rejects the batch and the summary is empty/unknown rather
        // than computed against a default time.
        assessedAt: options.assessedAt,
        importPath: options.importPath ?? (mode === "synthetic" ? "synthetic-generator" : undefined),
        trustedSources: options.trustedSources,
        sourcePriority: options.sourcePriority,
    });
}
/**
 * Summarize the last `days` calendar records ending `offsetDays` before
 * the series end, aggregating ONLY explicitly confirmed complete days
 * (partial/unconfirmed days are counted in partialDaysExcluded, never
 * averaged in). Input passes the Data Validation Layer first, so
 * duplicate imports cannot double-count. Trend comparisons must use
 * non-overlapping windows — see summarizeCompleteDays.
 */
export function summarizeWindow(series, days, offsetDays = 0, options = {}) {
    const validation = validatedAnalysisDays(series, options);
    const all = validation.analysisDays;
    const end = Math.max(0, all.length - offsetDays);
    const window = all.slice(Math.max(0, end - days), end);
    const complete = window.filter((d) => d.dayComplete === true);
    return summarizeSlice(complete, days, offsetDays, window.length - complete.length, validation.stats, validation.mode, options.assessedAt);
}
/**
 * Summarize the most recent `count` confirmed-complete days, skipping
 * `skipComplete` complete days first. Partial/unconfirmed days never
 * enter full-day trend comparisons; per-field valid counts are in
 * sampleCounts. Trend pair: summarizeCompleteDays(series, 7) vs
 * summarizeCompleteDays(series, 28, 7) — non-overlapping complete days.
 */
export function summarizeCompleteDays(series, count, skipComplete = 0, options = {}) {
    const validation = validatedAnalysisDays(series, options);
    const complete = validation.analysisDays.filter((d) => d.dayComplete === true);
    const end = Math.max(0, complete.length - skipComplete);
    const slice = complete.slice(Math.max(0, end - count), end);
    return summarizeSlice(slice, count, skipComplete, validation.analysisDays.length - complete.length, validation.stats, validation.mode, options.assessedAt);
}
// ---------- exports ----------
export function rulesExport(thresholds) {
    return {
        format: "PHMS-RULES",
        version: RULES_VERSION,
        previousVersion: PREVIOUS_RULES_VERSION,
        phase: "Phase 1B core data-processing acceptance (v0.1.6 semantic validation: unit / aggregation period / IANA time zone) + iPhone Shortcuts synthetic on-device test plan (Phase 1A synthetic demo locked at v0.1.3; Apple Health not connected, no real health data)",
        syntheticSeed: SYNTHETIC_SEED,
        computeLocation: "space-frontend (device browser/WebView); no AI call; no server write",
        categories: ["正常", "偏高", "偏低", "未知"],
        thresholdNote: "Thresholds are adjustable engineering assumptions, not clinically validated; not recalibrated on synthetic data.",
        dataValidationLayer: {
            entryPoints: ["validateDailyImport", "validateSampleImport", "validateStandardImport", "validateShortcutPayload", "buildStandardizedDataset"],
            appliesTo: ["assessToday", "summarizeWindow", "summarizeCompleteDays", "phmWeeklyMarkdown"],
            admissionGate: "explicit valid mode, explicit valid assessedAt (no default evaluation time in either mode) and a trusted import path matching the mode are required before any record is read; real mode additionally requires a non-empty source allowlist. Missing any of them rejects the whole batch",
            trustedImportPath: "synthetic data only via synthetic-generator, real data only via trusted-real-import with allowlisted sources; a record's self-declared mode/source is never sufficient, and records missing explicit mode/source are rejected (no defaults)",
            perFieldUsability: "one rule gates baselines, trends, today status, weekly report and coverage alike: a field value counts only when the value is valid AND its measuredAt is present, strictly parsable, not ahead of assessedAt, consistent with syncedAt, and belongs to the record's calendar day (±1 day). Invalid historical measurements cannot influence any statistic",
            qualityPreservation: "unconfirmedComplete, invalidFields and qualityFlags (judgement reasons) survive normalization and re-import; re-importing normalized output is byte-identical and loses no quality information",
            modeIsolation: "synthetic and real records never mix: other-mode records, the reserved phms-synthetic source in real mode, and non-synthetic sources in synthetic mode are rejected; synthetic scenario overrides never apply in real mode; weekly labelling follows the assessment mode everywhere",
            noDefaults: "missing timestamps judge 未知 (missing-timestamp) and missing values stay null (exerciseMinutes included); no synthetic 07:12 or 0 is ever substituted, in either mode",
            strictParsing: "dates and timestamps are parsed strictly: 2026-02-30, hour 24, leap seconds, date-only and offset-less datetimes are invalid, never normalized",
            completeness: "only dayComplete === true (and the day has ended) counts as a confirmed complete day; missing/false/non-boolean is unconfirmed and excluded from baselines, load and trend windows",
            deduplication: "timestamps are canonicalized to UTC instants before deduplication, so equivalent representations (+08:00 vs Z) of the same sample/record deduplicate instead of double-counting; daily records by (date, source), raw samples by (source, sample id) or composite (source, field, canonical measuredAt, value, unit); deterministic order-independent conflict resolution; re-import is idempotent",
            perFieldSelection: "selection is per field, not per whole record: usability and confirmed completeness are judged before source priority, so an invalid or unconfirmed copy can never replace a usable confirmed value (even from a higher-priority source); source priority only breaks ties among equally usable candidates. Merged completeness is confirmed only when every selected usable field came from a confirmed-complete record",
            conflictTraceability: "every differing candidate set leaves a structured ConflictRecord (deterministic id, candidates with usable/completeness/outcome, selected source/value, reason) embedded in the standardized record and in fieldProvenance selectionReason; re-importing the standardized dataset preserves each conflict exactly once, statistics unchanged, never accumulating the same conflict",
            sharedSnapshot: "panel, weekly report and trend windows consume ONE standardized dataset snapshot (same per-field selection, source policy, rules version, assessedAt); a mismatched snapshot is rejected as unknown instead of silently re-selecting. Coverage denominator is the 7 Taipei calendar days (present/35) in panel and weekly alike; recent-7-calendar-days coverage and recent-7-confirmed-complete-days trends are labelled separately",
            multiSource: "one date from several sources merges per field deterministically; all sources remain in days, contributors in sources, per-field provenance and conflicts in the standardized record",
            futureDates: "daily records dated after the assessment day (Asia/Taipei) are rejected",
            weeklyCalendarWindow: "the weekly report covers the 7 Taipei calendar days ending today; missing dates remain visible as gaps and coverage denominator stays 7 (35 field-days), identical to the panel",
            semanticValidation: "formally well-formed input is not enough (v0.1.6): every field declares a canonical unit (same-unit aliases only, no silent conversion — HRV seconds, sleep minutes, energy kJ, weight lb and efficiency fraction are rejected), an aggregation category (calendar-day total / sleep session / point summary / exercise session) and Asia/Taipei calendar attribution. A calendar-day total claiming a complete day must aggregate exactly [date 00:00, next date 00:00) Taipei; a 00:00-01:00 subtotal never poses as a full day. The declared timeZone must be a real IANA zone and Asia/Taipei; a nonexistent zone is invalid-timezone and another real zone is unsupported-timezone, never silently reinterpreted. The same checks run at the standard interface, sample import, shortcut payload and on provenance re-imported through the daily import, and usableFieldValue/freshness re-check aggregate semantics before any statistic consumes a value",
            fieldSemantics: FIELD_SEMANTICS,
        },
        standardInterface: {
            version: STANDARD_INTERFACE_VERSION,
            kinds: {
                sample: "individual measurement with its own measuredAt; attributed to its Asia/Taipei calendar day",
                dailyAggregate: "value aggregated over periodStart/periodEnd/timeZone with an explicit legal unit per field; period end is an aggregation boundary, never a measurement time. Period semantics are per field category (calendar-day totals must start at Taipei midnight and cover the full day to claim completeness; sleep sessions end on the wake date and cannot be shorter than the sleep duration; point summaries and exercise sessions must fall inside their attribution window). timeZone must be a real IANA zone and Asia/Taipei. A confirmed-complete past-day aggregate is usable for confirmed-day statistics and load availability, but a date-only aggregate never poses as a fresh today signal",
                manualEntry: "user-typed value with enteredAt (entry time, never measurement time); usable only with an explicit measuredAt",
            },
            shortcutMvp: {
                format: "PHMS-SHORTCUT",
                version: SHORTCUT_PAYLOAD_VERSION,
                fields: SHORTCUT_FIELDS,
                flow: "manual run on iPhone -> preview on phone (Quick Look/Show Result) -> user confirms -> only then send; previewConfirmed !== true is rejected; no automation trigger, no automatic upload, no network action in the MVP",
                syntheticFirst: "output format is validated with a fixed synthetic payload before any real data; on-device capability is unverified until the user tests it",
                syntheticDeviceTest: "track B test plan: no installable signed shortcut can be produced here, so the user builds a 4-action shortcut (Text preview -> Show Alert with cancel -> Text JSON -> Share) with fixed synthetic data and no Apple Health action, no automatic upload and no automation; cancelling the preview stops the shortcut before any sharing; confirming shares the synthetic summary manually for in-page import and panel presentation. Real-data shortcut capability remains unverified",
            },
        },
        baseline: {
            windowDays: 28,
            statistic: "median of usable values (valid value + valid non-future timestamp) on confirmed complete days",
            excludesToday: true,
            minSamples: MIN_BASELINE_SAMPLES,
            zeroOrInvalidBaseline: "classify 未知, deviation null (never Infinity)",
        },
        thresholds,
        timeZone: PHMS_TIME_ZONE,
        hardcodedConstants: {
            sleepHighHours: SLEEP_HIGH_HOURS,
            loadLowRatio: LOAD_LOW_RATIO,
            minBaselineSamples: MIN_BASELINE_SAMPLES,
            severeSleepHours: SEVERE_SLEEP_HOURS,
            severeDeviationMultiplier: SEVERE_DEVIATION_MULTIPLIER,
            clockSkewToleranceMinutes: FUTURE_TOLERANCE_MINUTES,
            comparisonDecimals: COMPARISON_DECIMALS,
            syntheticSource: SYNTHETIC_SOURCE,
        },
        timestamps: {
            measuredAt: "source measurement time per field (required for freshness; missing -> 未知)",
            syncedAt: "when the value reached this system, distinct from measuredAt",
            assessedAt: "when the assessment ran",
            invalid: "unparsable/nonexistent timestamp -> 未知 (invalid-time), never replaced by a default",
            missing: "no measuredAt -> 未知 (missing-timestamp), never replaced by a default",
            clockSkew: "timestamp ahead of assessedAt within tolerance -> 未知 (clock-skew), explicitly labelled, ageHours null, never clamped to 0, never triggers load increase",
            future: "timestamp ahead beyond tolerance -> 未知 (future), ageHours null, never clamped to 0",
            calendarSelection: "today/yesterday by Asia/Taipei calendar date, never array position",
        },
        validity: {
            rule: "Non-number (numeric strings included), NaN, ±Infinity or out-of-range values are invalid: excluded from statistics, classified 未知, listed in dataQuality.invalidFields.",
            ranges: FIELD_RANGES,
        },
        rules: [
            "HRV / resting HR: deviation from 28-day confirmed-complete-day median baseline beyond thresholdPct → 偏高/偏低; requires baseline n>=7 and baseline > 0",
            "Sleep: below sleepLowHours → 偏低; above 9.5h → 偏高 (absolute threshold; baseline deviation reported only with n>=7)",
            "Recovery: >=2 adverse signals → 偏低; a single clearly adverse (severe) signal → 偏低 with priority alert prompting measurement verification first, never cancelled by normal signals, and no exercise minutes are prescribed from one reading; any missing/invalid/stale/timestamp-problem signal (without 2 adverse or 1 severe) → 未知; 正常 requires all 3 signals valid and fresh",
            "Suggestion never increases load when data is insufficient, any adverse/severe signal is present, timestamps are skewed/future/missing, or load is high/unknown",
            "Load: yesterday confirmed-complete-day active kcal / 28-day median (n>=7, baseline > 0) > loadHighRatio → 偏高; < 0.6 → 偏低; ratio uses active kcal only; unconfirmed-complete yesterday → 未知",
            "Missing data is null and never treated as 0 or as normal; freshness is per metric (each field carries its own measuredAt)",
            "Health status and data quality are reported separately (dataQuality: level, coverage, missing/invalid/stale/future/clock-skew/missing-timestamp fields)",
            "Exercise-context heart rate never enters the load ratio and is never a stress/recovery signal",
            "Today's partial steps are not compared with full-day baselines",
            "Trend comparisons use non-overlapping confirmed complete days (recent 7 vs prior 28); partial/unconfirmed days are shown in daily tables but excluded from full-day trends",
            "Threshold comparisons round deviations/ratios to 6 decimals first (exact boundary = normal for strict >)",
            "Duplicate imports are deduplicated per field and idempotent; input order never changes the result; conflicts stay traceable across re-import without accumulating",
        ],
    };
}
/**
 * Mark partial/unconfirmed vs confirmed-complete days. Completeness is
 * opt-in: a missing dayComplete flag means NOT confirmed and the day is
 * excluded from trends; missing fields are reported separately and only
 * reduce that field's valid-day count.
 */
export function markWeeklyDays(week, todayDate, assessedAt) {
    return week.map((d) => {
        const incompleteFields = COMPLETENESS_FIELDS.filter((f) => usableFieldValue(d, f, assessedAt) == null);
        const isToday = d.date === todayDate;
        const completenessConfirmed = d.dayComplete === true;
        const dayComplete = completenessConfirmed && d.date < todayDate;
        return {
            date: d.date,
            dayComplete,
            completenessConfirmed,
            fieldsComplete: incompleteFields.length === 0,
            incompleteFields: isToday
                ? [...incompleteFields, "當日尚未結束（步數／活動為部分日）"]
                : !completenessConfirmed && d.date < todayDate
                    ? [...incompleteFields, "完整性未確認（dayComplete 缺失或非 true），不納入完整日統計"]
                    : incompleteFields,
            includedInTrend: dayComplete,
        };
    });
}
export function phmWeeklyMarkdown(series, assessment, thresholds, timeZone = PHMS_TIME_ZONE) {
    // ONE shared standardized snapshot (v0.1.5 P1, retained in v0.1.6): the weekly report
    // consumes assessment.dataset verbatim — same per-field selection,
    // source policy, rules version, assessedAt and calendar denominator
    // as the panel — instead of re-validating raw input (which could
    // select different data, e.g. without the source priority). The
    // series argument is retained for call-site compatibility and is
    // only used if an assessment without a dataset is supplied.
    // Mode labelling follows assessment.mode everywhere.
    const synthetic = assessment.mode === "synthetic";
    const dataset = assessment.dataset ??
        buildStandardizedDataset(series, {
            mode: assessment.mode,
            assessedAt: assessment.assessedAt,
            importPath: assessment.importPath ?? undefined,
            trustedSources: assessment.trustedSources,
            sourcePriority: assessment.sourcePriority,
        });
    const validation = { issues: dataset.issues, stats: dataset.stats };
    const sorted = dataset.analysisDays.filter((d) => d.date <= assessment.todayDate);
    // Calendar window: the 7 Taipei calendar days ending today. Missing
    // dates stay visible as gaps (coverage denominator is always 7);
    // the window never silently stretches over older records.
    const byDate = new Map(sorted.map((d) => [d.date, d]));
    const weekDates = isValidDateStr(assessment.todayDate)
        ? Array.from({ length: 7 }, (_, i) => addDaysStr(assessment.todayDate, i - 6))
        : [];
    const week = weekDates.map((date) => byDate.get(date) ?? EMPTY_DAY(date, assessment.mode));
    const gapDates = new Set(weekDates.filter((date) => !byDate.has(date)));
    const first = week[0];
    const last = week[week.length - 1];
    const trendOptions = {
        mode: assessment.mode,
        assessedAt: assessment.assessedAt,
        importPath: assessment.importPath ?? undefined,
        trustedSources: assessment.trustedSources,
        sourcePriority: assessment.sourcePriority,
        dataset,
    };
    const recent7CompleteDays = summarizeCompleteDays(sorted, 7, 0, trendOptions);
    const prior28Days = summarizeCompleteDays(sorted, 28, 7, trendOptions);
    const marks = markWeeklyDays(week, assessment.todayDate, assessment.assessedAt).map((m) => gapDates.has(m.date)
        ? { ...m, incompleteFields: [...m.incompleteFields, "當日無紀錄（日曆缺口）"] }
        : m);
    const coverage = fieldCoverage(week, assessment.assessedAt);
    const fmt = (v, digits = 0) => v == null ? "未知（缺失／無效）" : v.toFixed(digits);
    const usable = (d, f) => usableFieldValue(d, f, assessment.assessedAt);
    const rows = week
        .map((d, i) => {
        const mark = marks[i];
        const flag = mark && !mark.dayComplete ? " †" : "";
        const gap = gapDates.has(d.date) ? "（無紀錄）" : "";
        return `| ${d.date}${flag}${gap} | ${fmt(usable(d, "weightKg"), 1)} | ${fmt(usable(d, "sleepHours"), 1)} | ${fmt(usable(d, "hrvMs"))} | ${fmt(usable(d, "restingHr"))} | ${fmt(usable(d, "steps"))} | ${usable(d, "exerciseMinutes") ?? "未知"} | ${fmt(usable(d, "dietKcal"))} |`;
    })
        .join("\n");
    const coverageText = COMPLETENESS_FIELDS.map((f) => {
        const c = coverage[f];
        return `${fieldLabel(f)} ${c?.present ?? 0}/${c?.total ?? 0}（${Math.round((c?.ratio ?? 0) * 100)}%）`;
    }).join("、");
    const partialText = marks
        .filter((m) => !m.dayComplete)
        .map((m) => `${m.date}（${gapDates.has(m.date) ? "無紀錄日曆缺口" : m.date === assessment.todayDate ? "部分日" : "完整性未確認"}，保留於日表、不計入全日趨勢）`)
        .join("；");
    const fieldGapText = marks
        .filter((m) => m.dayComplete && !m.fieldsComplete)
        .map((m) => `${m.date}（缺 ${m.incompleteFields.join("、")}，僅降低該欄位有效天數）`)
        .join("；");
    const validDays = (w) => COMPLETENESS_FIELDS.map((f) => `${fieldLabel(f)} ${w.sampleCounts[f] ?? 0}`).join("、");
    const modeText = synthetic
        ? "合成資料範例"
        : "真實模式（經可信匯入路徑與 Data Validation Layer 驗證）";
    const disclaimer = synthetic
        ? "> 本文件由 PHMS Phase 1 原型以合成資料產生，僅示範格式；未連接 Apple Health，\n> 不含真實健康資料，未自動傳輸至任何平台。交給 GPT-Fox 前須經使用者確認。"
        : "> 本文件由 PHMS 以真實模式資料產生（經可信匯入路徑與驗證層）；未自動傳輸至任何平台。\n> 交給 GPT-Fox 前須經使用者確認。";
    return `# PHM-WEEKLY v0.1.6（${modeText}）

${disclaimer}
> 合成模式與真實模式完全隔離，本文件模式：${assessment.mode}。

- 週期：${first?.date ?? ""} ～ ${last?.date ?? ""}（最近 7 個日曆日，含無紀錄缺口，時區 ${canonicalIanaTimeZone(timeZone) === PHMS_TIME_ZONE ? PHMS_TIME_ZONE : `${PHMS_TIME_ZONE}（傳入時區標籤「${timeZone}」不合法或非資料集日曆時區，已改標資料集時區）`}，日期為台北日曆日）
- 評估時間 assessedAt：${assessment.assessedAt.toISOString()}（量測 measuredAt／同步 syncedAt 逐欄位另列於 JSON 範例，三者不混用；缺量測時間戳不以預設時間代替）
- 資料驗證：輸入 ${validation.stats.inputRecords} 筆、接受 ${validation.stats.acceptedRecords} 筆（逐欄選取去重後）、重複去除 ${validation.stats.duplicatesRemoved} 筆、選取衝突 ${validation.stats.conflicts} 組（候選與理由隨標準化資料保留，重匯可追溯）、拒絕 ${validation.stats.rejectedRecords} 筆（不合法日期／未來日期／跨模式／不可信路徑或來源）
- 共用標準化快照：面板與本週報共用同一份已驗證選取資料集（${dataset.version}、規則 ${dataset.rulesVersion}、來源政策 ${dataset.sourcePriority.join(" > ") || "未指定"}、評估時間 ${dataset.assessedAt}）；近 7 個日曆日覆蓋率分母 35，與面板一致；趨勢另用近 7 個已確認完整日 vs 前 28 個已確認完整日，兩者分開標示
- 欄位覆蓋率（僅可用值：有效數值＋有效時間戳）：${coverageText}
- 部分日／未確認完整日／無紀錄日：${partialText || "無"}（† 標記）
- 完整日但欄位缺失：${fieldGapText || "無"}
- 資料品質（與健康狀態分開）：${assessment.dataQuality.summary}
- 分析模型：${RULES_VERSION}（規則引擎＋統一 Data Validation Layer，Space 前端運算，無 AI 呼叫；門檻為可調整工程假設，未經臨床驗證）
- 個人基準線：今日之前 28 個已確認完整日可用值中位數（不含今日，有效樣本至少 ${MIN_BASELINE_SAMPLES} 天；無效／壞時間戳欄位不計入）；門檻 HRV ±${thresholds.hrvDeviationPct}%、靜息心率 ±${thresholds.rhrDeviationPct}%、睡眠偏低 < ${thresholds.sleepLowHours} 小時
${assessment.priorityAlerts.length ? `- ${assessment.priorityAlerts.join("\n- ")}\n` : ""}
## 每日彙總（含部分日／未確認日／無紀錄日；僅可用值，無效欄位呈現未知）

| 日期 | 體重 kg | 睡眠 h | HRV ms | 靜息心率 bpm | 步數 | 運動分鐘 | 飲食估算 kcal |
|---|---|---|---|---|---|---|---|
${rows}

## 趨勢（中位數，近 7 個已確認完整日 vs 前 28 個已確認完整日，不重疊；僅可用值）

完整日窗格：recent7CompleteDays ${recent7CompleteDays.startDate ?? ""} ～ ${recent7CompleteDays.endDate ?? ""}（${recent7CompleteDays.completeDays} 個完整日；逐欄位有效天數 ${validDays(recent7CompleteDays)}）；
prior28Days ${prior28Days.startDate ?? ""} ～ ${prior28Days.endDate ?? ""}（${prior28Days.completeDays} 個完整日；逐欄位有效天數 ${validDays(prior28Days)}）。
部分日、未確認完整日與無紀錄日不計入全日趨勢；歷史完整日不足時以實際天數呈現，不擴大資料範圍補齊。

- 體重${synthetic ? "（合成序列）" : ""}：${fmt(recent7CompleteDays.weightKg, 1)} kg vs ${fmt(prior28Days.weightKg, 1)} kg
- 睡眠：${fmt(recent7CompleteDays.sleep, 1)} h vs ${fmt(prior28Days.sleep, 1)} h
- HRV：${fmt(recent7CompleteDays.hrv)} ms vs ${fmt(prior28Days.hrv)} ms
- 靜息心率：${fmt(recent7CompleteDays.restingHr)} bpm vs ${fmt(prior28Days.restingHr)} bpm
- 步數：${fmt(recent7CompleteDays.steps)} vs ${fmt(prior28Days.steps)}
- 活動熱量：${fmt(recent7CompleteDays.activeKcal)} kcal vs ${fmt(prior28Days.activeKcal)} kcal
- 飲食估算：${fmt(recent7CompleteDays.dietKcal)} kcal vs ${fmt(prior28Days.dietKcal)} kcal（照片估算區間，僅供趨勢）

## 本週健康管理措施與執行${synthetic ? "（合成範例）" : ""}

- 晚餐後散步：${synthetic ? "合成" : ""}運動分鐘平均每日 ${fmt(recent7CompleteDays.exerciseMinutesPerDay, 1)} 分鐘（完整日可用值）
- 今日狀態判定：恢復「${assessment.recovery.level}」、昨日負荷「${assessment.load.level}」
- 判定原因：${assessment.recovery.reason}

## Muse 的分析與建議（規則引擎輸出，非生成式 AI）

- ${assessment.suggestion}
- 資料不足、時間戳異常或存在不利／明顯異常訊號時，不主動建議增加運動負荷；單項明顯異常先核對量測，不依單次讀數指定運動分鐘數。
- 缺失／無效／過期／未來／時鐘偏差／缺時間戳資料以「未知」呈現，未以 0 計算，也不視為正常；資料品質與健康狀態分開列示。

## 需要 GPT-Fox 獨立覆核的問題

1. 28 日中位數基準線與 ±${thresholds.hrvDeviationPct}% HRV 門檻是否適合此個人變異度？
2. 恢復判定「兩項不利或單項明顯異常判偏低、任一訊號未知判未知」是否過敏或過鈍？
3. 飲食估算誤差下，熱量趨勢應如何與體重趨勢交叉驗證？
4. Data Validation Layer 的逐欄可用性、可信匯入路徑、去重／衝突解決與完整性確認規則，是否足以支撐真實資料匯入？
`;
}

// ---------- independent-review self-test harness (not run in the Space) ----------
// Run with Node.js as an ES module, e.g.:
//   cp phms-rules-engine-v0.1.6.js /tmp/phms-engine.mjs
//   node /tmp/phms-engine.mjs
// Reproduces the scenario assessments and ALL regression/boundary checks
// (R01-R16 first review, S01-S18 second review, V01-V24 third-review
// data-import, W01-W15 fourth-review P1 / data-quality principles,
// X01-X18 fifth-review P1 / Phase 2A standard interface,
// Y01-Y20 sixth-review semantic validation: period/time-zone/unit) using
// the review-package snapshot anchor (last synthetic day 2026-12-17,
// assessment 2026-12-17 08:00 Asia/Taipei, default thresholds).
// Exits non-zero if any assertion fails.
const isDirectRun =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  typeof process.argv[1] === "string" &&
  /(phms-rules-engine-v0\.1\.6|phms-engine)\.(js|mjs)$/.test(process.argv[1]);

if (isDirectRun) {
  const series = generateSyntheticSeries("2026-12-17");
  const now = new Date("2026-12-17T08:00:00+08:00");
  const scenarios = ["normal", "poor-recovery", "missing", "stale", "partial-stale", "exercise"];
  const results = scenarios.map((scenario) => {
    const a = assessToday(series, scenario, DEFAULT_THRESHOLDS, now);
    return {
      scenario,
      mode: a.mode,
      stale: a.stale,
      recovery: a.recovery.level,
      load: a.load.level,
      hrv: a.hrv.level,
      restingHr: a.restingHr.level,
      sleep: a.sleep.level,
      dataQuality: a.dataQuality.level,
      completeness7d: Math.round(a.completeness7d * 1000) / 1000,
      completenessToday: a.completenessToday,
      priorityAlerts: a.priorityAlerts,
      canSuggestIncreaseLoad: a.canSuggestIncreaseLoad,
      suggestion: a.suggestion,
    };
  });

  const clone = () => series.map((d) => ({ ...d, measuredAt: d.measuredAt ? { ...d.measuredAt } : undefined, syncedAt: d.syncedAt ? { ...d.syncedAt } : undefined }));
  const assess = (days, options) => assessToday(days, "normal", DEFAULT_THRESHOLDS, now, options);
  const lastOf = (d) => d[d.length - 1];
  const prevOf = (d) => d[d.length - 2];
  const checks = [];
  const check = (id, name, pass, actual) => checks.push({ id, name, pass: !!pass, actual });

  let days = clone(); lastOf(days).hrvMs = null; let a = assess(days);
  check("R01", "one missing signal -> recovery 未知", a.recovery.level === "未知", a.recovery.level);
  days = clone(); lastOf(days).sleepHours = 5.4; lastOf(days).hrvMs = null; a = assess(days);
  check("R02", "one adverse + one missing -> recovery 未知", a.recovery.level === "未知", a.recovery.level);
  days = clone(); lastOf(days).sleepHours = 5.4; lastOf(days).restingHr = 71; lastOf(days).hrvMs = null; a = assess(days);
  check("R03", "two adverse + one missing -> recovery 偏低", a.recovery.level === "偏低", a.recovery.level);
  days = clone(); for (let i = days.length - 30; i < days.length - 3; i++) days[i].activeKcal = null; a = assess(days);
  check("R04", "load baseline n<7 -> load 未知", a.load.level === "未知" && a.load.baselineN < 7, `${a.load.level} n=${a.load.baselineN}`);
  days = clone(); for (let i = days.length - 30; i < days.length - 2; i++) days[i].activeKcal = 0; a = assess(days);
  check("R05", "zero load baseline -> 未知, no Infinity", a.load.level === "未知" && a.load.deviationPct === null, `${a.load.level} dev=${a.load.deviationPct}`);
  days = clone(); lastOf(days).hrvMs = "abc"; a = assess(days);
  check("R06", "non-numeric HRV -> 未知 + invalidFields", a.hrv.level === "未知" && a.dataQuality.invalidFields.includes("HRV"), `${a.hrv.level} invalid=${a.dataQuality.invalidFields}`);
  days = clone(); lastOf(days).hrvMs = Number.NaN; a = assess(days);
  check("R07", "NaN HRV -> 未知", a.hrv.level === "未知" && a.recovery.level === "未知", a.hrv.level);
  days = clone(); lastOf(days).sleepHours = 30; a = assess(days);
  check("R08", "out-of-range sleep 30h -> 未知", a.sleep.level === "未知", a.sleep.level);
  a = assessToday(series, "partial-stale", DEFAULT_THRESHOLDS, now);
  check("R09", "per-metric stale: HRV stale, sleep/RHR fresh", a.hrv.level === "未知" && a.sleep.level === "正常" && a.restingHr.level === "正常" && a.recovery.level === "未知", `${a.hrv.level}/${a.sleep.level}/${a.restingHr.level}/${a.recovery.level}`);
  days = clone(); for (let i = days.length - 29; i < days.length - 3; i++) days[i].hrvMs = null; a = assess(days);
  check("R10", "HRV baseline n<7 -> HRV 未知", a.hrv.level === "未知" && a.hrv.baselineN < 7, `${a.hrv.level} n=${a.hrv.baselineN}`);
  const recent7 = summarizeCompleteDays(series, 7, 0, { assessedAt: now });
  const prior28 = summarizeCompleteDays(series, 28, 7, { assessedAt: now });
  check("R11", "trend windows non-overlapping complete days", prior28.endDate < recent7.startDate, `${prior28.startDate}..${prior28.endDate} vs ${recent7.startDate}..${recent7.endDate}`);
  a = assess([]);
  check("R12", "empty series -> all 未知, no crash", a.recovery.level === "未知" && a.load.level === "未知", `${a.recovery.level}/${a.load.level}`);
  days = clone(); lastOf(days).hrvMs = 47 * 1.15; a = assess(days);
  check("R13", "deviation exactly at threshold -> 正常 (strict >)", a.hrv.level === "正常", `${a.hrv.level} dev=${a.hrv.deviationPct}`);
  const marks = markWeeklyDays(series.slice(-7), "2026-12-17", now);
  check("R14", "weekly marks: partial day excluded from trend", marks[marks.length - 1].dayComplete === false && marks[marks.length - 1].includedInTrend === false, JSON.stringify(marks[marks.length - 1]));
  a = assess(series);
  check("R15", "load wording matches calculation", a.load.reason.includes("比值僅以活動熱量計算") && a.load.reason.includes("運動心率不參與比值"), a.load.reason);
  a = assessToday(series, "missing", DEFAULT_THRESHOLDS, now);
  check("R16", "health status vs data quality separate", a.recovery.level === "未知" && a.dataQuality.level === "嚴重缺失" && a.dataQuality.missingFields.length >= 3, `${a.recovery.level}/${a.dataQuality.level}/${a.dataQuality.missingFields}`);

  days = clone(); lastOf(days).measuredAt = { ...lastOf(days).measuredAt, hrvMs: "not-a-timestamp" }; a = assess(days);
  check("S01", "invalid timestamp -> invalid-time 未知, no default fallback", a.hrv.level === "未知" && a.freshness.hrv.status === "invalid-time" && a.dataQuality.invalidTimestampFields.includes("HRV") && a.recovery.level === "未知", `${a.hrv.level}/${a.freshness.hrv.status}`);
  days = clone(); lastOf(days).measuredAt = { ...lastOf(days).measuredAt, hrvMs: "2026-12-17T09:00:00+08:00" }; lastOf(days).syncedAt = { ...lastOf(days).syncedAt, hrvMs: "2026-12-17T09:05:00+08:00" }; a = assess(days);
  check("S02", "future timestamp -> future 未知, age null", a.hrv.level === "未知" && a.freshness.hrv.status === "future" && a.freshness.hrv.ageHours === null && a.recovery.level === "未知", `${a.hrv.level}/${a.freshness.hrv.status}/age=${a.freshness.hrv.ageHours}`);
  a = assessToday(series, "normal", DEFAULT_THRESHOLDS, new Date("2026-12-18T08:00:00+08:00"));
  check("S03", "old series next day -> not fresh normal", a.todayDate === "2026-12-18" && a.recovery.level === "未知" && a.load.level === "未知", `${a.todayDate}/${a.recovery.level}/${a.load.level}`);
  a = assessToday(series, "normal", DEFAULT_THRESHOLDS, new Date("2026-12-16T16:30:00Z"));
  check("S04", "Taipei calendar date selection (UTC->Taipei)", a.todayDate === "2026-12-17" && a.recovery.level === "未知" && a.freshness.hrv.status === "future", `${a.todayDate}/${a.recovery.level}/${a.freshness.hrv.status}`);
  a = assess(series);
  check("S05", "measured/synced/assessed distinct", a.freshness.hrv.measuredAt?.toISOString() === "2026-12-16T23:12:00.000Z" && a.freshness.hrv.syncedAt?.toISOString() === "2026-12-16T23:20:00.000Z" && a.freshness.hrv.assessedAt.toISOString() === "2026-12-17T00:00:00.000Z", `${a.freshness.hrv.measuredAt?.toISOString()}/${a.freshness.hrv.syncedAt?.toISOString()}/${a.freshness.hrv.assessedAt.toISOString()}`);
  days = clone(); lastOf(days).syncedAt = { ...lastOf(days).syncedAt, hrvMs: "2026-12-17T07:00:00+08:00" }; a = assess(days);
  check("S06", "synced before measured -> invalid-time", a.hrv.level === "未知" && a.freshness.hrv.status === "invalid-time", `${a.hrv.level}/${a.freshness.hrv.status}`);
  check("S07", "weekly trend excludes partial day", recent7.completeDays === 7 && recent7.endDate === "2026-12-16" && recent7.steps !== 4300 && recent7.sampleCounts.steps === 7, `${recent7.startDate}..${recent7.endDate} steps=${recent7.steps}`);
  check("S08", "prior28 complete days non-overlapping", prior28.completeDays === 28 && prior28.endDate < recent7.startDate && prior28.sampleCounts.steps > 0, `${prior28.startDate}..${prior28.endDate}`);
  days = clone(); lastOf(days).sleepHours = 1; a = assess(days);
  check("S09", "sleep 1h severe priority alert, verify measurement, no load increase", a.recovery.level === "偏低" && a.priorityAlerts.length >= 1 && !a.canSuggestIncreaseLoad && a.suggestion.includes("核對量測") && a.suggestion.includes("不增加"), `${a.recovery.level}/alerts=${a.priorityAlerts.length}`);
  days = clone(); lastOf(days).hrvMs = 32; a = assess(days);
  check("S10", "HRV severe priority alert", a.recovery.level === "偏低" && a.severeSignals.includes("HRV"), `${a.recovery.level}/${a.severeSignals}`);
  days = clone(); lastOf(days).sleepHours = 5.4; a = assess(days);
  check("S11", "single mild adverse -> no extension suggestion", a.recovery.level === "正常" && !a.canSuggestIncreaseLoad && a.suggestion.includes("不延長"), `${a.recovery.level}/${a.suggestion}`);
  a = assessToday(series, "missing", DEFAULT_THRESHOLDS, now);
  check("S12", "insufficient data -> no load increase", !a.canSuggestIncreaseLoad && a.suggestion.includes("不因缺失資料增加"), a.suggestion);
  days = clone(); for (let i = days.length - 29; i < days.length - 1; i++) days[i].restingHr = 60; lastOf(days).restingHr = 64.2; a = assess(days);
  check("S13", "float boundary 60->64.2 exactly +7% normal", a.restingHr.level === "正常" && a.restingHr.deviationPct === 7, `${a.restingHr.level}/dev=${a.restingHr.deviationPct}`);
  days = clone(); for (let i = days.length - 29; i < days.length - 1; i++) days[i].restingHr = 60; lastOf(days).restingHr = 64.26; a = assess(days);
  const d2 = clone(); for (let i = d2.length - 29; i < d2.length - 1; i++) d2[i].hrvMs = 50; lastOf(d2).hrvMs = 42.5; const aNeg = assess(d2);
  check("S14", "float boundary outside + negative threshold", a.restingHr.level === "偏高" && aNeg.hrv.level === "正常" && aNeg.hrv.deviationPct === -15, `${a.restingHr.level}/${aNeg.hrv.level}`);
  days = clone(); for (let i = days.length - 30; i < days.length - 2; i++) days[i].activeKcal = 500; prevOf(days).activeKcal = 700; a = assess(days);
  check("S15", "load ratio exactly 1.4 normal", a.load.level === "正常", `${a.load.level}/dev=${a.load.deviationPct}`);
  const weeklyMd = phmWeeklyMarkdown(series, assess(series), DEFAULT_THRESHOLDS);
  check("S16", "PHM-WEEKLY unified complete-day fields", weeklyMd.includes("recent7CompleteDays") && weeklyMd.includes("prior28Days") && !weeklyMd.includes("last28Days") && marks[marks.length - 1].includedInTrend === false, "markdown fields");
  days = clone(); prevOf(days).activeKcal = null; a = assess(days);
  check("S17", "yesterday load missing -> 未知 + data quality", a.load.level === "未知" && a.dataQuality.missingFields.includes("昨日活動負荷"), `${a.load.level}/${a.dataQuality.missingFields}`);
  days = clone(); prevOf(days).dayComplete = false; a = assess(days);
  check("S18", "yesterday partial -> load 未知", a.load.level === "未知" && a.load.reason.includes("未完結"), a.load.reason);

  // V-series: third-review data-import defects + systematic validation-layer boundaries.
  const normalA = assess(series);
  days = clone(); delete lastOf(days).measuredAt.hrvMs; delete lastOf(days).syncedAt.hrvMs; a = assess(days);
  check("V01", "missing HRV timestamps -> missing-timestamp 未知, no synthetic default, no load increase", a.hrv.level === "未知" && a.freshness.hrv.status === "missing-timestamp" && a.recovery.level === "未知" && !a.canSuggestIncreaseLoad && a.dataQuality.missingTimestampFields.includes("HRV"), `${a.hrv.level}/${a.freshness.hrv.status}/${a.recovery.level}`);
  days = clone(); lastOf(days).measuredAt = {}; lastOf(days).syncedAt = {}; a = assess(days);
  check("V02", "all recovery timestamps missing -> all 未知", a.hrv.level === "未知" && a.restingHr.level === "未知" && a.sleep.level === "未知" && a.recovery.level === "未知" && a.measuredAt === null && a.ageHours === null, `${a.hrv.level}/${a.restingHr.level}/${a.sleep.level}`);
  days = clone(); lastOf(days).measuredAt.hrvMs = "2026-12-17T08:02:00+08:00"; lastOf(days).syncedAt.hrvMs = "2026-12-17T08:02:30+08:00"; a = assess(days);
  check("V03", "future +2min within tolerance -> clock-skew labelled, age null, no load increase", a.hrv.level === "未知" && a.freshness.hrv.status === "clock-skew" && a.freshness.hrv.ageHours === null && !a.canSuggestIncreaseLoad && a.dataQuality.clockSkewFields.includes("HRV"), `${a.freshness.hrv.status}/age=${a.freshness.hrv.ageHours}`);
  days = clone(); lastOf(days).measuredAt.hrvMs = "2026-12-17T08:05:00+08:00"; lastOf(days).syncedAt.hrvMs = "2026-12-17T08:05:00+08:00"; const aSkewEdge = assess(days);
  days = clone(); lastOf(days).measuredAt.hrvMs = "2026-12-17T08:05:01+08:00"; lastOf(days).syncedAt.hrvMs = "2026-12-17T08:05:01+08:00"; a = assess(days);
  check("V04", "clock-skew boundary: +5:00 skew, +5:01 future", aSkewEdge.freshness.hrv.status === "clock-skew" && a.freshness.hrv.status === "future" && a.hrv.level === "未知", `${aSkewEdge.freshness.hrv.status}/${a.freshness.hrv.status}`);
  days = clone(); lastOf(days).syncedAt.hrvMs = "2026-12-17T08:02:00+08:00"; a = assess(days);
  check("V05", "syncedAt +2min future -> clock-skew 未知", a.hrv.level === "未知" && a.freshness.hrv.status === "clock-skew" && a.freshness.hrv.syncAgeHours === null, a.freshness.hrv.status);
  const strictCases = ["2026-02-30T07:12:00+08:00", "2026-13-01T07:12:00+08:00", "2026-12-17T24:00:00+08:00", "2026-12-17T23:59:60+08:00", "2026-12-17", "2026-12-17T07:12:00", "2026-12-17 07:12:00+08:00", "2026-04-31T07:12:00+08:00"];
  check("V06", "strict timestamp parsing rejects nonexistent/ambiguous times", strictCases.every((s) => parsePhmsTimestamp(s) === null) && parsePhmsTimestamp("2026-12-17T07:12:00+08:00")?.getTime() === parsePhmsTimestamp("2026-12-16T23:12:00Z")?.getTime() && isValidDateStr("2026-02-29") === false && isValidDateStr("2024-02-29") === true, strictCases.map((s) => String(parsePhmsTimestamp(s))).join(","));
  days = clone(); days.push({ ...lastOf(clone()), date: "2026-02-30" }); a = assess(days);
  check("V07", "nonexistent-date record rejected, assessment unaffected", a.recovery.level === "正常" && a.validation.stats.rejectedRecords === 1 && (a.validation.stats.issueCounts["invalid-date"] ?? 0) === 1, `rejected=${a.validation.stats.rejectedRecords}`);
  days = clone(); days.push({ ...lastOf(clone()), date: "2026-12-18", dayComplete: true }); a = assess(days);
  check("V08", "future-date record rejected", a.recovery.level === "正常" && a.validation.stats.rejectedRecords === 1 && (a.validation.stats.issueCounts["future-date"] ?? 0) === 1, `rejected=${a.validation.stats.rejectedRecords}`);
  days = clone(); delete prevOf(days).dayComplete; a = assess(days);
  check("V09", "yesterday dayComplete deleted -> load 未知 (unconfirmed)", a.load.level === "未知" && a.load.reason.includes("未確認"), a.load.reason);
  days = clone(); prevOf(days).dayComplete = "true"; a = assess(days);
  check("V10", "dayComplete non-boolean -> unconfirmed, load 未知", a.load.level === "未知" && a.yesterday.dayComplete === false, `${a.load.level}/${a.yesterday.dayComplete}`);
  days = clone(); for (const d of days) delete d.dayComplete; a = assess(days);
  const noComplete7 = summarizeCompleteDays(days, 7, 0, { assessedAt: now });
  check("V11", "all dayComplete deleted -> no complete-day stats, baseline n=0", noComplete7.completeDays === 0 && noComplete7.steps === null && a.hrv.level === "未知" && a.hrv.baselineN === 0 && a.load.level === "未知", `complete=${noComplete7.completeDays} hrvN=${a.hrv.baselineN}`);
  const dupSeries = [...series, ...clone()];
  a = assess(dupSeries);
  check("V12", "whole-series duplicate import idempotent", a.recovery.level === normalA.recovery.level && a.load.level === normalA.load.level && a.hrv.baselineN === normalA.hrv.baselineN && a.load.baselineN === normalA.load.baselineN && a.validation.stats.duplicatesRemoved === 90, `dup=${a.validation.stats.duplicatesRemoved} hrvN=${a.hrv.baselineN}`);
  days = clone(); const todayCopy = { ...lastOf(clone()) }; for (let i = 0; i < 7; i++) days.push({ ...todayCopy });
  a = assess([...days].reverse());
  const dupRecent7 = summarizeCompleteDays(days, 7, 0, { assessedAt: now });
  check("V13", "today duplicated x7 + shuffled -> trend window not collapsed to one day", dupRecent7.completeDays === 7 && dupRecent7.endDate === "2026-12-16" && a.recovery.level === "正常" && a.hrv.baselineN === normalA.hrv.baselineN, `${dupRecent7.startDate}..${dupRecent7.endDate}`);
  const conflictA = clone(); const conflictDay = { ...lastOf(clone()), hrvMs: 30 }; conflictA.push(conflictDay);
  const conflictB = [conflictDay, ...clone()];
  const ca = assess(conflictA); const cb = assess(conflictB);
  check("V14", "conflicting duplicate resolution order-independent", ca.hrv.level === cb.hrv.level && ca.today.hrvMs === cb.today.hrvMs && ca.validation.stats.conflicts >= 1, `${ca.today.hrvMs}/${cb.today.hrvMs} conflicts=${ca.validation.stats.conflicts}`);
  const realBase = series.map((d) => ({ ...d, source: "apple-health", mode: "real" }));
  const otherSourceToday = { ...realBase[realBase.length - 1], source: "manual-entry", hrvMs: 30 };
  const multi = validateDailyImport([...realBase, otherSourceToday], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health", "manual-entry"], sourcePriority: ["apple-health", "manual-entry"] });
  const multiDay = multi.analysisDays.find((d) => d.date === "2026-12-17");
  check("V15", "multi-source date: both kept in days, priority source wins analysis", multi.days.filter((d) => d.date === "2026-12-17").length === 2 && multi.analysisDays.filter((d) => d.date === "2026-12-17").length === 1 && multiDay?.source === "apple-health" && multiDay?.hrvMs === 47 && multi.stats.multiSourceDates === 1, `${multiDay?.source}/${multiDay?.hrvMs}`);
  const sampleInput = [
    { id: "a1", source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00", syncedAt: "2026-12-17T07:20:00+08:00" },
    { id: "a1", source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00", syncedAt: "2026-12-17T07:20:00+08:00" },
    { source: "apple-health", mode: "real", field: "restingHr", value: 64, unit: "bpm", measuredAt: "2026-12-17T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "restingHr", value: 64, unit: "bpm", measuredAt: "2026-12-17T07:12:00+08:00" },
  ];
  const samples1 = validateSampleImport(sampleInput, { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  const samples2 = validateSampleImport([...sampleInput, ...sampleInput], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V16", "sample dedup by id + composite key, re-import idempotent", samples1.samples.length === 2 && samples1.stats.duplicatesRemoved === 2 && JSON.stringify(samples2.samples) === JSON.stringify(samples1.samples), `n=${samples1.samples.length} dup=${samples1.stats.duplicatesRemoved}`);
  const badSamples = validateSampleImport([
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-02-30T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T09:00:00+08:00" },
    { source: "phms-synthetic", mode: "synthetic", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00" },
  ], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V17", "samples missing/invalid/future timestamp or cross-mode rejected", badSamples.samples.length === 0 && badSamples.stats.rejectedRecords === 4, `rejected=${badSamples.stats.rejectedRecords} codes=${badSamples.issues.map((i) => i.code).join(",")}`);
  const synthIntoReal = assess(series, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  const realIntoSynth = assess(realBase);
  const realScenario = assessToday(realBase, "poor-recovery", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V18", "synthetic/real mode isolation + scenario never applies in real mode", synthIntoReal.recovery.level === "未知" && synthIntoReal.validation.stats.rejectedRecords === 90 && realIntoSynth.recovery.level === "未知" && realIntoSynth.validation.stats.rejectedRecords === 90 && realScenario.scenario === "normal" && realScenario.recovery.level === "正常", `${synthIntoReal.validation.stats.rejectedRecords}/${realIntoSynth.validation.stats.rejectedRecords}/${realScenario.scenario}`);
  days = clone(); lastOf(days).sleepHours = 1; a = assess(days);
  check("V19", "single severe anomaly: verify measurement first, no minutes prescribed", a.suggestion.includes("核對量測") && a.suggestion.includes("不依單次讀數指定運動分鐘數") && !/\d+\s*分鐘/.test(a.suggestion) && a.priorityAlerts[0]?.includes("核對量測"), a.suggestion);
  const messy = [...clone(), ...clone(), { ...lastOf(clone()), hrvMs: 30 }];
  const messyValidated = validateDailyImport(messy, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const revalidated = validateDailyImport(messyValidated.analysisDays, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const messyA = assess(messy); const cleanA = assess(messyValidated.analysisDays);
  check("V20", "re-import idempotency: validate(validate(x)) and assess unchanged", JSON.stringify(revalidated.analysisDays) === JSON.stringify(messyValidated.analysisDays) && messyA.recovery.level === cleanA.recovery.level && messyA.hrv.level === cleanA.hrv.level && messyA.load.level === cleanA.load.level, `${messyA.recovery.level}/${cleanA.recovery.level}`);
  const noExercise = validateDailyImport([{ date: "2026-12-16", source: "apple-health", mode: "real", sleepHours: 7, hrvMs: "47", dayComplete: true, measuredAt: { sleepHours: "2026-12-16T07:12:00+08:00" } }], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V21", "missing exerciseMinutes stays null; numeric string invalid, not coerced", noExercise.analysisDays[0]?.exerciseMinutes === null && noExercise.analysisDays[0]?.hrvMs === null && (noExercise.analysisDays[0]?.invalidFields ?? []).includes("hrvMs"), `exercise=${noExercise.analysisDays[0]?.exerciseMinutes} hrv=${noExercise.analysisDays[0]?.hrvMs}`);
  days = clone(); lastOf(days).dayComplete = true; a = assess(days);
  const claimedToday7 = summarizeCompleteDays(days, 7, 0, { assessedAt: now });
  check("V22", "today claiming dayComplete downgraded, excluded from complete days", a.today.dayComplete === false && claimedToday7.endDate === "2026-12-16" && (a.validation.stats.issueCounts["complete-claimed-before-day-end"] ?? 0) === 1, `todayComplete=${a.today.dayComplete} end=${claimedToday7.endDate}`);
  const junk = validateDailyImport("not-an-array", { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  const junkRecords = validateDailyImport([null, 42, { date: "2026-12-16", source: "apple-health", mode: "real", sleepHours: 7, dayComplete: true, measuredAt: { sleepHours: "2026-12-16T07:12:00+08:00" }, gpsRoute: "secret", token: "secret" }], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V23", "non-array/non-object rejected; unknown fields dropped", junk.analysisDays.length === 0 && junkRecords.stats.rejectedRecords === 2 && junkRecords.analysisDays.length === 1 && !("gpsRoute" in (junkRecords.analysisDays[0] ?? {})) && !("token" in (junkRecords.analysisDays[0] ?? {})), `rejected=${junkRecords.stats.rejectedRecords}`);
  const skewSamples = validateSampleImport([
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T08:02:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00", syncedAt: "2026-12-17T07:00:00+08:00" },
  ], { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("V24", "clock-skew sample and synced-before-measured sample rejected", skewSamples.samples.length === 0 && skewSamples.stats.rejectedRecords === 2 && (skewSamples.stats.issueCounts["clock-skew"] ?? 0) === 1, skewSamples.issues.map((i) => i.code).join(","));

  // W-series: fourth-review P1 + data-quality principles (v0.1.4).
  const realOpts = { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] };
  days = clone();
  for (let i = days.length - 29; i < days.length - 1; i++) { const d = days[i]; if (d.hrvMs != null) { d.measuredAt = { ...d.measuredAt, hrvMs: "2026-12-20T07:12:00+08:00" }; d.syncedAt = { ...d.syncedAt, hrvMs: "2026-12-20T07:20:00+08:00" }; } }
  a = assess(days);
  check("W01", "future-timestamp history excluded from baseline", a.hrv.level === "未知" && a.hrv.baselineN === 0 && a.recovery.level === "未知", `${a.hrv.level} n=${a.hrv.baselineN}`);
  days = clone();
  for (const d of days) if (d.hrvMs == null) { d.hrvMs = 200; d.measuredAt = { ...d.measuredAt, hrvMs: "2026-12-20T07:12:00+08:00" }; }
  a = assess(days);
  check("W02", "invalid history injected into gaps does not change baseline", a.hrv.baseline === normalA.hrv.baseline && a.hrv.baselineN === normalA.hrv.baselineN && a.recovery.level === "正常", `${a.hrv.baseline} n=${a.hrv.baselineN}`);
  days = clone();
  for (const d of days.slice(-8, -1)) { d.steps = 99999; d.measuredAt = { ...d.measuredAt, steps: "2026-12-20T23:59:00+08:00" }; d.syncedAt = { ...d.syncedAt, steps: "2026-12-20T23:59:30+08:00" }; }
  const badTrend = summarizeCompleteDays(days, 7, 0, { assessedAt: now });
  check("W03", "trend excludes bad-timestamp field", badTrend.steps === null && badTrend.sampleCounts.steps === 0 && badTrend.mode === "synthetic", `steps=${badTrend.steps} n=${badTrend.sampleCounts.steps}`);
  days = clone().filter((d) => d.date !== "2026-12-14");
  const gapWeekly = phmWeeklyMarkdown(days, assess(days), DEFAULT_THRESHOLDS);
  days = clone();
  const weekDay = days.find((d) => d.date === "2026-12-15");
  weekDay.hrvMs = 200; weekDay.measuredAt = { ...weekDay.measuredAt, hrvMs: "2026-12-20T07:12:00+08:00" };
  const badRow = phmWeeklyMarkdown(days, assess(days), DEFAULT_THRESHOLDS).split("\n").find((l) => l.startsWith("| 2026-12-15")) ?? "";
  check("W04", "weekly calendar gap + invalid field shown unknown", gapWeekly.includes("2026-12-14 †（無紀錄）") && gapWeekly.includes("睡眠 6/7") && !badRow.includes("200"), badRow);
  const q1 = validateDailyImport([{ date: "2026-12-16", source: "apple-health", mode: "real", sleepHours: 7, hrvMs: "bad", steps: 8000 }], realOpts);
  const q2 = validateDailyImport(q1.analysisDays, realOpts);
  const q3 = validateDailyImport(q2.analysisDays, realOpts);
  check("W05", "re-import preserves quality flags and reasons", q1.analysisDays[0]?.unconfirmedComplete === true && q2.analysisDays[0]?.unconfirmedComplete === true && (q2.analysisDays[0]?.invalidFields ?? []).includes("hrvMs") && JSON.stringify(q2.analysisDays) === JSON.stringify(q1.analysisDays) && JSON.stringify(q3.analysisDays) === JSON.stringify(q1.analysisDays), JSON.stringify(q1.analysisDays[0]?.qualityFlags));
  const equivSamples = validateSampleImport([
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-16T23:12:00Z" },
    { id: "x1", source: "apple-health", mode: "real", field: "restingHr", value: 64, unit: "bpm", measuredAt: "2026-12-17T07:12:00+08:00", syncedAt: "2026-12-17T07:20:00+08:00" },
    { id: "x1", source: "apple-health", mode: "real", field: "restingHr", value: 64, unit: "bpm", measuredAt: "2026-12-16T23:12:00Z", syncedAt: "2026-12-16T23:20:00Z" },
  ], realOpts);
  check("W06", "equivalent-timestamp samples deduplicate (+08:00 vs Z)", equivSamples.samples.length === 2 && equivSamples.stats.duplicatesRemoved === 2 && equivSamples.stats.conflicts === 0, `n=${equivSamples.samples.length} dup=${equivSamples.stats.duplicatesRemoved}`);
  const equivDayA = { ...clone()[clone().length - 2] };
  const equivDayB = { ...equivDayA, measuredAt: Object.fromEntries(Object.entries(equivDayA.measuredAt ?? {}).map(([k, v]) => [k, new Date(v).toISOString()])), syncedAt: Object.fromEntries(Object.entries(equivDayA.syncedAt ?? {}).map(([k, v]) => [k, new Date(v).toISOString()])) };
  const equivDaily = validateDailyImport([equivDayA, equivDayB], { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  check("W07", "equivalent-timestamp daily records deduplicate", equivDaily.stats.acceptedRecords === 1 && equivDaily.stats.duplicatesRemoved === 1 && equivDaily.stats.conflicts === 0, `accepted=${equivDaily.stats.acceptedRecords} dup=${equivDaily.stats.duplicatesRemoved}`);
  const noAssessed = validateDailyImport(realBase, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  const invalidNowA = assessToday(realBase, "normal", DEFAULT_THRESHOLDS, new Date(Number.NaN), { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  const futureNoAssessed = validateSampleImport([{ source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2999-01-01T00:00:00Z" }], { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("W08", "real mode without valid assessedAt rejected/unknown", noAssessed.analysisDays.length === 0 && (noAssessed.stats.issueCounts["missing-assessed-at"] ?? 0) === 1 && invalidNowA.recovery.level === "未知" && futureNoAssessed.samples.length === 0, `${noAssessed.issues[0]?.code}/${invalidNowA.recovery.level}`);
  const stripped = realBase.map((d) => { const c = { ...d }; delete c.mode; delete c.source; return c; });
  const strippedA = assessToday(stripped, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("W09", "mode/source-stripped records rejected in real mode", strippedA.validation.stats.rejectedRecords === 90 && (strippedA.validation.stats.issueCounts["missing-mode"] ?? 0) === 90 && strippedA.recovery.level === "未知", `rejected=${strippedA.validation.stats.rejectedRecords}`);
  const noPathA = assessToday(realBase, "normal", DEFAULT_THRESHOLDS, now, { mode: "real" });
  const wrongPathA = assessToday(realBase, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "synthetic-generator", trustedSources: ["apple-health"] });
  const untrustedSourceA = assessToday(realBase, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["other-source"] });
  const trustedA = assessToday(realBase, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("W10", "trusted import path + source allowlist gate real mode", (noPathA.validation.stats.issueCounts["untrusted-import-path"] ?? 0) === 1 && noPathA.recovery.level === "未知" && (wrongPathA.validation.stats.issueCounts["untrusted-import-path"] ?? 0) === 1 && (untrustedSourceA.validation.stats.issueCounts["untrusted-source"] ?? 0) === 90 && trustedA.recovery.level === "正常", `${trustedA.recovery.level}`);
  const synthNoPath = validateDailyImport(series, { mode: "synthetic", assessedAt: now });
  const synthWrongPath = validateDailyImport(series, { mode: "synthetic", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["phms-synthetic"] });
  check("W11", "synthetic entry requires generator path", synthNoPath.analysisDays.length === 0 && synthWrongPath.analysisDays.length === 0 && (synthNoPath.stats.issueCounts["untrusted-import-path"] ?? 0) === 1, `${synthNoPath.issues[0]?.code}`);
  const realWeekly = phmWeeklyMarkdown(realBase, trustedA, DEFAULT_THRESHOLDS);
  const synthWeekly = phmWeeklyMarkdown(series, normalA, DEFAULT_THRESHOLDS);
  check("W12", "weekly mode labelling consistent", realWeekly.includes("真實模式") && !realWeekly.includes("合成資料範例") && !realWeekly.includes("合成序列") && !realWeekly.includes("合成範例") && synthWeekly.includes("合成資料範例"), realWeekly.split("\n")[0]);
  days = clone();
  for (let i = days.length - 29; i < days.length - 1; i++) { const d = days[i]; const m = { ...(d.measuredAt ?? {}) }; delete m.hrvMs; d.measuredAt = m; }
  a = assess(days);
  check("W13", "history field without timestamp excluded from baseline", a.hrv.level === "未知" && a.hrv.baselineN === 0 && a.recovery.level === "未知", `${a.hrv.level} n=${a.hrv.baselineN}`);
  const messyQuality = [...clone(), ...clone()];
  const messyQualityDay = { ...clone()[clone().length - 2] };
  delete messyQualityDay.dayComplete;
  messyQuality.push(messyQualityDay, { ...messyQualityDay });
  const mq1 = validateDailyImport(messyQuality, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const mq2 = validateDailyImport(mq1.analysisDays, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const mqA = assess(messyQuality);
  check("W14", "duplicate re-import keeps result; unconfirmed copy no longer downgrades (v0.1.5 per-field selection)", JSON.stringify(mq2.analysisDays) === JSON.stringify(mq1.analysisDays) && mqA.load.level === "正常" && mq1.conflicts.some((c) => c.field === "dayComplete"), `${mqA.recovery.level}/${mqA.load.level} conflicts=${mq1.stats.conflicts}`);
  const noAssessedSummary = summarizeCompleteDays(series, 7, 0, {});
  const realSummary = summarizeCompleteDays(realBase, 7, 0, { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("W15", "trend without assessedAt empty; real trend labelled real", noAssessedSummary.completeDays === 0 && (noAssessedSummary.validation.issueCounts["missing-assessed-at"] ?? 0) === 1 && realSummary.mode === "real" && realSummary.steps === summarizeCompleteDays(series, 7, 0, { assessedAt: now }).steps, `${realSummary.mode}/${realSummary.steps}`);

  // X-series: fifth-review P1 + Phase 2A standard interface (v0.1.5).
  const realOpts2 = { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health", "manual-entry"], sourcePriority: ["apple-health", "manual-entry"] };
  const badPriorityToday = { ...realBase[realBase.length - 1], hrvMs: "bad" };
  const manualToday = { ...realBase[realBase.length - 1], source: "manual-entry" };
  const xMulti = validateDailyImport([...realBase.slice(0, -1), badPriorityToday, manualToday], realOpts2);
  const xMultiDay = xMulti.analysisDays.find((d) => d.date === "2026-12-17");
  check("X01", "invalid high-priority copy cannot replace valid value", xMultiDay?.hrvMs === 47 && xMultiDay?.fieldProvenance?.hrvMs?.source === "manual-entry" && xMulti.conflicts.some((c) => c.field === "hrvMs"), `hrv=${xMultiDay?.hrvMs}`);
  const xUnc = [...clone(), ...clone()];
  const xUncDay = { ...clone()[clone().length - 2] }; delete xUncDay.dayComplete;
  xUnc.push(xUncDay, { ...xUncDay });
  const xUncA = assess(xUnc);
  check("X02", "unconfirmed copy cannot downgrade confirmed day", xUncA.dataset.analysisDays.find((d) => d.date === "2026-12-16")?.dayComplete === true && xUncA.load.level === "正常" && xUncA.dataset.conflicts.some((c) => c.field === "dayComplete"), xUncA.load.level);
  const xDup = validateDailyImport([...clone(), { ...clone()[clone().length - 1], hrvMs: "bad", sleepHours: null }], { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const xDupDay = xDup.analysisDays.find((d) => d.date === "2026-12-17");
  check("X03", "same-source invalid copy per-field rejected", xDupDay?.hrvMs === 47 && xDupDay?.sleepHours === 7.2, `${xDupDay?.hrvMs}/${xDupDay?.sleepHours}`);
  const xRescue = validateDailyImport([...realBase.slice(0, -1), { ...realBase[realBase.length - 1], sleepHours: null, sleepEfficiency: null }, manualToday], realOpts2);
  const xRescueDay = xRescue.analysisDays.find((d) => d.date === "2026-12-17");
  check("X04", "per-field rescue with provenance", xRescueDay?.sleepHours === 7.2 && xRescueDay?.fieldProvenance?.sleepHours?.source === "manual-entry" && xRescueDay?.fieldProvenance?.hrvMs?.source === "apple-health" && (xRescueDay?.sources ?? []).length === 2, `${xRescueDay?.fieldProvenance?.sleepHours?.source}/${xRescueDay?.fieldProvenance?.hrvMs?.source}`);
  const xRe1 = validateDailyImport(xMulti.analysisDays, realOpts2);
  const xRe2 = validateDailyImport(xRe1.analysisDays, realOpts2);
  check("X05", "conflict traceable across re-import byte-identical", JSON.stringify(xRe1.analysisDays) === JSON.stringify(xMulti.analysisDays) && xRe1.conflicts[0]?.id === xMulti.conflicts[0]?.id && (xRe1.conflicts[0]?.candidates.length ?? 0) >= 2, `conflicts=${xMulti.stats.conflicts}/${xRe1.stats.conflicts}`);
  check("X06", "repeated re-import does not accumulate conflict", xRe2.stats.conflicts === xMulti.stats.conflicts && JSON.stringify(xRe2.analysisDays) === JSON.stringify(xMulti.analysisDays), `conflicts=${xRe2.stats.conflicts}`);
  const xGapDays = clone().filter((d) => d.date !== "2026-12-14");
  const xGapA = assess(xGapDays);
  const xGapWeekly = phmWeeklyMarkdown(xGapDays, xGapA, DEFAULT_THRESHOLDS);
  const xPresent = Object.values(xGapA.dataQuality.fieldCoverage7d).reduce((sum, c) => sum + c.present, 0);
  check("X07", "panel/weekly coverage denominator 35", Math.abs(xGapA.completeness7d - xPresent / 35) < 1e-9 && xGapWeekly.includes("睡眠 6/7") && xGapWeekly.includes("分母 35") && xGapA.dataQuality.summary.includes("分母 35"), `present=${xPresent}`);
  const xSharedWeekly = phmWeeklyMarkdown([], xGapA, DEFAULT_THRESHOLDS);
  check("X08", "weekly uses shared snapshot verbatim", xSharedWeekly.includes("睡眠 6/7") && xSharedWeekly.includes("2026-12-14 †（無紀錄）") && xSharedWeekly.includes("共用標準化快照"), "shared");
  const xDataset = buildStandardizedDataset(series, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const xMismatchA = assessToday(series, "normal", DEFAULT_THRESHOLDS, new Date("2026-12-18T08:00:00+08:00"), { dataset: xDataset });
  check("X09", "dataset mismatch rejected unknown", xMismatchA.recovery.level === "未知" && (xMismatchA.validation.stats.issueCounts["dataset-mismatch"] ?? 0) === 1, xMismatchA.recovery.level);
  const xMismatchTrend = summarizeCompleteDays(series, 7, 0, { assessedAt: new Date("2026-12-18T08:00:00+08:00"), dataset: xDataset });
  check("X10", "trend dataset mismatch empty", xMismatchTrend.completeDays === 0 && (xMismatchTrend.validation.issueCounts["dataset-mismatch"] ?? 0) === 1, `${xMismatchTrend.completeDays}`);
  const xStd = validateStandardImport([
    { kind: "sample", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00", source: "apple-health", mode: "real" },
    { kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-17T00:00:00+08:00", timeZone: "Asia/Taipei", dayComplete: true, fields: { activeKcal: { value: 430, unit: "kcal" } }, source: "apple-health", mode: "real" },
    { kind: "manual-entry", date: "2026-12-17", enteredAt: "2026-12-17T07:30:00+08:00", fields: { restingHr: { value: 64, unit: "bpm" } }, source: "manual-entry", mode: "real" },
  ], realOpts2);
  const xStdToday = xStd.dataset.analysisDays.find((d) => d.date === "2026-12-17");
  const xStdYday = xStd.dataset.analysisDays.find((d) => d.date === "2026-12-16");
  check("X11", "standard kinds distinguished", !!xStdToday && usableFieldValue(xStdToday, "hrvMs", now) === 47 && !!xStdYday && usableFieldValue(xStdYday, "activeKcal", now) === 430 && !!xStdToday && usableFieldValue(xStdToday, "restingHr", now) === null && xStdToday.fieldProvenance?.restingHr?.kind === "manual-entry", "kinds");
  days = realBase.map((d) => ({ ...d }));
  const xAggMeasured = { ...(days[days.length - 1].measuredAt ?? {}) }; delete xAggMeasured.hrvMs;
  days[days.length - 1].measuredAt = xAggMeasured;
  days[days.length - 1].fieldProvenance = { hrvMs: { source: "apple-health", kind: "daily-aggregate", periodStart: "2026-12-17T00:00:00+08:00", periodEnd: "2026-12-18T00:00:00+08:00", timeZone: "Asia/Taipei", selectionReason: "test" } };
  a = assessToday(days, "normal", DEFAULT_THRESHOLDS, now, realOpts);
  check("X12", "date-only HRV aggregate not fresh", a.hrv.level === "未知" && a.freshness.hrv.status === "missing-timestamp" && a.recovery.level === "未知", a.freshness.hrv.status);
  days = realBase.map((d) => ({ ...d }));
  const xAggYMeasured = { ...(days[days.length - 2].measuredAt ?? {}) }; delete xAggYMeasured.activeKcal;
  days[days.length - 2].measuredAt = xAggYMeasured;
  days[days.length - 2].fieldProvenance = { activeKcal: { source: "apple-health", kind: "daily-aggregate", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-17T00:00:00+08:00", timeZone: "Asia/Taipei", aggregateComplete: true, selectionReason: "test" } };
  a = assessToday(days, "normal", DEFAULT_THRESHOLDS, now, realOpts);
  check("X13", "yesterday confirmed aggregate supports load", a.load.level === "正常" && a.freshness.load.measuredAt === null, a.load.level);
  const xPayload = buildSyntheticShortcutPayload();
  const xShortcut = validateShortcutPayload(xPayload, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const xScToday = xShortcut.dataset.analysisDays.find((d) => d.date === "2026-12-17");
  const xScYday = xShortcut.dataset.analysisDays.find((d) => d.date === "2026-12-16");
  check("X14", "synthetic shortcut payload validates", xScToday?.hrvMs === 47 && xScToday?.restingHr === 64 && xScToday?.sleepHours === 7.2 && xScYday?.activeKcal === 430 && xScYday?.dayComplete === true, `${xScToday?.hrvMs}/${xScYday?.activeKcal}`);
  const xNoPreview = validateShortcutPayload({ ...xPayload, previewConfirmed: false }, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  check("X15", "no preview confirmation rejected", xNoPreview.dataset.analysisDays.length === 0 && xNoPreview.issues.some((i) => i.code === "preview-not-confirmed"), xNoPreview.issues[0]?.code);
  const xExtra = validateShortcutPayload({ ...xPayload, records: [...xPayload.records, { kind: "sample", field: "steps", value: 4300, measuredAt: "2026-12-17T07:12:00+08:00", source: "phms-synthetic", mode: "synthetic" }] }, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  check("X16", "shortcut out-of-scope field rejected", xExtra.issues.some((i) => i.code === "shortcut-field-out-of-scope") && xExtra.dataset.analysisDays.find((d) => d.date === "2026-12-17")?.steps == null, xExtra.issues.map((i) => i.code).join(","));
  const xModeMix = validateShortcutPayload(xPayload, realOpts2);
  check("X17", "synthetic payload cannot enter real mode", xModeMix.dataset.analysisDays.length === 0 && xModeMix.issues.some((i) => i.code === "mode-mismatch"), xModeMix.issues[0]?.code);
  const xBadKind = validateStandardImport([
    { date: "2026-12-17", fields: { hrvMs: 47 }, source: "apple-health", mode: "real" },
    { kind: "daily-aggregate", date: "2026-12-16", fields: { activeKcal: { value: 430, unit: "kcal" } }, source: "apple-health", mode: "real" },
  ], realOpts2);
  check("X18", "missing kind/period rejected no defaults", xBadKind.dataset.analysisDays.length === 0 && xBadKind.issues.some((i) => i.code === "invalid-record-kind") && xBadKind.issues.some((i) => i.code === "invalid-aggregate-period"), xBadKind.issues.map((i) => i.code).join(","));

  // Y-series: sixth-review semantic validation (v0.1.6): aggregation
  // period, IANA time zone and per-metric units. Formally well-formed
  // but semantically invalid input must never enter analysis.
  const yOpts = { mode: "real", assessedAt: now, importPath: "trusted-real-import", trustedSources: ["apple-health", "manual-entry"], sourcePriority: ["apple-health", "manual-entry"] };
  const yAgg = (over) => validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-17T00:00:00+08:00", timeZone: "Asia/Taipei", dayComplete: true, fields: { activeKcal: { value: 430, unit: "kcal" } }, source: "apple-health", mode: "real", ...over }], yOpts);
  const yOneHour = yAgg({ periodEnd: "2026-12-16T01:00:00+08:00" });
  check("Y01", "one-hour period claimed as full day rejected (sixth-review P1)", yOneHour.dataset.analysisDays.length === 0 && yOneHour.issues.some((i) => i.code === "invalid-aggregate-period"), yOneHour.issues.map((i) => i.code).join(","));
  const yPartial = yAgg({ periodEnd: "2026-12-16T01:00:00+08:00", dayComplete: false });
  const yPartialDay = yPartial.dataset.analysisDays[0];
  check("Y02", "honest partial subtotal kept partial, never complete-usable", !!yPartialDay && yPartialDay.dayComplete === false && usableFieldValue(yPartialDay, "activeKcal", now) === null, `${yPartialDay?.dayComplete}/${yPartialDay && usableFieldValue(yPartialDay, "activeKcal", now)}`);
  const yUtc = yAgg({ periodStart: "2026-12-15T16:00:00Z", periodEnd: "2026-12-16T16:00:00Z" });
  const yUtcDay = yUtc.dataset.analysisDays[0];
  check("Y03", "full Taipei day written in UTC instants accepted", !!yUtcDay && usableFieldValue(yUtcDay, "activeKcal", now) === 430 && yUtcDay.dayComplete === true, `${yUtcDay?.activeKcal}/${yUtcDay?.dayComplete}`);
  const yShifted = yAgg({ periodStart: "2026-12-16T01:00:00+08:00", periodEnd: "2026-12-17T01:00:00+08:00" });
  check("Y04", "shifted 24h window is not the calendar day", yShifted.dataset.analysisDays.length === 0 && yShifted.issues.some((i) => i.code === "invalid-aggregate-period"), yShifted.issues.map((i) => i.code).join(","));
  const yBadZone = yAgg({ timeZone: "Not/AZone" });
  check("Y05", "nonexistent IANA zone rejected (sixth-review P1)", yBadZone.dataset.analysisDays.length === 0 && yBadZone.issues.some((i) => i.code === "invalid-timezone"), yBadZone.issues.map((i) => i.code).join(","));
  const yNy = yAgg({ timeZone: "America/New_York" });
  const yOffset = yAgg({ timeZone: "+08:00" });
  const yLower = yAgg({ timeZone: "asia/taipei" });
  check("Y06", "other real zone unsupported, offset string invalid, IANA canonicalized", yNy.dataset.analysisDays.length === 0 && yNy.issues.some((i) => i.code === "unsupported-timezone") && yOffset.issues.some((i) => i.code === "invalid-timezone") && yLower.dataset.analysisDays.length === 1 && canonicalIanaTimeZone("asia/taipei") === "Asia/Taipei" && canonicalIanaTimeZone("CST") === null, `${yNy.issues[0]?.code}/${yOffset.issues[0]?.code}/${yLower.dataset.analysisDays.length}`);
  const yHrvSec = validateStandardImport([{ kind: "sample", field: "hrvMs", value: 47, unit: "s", measuredAt: "2026-12-17T07:12:00+08:00", source: "apple-health", mode: "real" }], yOpts);
  const yHrvNoUnit = validateStandardImport([{ kind: "sample", field: "hrvMs", value: 47, measuredAt: "2026-12-17T07:12:00+08:00", source: "apple-health", mode: "real" }], yOpts);
  check("Y07", "HRV seconds / missing unit rejected, never read as ms (sixth-review P1)", yHrvSec.dataset.analysisDays.length === 0 && yHrvSec.issues.some((i) => i.code === "invalid-unit") && yHrvNoUnit.issues.some((i) => i.code === "missing-unit"), `${yHrvSec.issues[0]?.code}/${yHrvNoUnit.issues[0]?.code}`);
  const ySleepMin = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-17", periodStart: "2026-12-16T23:36:00+08:00", periodEnd: "2026-12-17T06:48:00+08:00", timeZone: "Asia/Taipei", fields: { sleepHours: { value: 432, unit: "minutes", measuredAt: "2026-12-17T06:48:00+08:00" } }, source: "apple-health", mode: "real" }], yOpts);
  const yKj = yAgg({ fields: { activeKcal: { value: 1800, unit: "kJ" } } });
  const yAlias = validateStandardImport([{ kind: "sample", field: "hrvMs", value: 47, unit: "毫秒", measuredAt: "2026-12-17T07:12:00+08:00", source: "apple-health", mode: "real" }], yOpts);
  check("Y08", "sleep minutes / energy kJ rejected without conversion; same-unit alias canonicalized", ySleepMin.dataset.analysisDays.length === 0 && ySleepMin.issues.some((i) => i.code === "invalid-unit") && yKj.dataset.analysisDays.length === 0 && yAlias.dataset.analysisDays[0]?.fieldProvenance?.hrvMs?.unit === "ms", `${ySleepMin.issues[0]?.code}/${yKj.issues[0]?.code}/${yAlias.dataset.analysisDays[0]?.fieldProvenance?.hrvMs?.unit}`);
  const ySamples = validateSampleImport([
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "s", measuredAt: "2026-12-17T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, measuredAt: "2026-12-17T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "ms", measuredAt: "2026-12-17T07:12:00+08:00" },
    { source: "apple-health", mode: "real", field: "hrvMs", value: 47, unit: "毫秒", measuredAt: "2026-12-16T23:12:00Z" },
  ], yOpts);
  check("Y09", "sample import unit gate + alias deduplication", ySamples.samples.length === 1 && ySamples.samples[0]?.unit === "ms" && ySamples.stats.rejectedRecords === 2, `n=${ySamples.samples.length} rejected=${ySamples.stats.rejectedRecords}`);
  const ySleepShort = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-17", periodStart: "2026-12-16T23:36:00+08:00", periodEnd: "2026-12-17T01:00:00+08:00", timeZone: "Asia/Taipei", fields: { sleepHours: { value: 7.2, unit: "hours", measuredAt: "2026-12-17T01:00:00+08:00" } }, source: "apple-health", mode: "real" }], yOpts);
  const ySleepDate = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T23:36:00+08:00", periodEnd: "2026-12-17T06:48:00+08:00", timeZone: "Asia/Taipei", fields: { sleepHours: { value: 7.2, unit: "hours", measuredAt: "2026-12-17T06:48:00+08:00" } }, source: "apple-health", mode: "real" }], yOpts);
  check("Y10", "sleep longer than its period / wrong wake-date attribution rejected", ySleepShort.dataset.analysisDays.length === 0 && ySleepDate.dataset.analysisDays.length === 0 && ySleepShort.issues.some((i) => i.code === "invalid-aggregate-period"), `${ySleepShort.issues[0]?.code}/${ySleepDate.issues[0]?.code}`);
  const ySleepOk = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-17", periodStart: "2026-12-16T23:36:00+08:00", periodEnd: "2026-12-17T06:48:00+08:00", timeZone: "Asia/Taipei", fields: { sleepHours: { value: 7.2, unit: "hours", measuredAt: "2026-12-17T06:48:00+08:00" }, sleepEfficiency: { value: 0.89, unit: "fraction", measuredAt: "2026-12-17T06:48:00+08:00" } }, source: "apple-health", mode: "real" }], yOpts);
  const ySleepDay = ySleepOk.dataset.analysisDays[0];
  check("Y11", "valid overnight sleep accepted; efficiency fraction rejected per field", !!ySleepDay && usableFieldValue(ySleepDay, "sleepHours", now) === 7.2 && ySleepDay.sleepEfficiency == null && ySleepOk.issues.some((i) => i.code === "invalid-unit"), `${ySleepDay?.sleepHours}/${ySleepDay?.sleepEfficiency}`);
  const yExerciseOut = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T23:30:00+08:00", periodEnd: "2026-12-17T00:30:00+08:00", timeZone: "Asia/Taipei", fields: { exerciseAvgHr: { value: 130, unit: "bpm" } }, source: "apple-health", mode: "real" }], yOpts);
  const yPointOut = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-13T00:00:00+08:00", periodEnd: "2026-12-13T01:00:00+08:00", timeZone: "Asia/Taipei", dayComplete: true, fields: { hrvMs: { value: 47, unit: "ms" } }, source: "apple-health", mode: "real" }], yOpts);
  check("Y12", "exercise session crossing date / point window outside attribution rejected", yExerciseOut.dataset.analysisDays.length === 0 && yPointOut.dataset.analysisDays.length === 0, `${yExerciseOut.issues[0]?.code}/${yPointOut.issues[0]?.code}`);
  days = realBase.map((d) => ({ ...d }));
  const yForgedYday = days[days.length - 2];
  const yForgedMeasured = { ...(yForgedYday.measuredAt ?? {}) };
  delete yForgedMeasured.activeKcal;
  yForgedYday.measuredAt = yForgedMeasured;
  yForgedYday.fieldProvenance = { activeKcal: { source: "apple-health", kind: "daily-aggregate", unit: "kcal", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-16T01:00:00+08:00", timeZone: "Asia/Taipei", aggregateComplete: true, selectionReason: "forged one-hour full-day claim" } };
  a = assessToday(days, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("Y13", "forged one-hour aggregate provenance cannot drive load", a.load.level === "未知" && (a.yesterday.invalidFields ?? []).includes("activeKcal") && usableFieldValue(a.yesterday, "activeKcal", now) === null, `load=${a.load.level} invalid=${(a.yesterday.invalidFields ?? []).join(",")}`);
  days = realBase.map((d) => ({ ...d }));
  const yUnitToday = days[days.length - 1];
  yUnitToday.fieldProvenance = { hrvMs: { source: "apple-health", kind: "sample", unit: "s", measuredAt: "2026-12-17T07:12:00+08:00", selectionReason: "forged unit" } };
  a = assessToday(days, "normal", DEFAULT_THRESHOLDS, now, { mode: "real", importPath: "trusted-real-import", trustedSources: ["apple-health"] });
  check("Y14", "forged wrong-unit provenance judges HRV/recovery unknown", a.hrv.level === "未知" && a.recovery.level === "未知" && (a.today.invalidFields ?? []).includes("hrvMs"), `hrv=${a.hrv.level} recovery=${a.recovery.level}`);
  const yPayload = buildSyntheticShortcutPayload();
  const yBadUnitPayload = JSON.parse(JSON.stringify(yPayload));
  yBadUnitPayload.records[0].unit = "s";
  const yBadUnit = validateShortcutPayload(yBadUnitPayload, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const yBadZonePayload = validateShortcutPayload({ ...yPayload, timeZone: "Not/AZone" }, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const yNyPayload = validateShortcutPayload({ ...yPayload, timeZone: "America/New_York" }, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  check("Y15", "shortcut payload unit/time-zone semantics enforced", yBadUnit.dataset.analysisDays.find((d) => d.date === "2026-12-17")?.hrvMs == null && yBadUnit.issues.some((i) => i.code === "invalid-unit") && yBadZonePayload.issues.some((i) => i.code === "invalid-timezone") && yNyPayload.issues.some((i) => i.code === "unsupported-timezone"), `${yBadUnit.issues.map((i) => i.code).join(",")}/${yBadZonePayload.issues[0]?.code}/${yNyPayload.issues[0]?.code}`);
  const yReversed = yAgg({ periodStart: "2026-12-17T00:00:00+08:00", periodEnd: "2026-12-16T00:00:00+08:00" });
  const yLong = yAgg({ periodEnd: "2026-12-18T00:00:00+08:00" });
  const yFuture = validateStandardImport([{ kind: "daily-aggregate", date: "2026-12-17", periodStart: "2026-12-17T09:00:00+08:00", periodEnd: "2026-12-17T10:00:00+08:00", timeZone: "Asia/Taipei", fields: { hrvMs: { value: 47, unit: "ms" } }, source: "apple-health", mode: "real" }], yOpts);
  check("Y16", "reversed / over-24h / future aggregation periods rejected", yReversed.dataset.analysisDays.length === 0 && yLong.dataset.analysisDays.length === 0 && yFuture.dataset.analysisDays.length === 0, `${yReversed.issues[0]?.code}/${yLong.issues[0]?.code}/${yFuture.issues[0]?.code}`);
  const yManualNoUnit = validateStandardImport([{ kind: "manual-entry", date: "2026-12-17", enteredAt: "2026-12-17T07:30:00+08:00", fields: { restingHr: 64 }, source: "manual-entry", mode: "real" }], yOpts);
  const yManualFuture = validateStandardImport([{ kind: "manual-entry", date: "2026-12-17", enteredAt: "2026-12-17T09:00:00+08:00", fields: { restingHr: { value: 64, unit: "bpm", measuredAt: "2026-12-17T07:12:00+08:00" } }, source: "manual-entry", mode: "real" }], yOpts);
  const yManualOk = validateStandardImport([{ kind: "manual-entry", date: "2026-12-17", enteredAt: "2026-12-17T07:30:00+08:00", fields: { restingHr: { value: 64, unit: "bpm", measuredAt: "2026-12-17T07:12:00+08:00" } }, source: "manual-entry", mode: "real" }], yOpts);
  check("Y17", "manual entry unit required, future enteredAt rejected, valid manual usable", yManualNoUnit.dataset.analysisDays.length === 0 && yManualNoUnit.issues.some((i) => i.code === "missing-unit") && yManualFuture.dataset.analysisDays.length === 0 && usableFieldValue(yManualOk.dataset.analysisDays[0], "restingHr", now) === 64, `${yManualNoUnit.issues[0]?.code}/${yManualFuture.issues[0]?.code}`);
  const ySelect = validateStandardImport([
    { kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-16T01:00:00+08:00", timeZone: "Asia/Taipei", dayComplete: true, fields: { activeKcal: { value: 999, unit: "kcal" } }, source: "apple-health", mode: "real" },
    { kind: "daily-aggregate", date: "2026-12-16", periodStart: "2026-12-16T00:00:00+08:00", periodEnd: "2026-12-17T00:00:00+08:00", timeZone: "Asia/Taipei", dayComplete: true, fields: { activeKcal: { value: 430, unit: "kcal" } }, source: "manual-entry", mode: "real" },
  ], yOpts);
  const ySelectDay = ySelect.dataset.analysisDays[0];
  const yReimport = validateDailyImport(ySelect.dataset.analysisDays, yOpts);
  check("Y18", "semantically invalid high-priority copy cannot replace valid value; re-import stable", !!ySelectDay && ySelectDay.activeKcal === 430 && ySelectDay.fieldProvenance?.activeKcal?.source === "manual-entry" && JSON.stringify(yReimport.analysisDays) === JSON.stringify(ySelect.dataset.analysisDays), `${ySelectDay?.activeKcal}/${ySelectDay?.fieldProvenance?.activeKcal?.source}`);
  const yPreview = buildSyntheticShortcutPreviewText();
  const yShortcutOk = validateShortcutPayload(yPayload, { mode: "synthetic", assessedAt: now, importPath: "synthetic-generator" });
  const yScDay = yShortcutOk.dataset.analysisDays.find((d) => d.date === "2026-12-17");
  check("Y19", "synthetic shortcut preview/payload: four fields, units, period, cancel wording", yPayload.version === "0.1.6" && yPreview.includes("47 ms") && yPreview.includes("64 bpm") && yPreview.includes("7.2 小時") && yPreview.includes("430 kcal") && yPreview.includes("取消") && yPreview.includes("不傳輸") && yScDay?.hrvMs === 47 && yScDay?.sleepHours === 7.2, yPayload.version);
  const yWeeklyBadZone = phmWeeklyMarkdown(series, assess(series), DEFAULT_THRESHOLDS, "Not/AZone");
  check("Y20", "weekly report never labels a nonexistent time zone", yWeeklyBadZone.includes("PHM-WEEKLY v0.1.6") && yWeeklyBadZone.includes("時區 Asia/Taipei（傳入時區標籤"), yWeeklyBadZone.split("\n")[0]);

  const failed = checks.filter((c) => !c.pass);
  console.log(JSON.stringify({ rulesVersion: RULES_VERSION, seed: SYNTHETIC_SEED, results, regressionChecks: checks, passed: checks.length - failed.length, total: checks.length }, null, 2));
  if (failed.length) process.exitCode = 1;
}
