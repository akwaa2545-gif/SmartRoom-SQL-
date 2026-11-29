const { createHash } = require("node:crypto");

const CONFIRMATION = "booking_confirmation";
const REMINDER = "booking_reminder";
const TIME_ZONE = "Asia/Bangkok";
const localMailUrl = "http://127.0.0.1:8790/email";

// Shared field order: confirmation, reminder, date, time, duration, room,
// capacity, purpose, cancellation, minutes.
const copy = {
  en: ["Booking Confirmation", "15-minute Meeting Reminder", "Date", "Time (Bangkok)", "Duration", "Room", "Capacity", "Purpose", "Cancel Booking", "min"],
  th: ["ยืนยันการจอง", "แจ้งเตือนการประชุมล่วงหน้า 15 นาที", "วันที่", "เวลา (กรุงเทพฯ)", "ระยะเวลา", "ห้อง", "ความจุ", "วัตถุประสงค์", "ยกเลิกการจอง", "นาที"],
  "ja-JP": ["予約確認", "会議の15分前リマインダー", "日付", "時刻（バンコク）", "所要時間", "会議室", "定員", "利用目的", "予約をキャンセル", "分"],
  "zh-TW": ["預約確認", "會議前 15 分鐘提醒", "日期", "時間（曼谷）", "時長", "會議室", "容納人數", "會議目的", "取消預約", "分鐘"],
  "zh-CN": ["预约确认", "会议前 15 分钟提醒", "日期", "时间（曼谷）", "时长", "会议室", "容纳人数", "会议目的", "取消预约", "分钟"],
};

function notificationLanguage(value) {
  return typeof value === "string" && Object.hasOwn(copy, value) ? value : "en";
}

function bookingNotificationEventId(type, bookingId, scheduleVersion) {
  // Encode the SQL identity without losing case to the database collation.
  const occurrence = type === REMINDER && scheduleVersion ? JSON.stringify([bookingId, scheduleVersion]) : bookingId;
  const identity = createHash("sha256").update(occurrence).digest("hex");
  return `${type}:${identity}`;
}

function clock(value, language) {
  const time = new Date(value);
  const seconds = time.getUTCSeconds() || time.getUTCMilliseconds();
  return new Intl.DateTimeFormat(language, {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    ...(time.getUTCMilliseconds() ? { fractionalSecondDigits: 3 } : {}),
  }).format(time);
}

function buildTeamsBookingNotification(type, booking, languageValue) {
  const language = notificationLanguage(languageValue);
  const [confirmed, reminded, dateLabel, timeLabel, durationLabel, roomLabel,
    capacityLabel, purposeLabel, cancelLabel, minuteLabel] = copy[language];
  const title = type === CONFIRMATION ? confirmed : reminded;
  const startTime = new Date(booking.startTime);
  const endTime = new Date(booking.endTime);
  const bookingDate = new Intl.DateTimeFormat(language, {
    calendar: "gregory", timeZone: TIME_ZONE, dateStyle: "long",
  }).format(startTime);
  const timeRange = `${clock(startTime, language)} – ${clock(endTime, language)}`;
  const durationMilliseconds = endTime - startTime;
  const durationMinutes = durationMilliseconds / 60_000;
  const duration = `${new Intl.NumberFormat(language, { maximumFractionDigits: 6 }).format(durationMinutes)} ${minuteLabel}`;
  const eventId = bookingNotificationEventId(type, booking.id, booking.reminderScheduleVersion);
  const cancellation = {
    enabled: false,
    title: cancelLabel,
    action: "cancel-booking",
    bookingId: booking.id,
    eventId,
  };
  const details = [
    { title: dateLabel, value: bookingDate },
    { title: timeLabel, value: timeRange },
    { title: durationLabel, value: duration },
    { title: roomLabel, value: [booking.roomName || booking.roomId, booking.roomType].filter(Boolean).join(" · ") },
  ];
  if (typeof booking.capacity === "number") details.push({ title: capacityLabel, value: String(booking.capacity) });
  details.push({ title: purposeLabel, value: booking.title });
  const card = {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.2",
    lang: language,
    body: [
      { type: "TextBlock", text: "TOKIN Smart Room", color: "Accent", weight: "Bolder" },
      { type: "TextBlock", text: title, size: "Large", weight: "Bolder", wrap: true },
      { type: "FactSet", facts: details.map(fact => ({
        ...fact,
        value: fact.value.replace(/[\\[\]*_`]/g, "\\$&"),
      })) },
    ],
  };
  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  return {
    eventId, cancellation,
    subject: `[TOKIN Smart Room] ${title}`,
    message: `<h2>${escape(title)}</h2><dl>${details.map(fact => `<dt>${escape(fact.title)}</dt><dd>${escape(fact.value)}</dd>`).join("")}</dl>`,
    teams: {
      bookingDate, timeRange, durationMinutes, durationMilliseconds, language,
      startTime: startTime.toISOString(), endTime: endTime.toISOString(), timeZone: TIME_ZONE,
      roomType: booking.roomType, capacity: booking.capacity,
    },
    teamsCard: JSON.stringify(card),
  };
}

async function sendLocalTeamsPreview(payload) {
  const response = await fetch(localMailUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("The local notification stub rejected the preview.");
  if ((await response.json()).simulated !== true) throw new Error("The local notification stub did not acknowledge simulation.");
}

module.exports = {
  CONFIRMATION, REMINDER, bookingNotificationEventId, notificationLanguage, buildTeamsBookingNotification, sendLocalTeamsPreview,
};
