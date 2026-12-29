// Days without time zones: a day is a "YYYY-MM-DD" string in the visitor's own calendar.

/** The calendar a door plans with. */
export class Calendar {
  static WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  /** Tests set this to a fixed day. */
  static fixedToday = null;

  /** Tests set this to a fixed hour. */
  static fixedHour = null;

  /** The hour of the day, from 0 to 23. */
  static hour() {
    return Calendar.fixedHour ?? new Date().getHours();
  }

  /** Today as "YYYY-MM-DD". */
  static today() {
    if (Calendar.fixedToday) {
      return Calendar.fixedToday;
    }
    const now = new Date();
    return Calendar.fromParts(now.getFullYear(), now.getMonth(), now.getDate());
  }

  /** A day as "YYYY-MM-DD" from its parts. The month counts from 0. */
  static fromParts(year, month, day) {
    return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  }

  /** The day a number of days later. */
  static add(day, days) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  /** The weekday, such as "Tue". */
  static weekday(day) {
    return Calendar.WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  }

  /** The Monday that starts the day's week. */
  static monday(day) {
    const offset = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    return Calendar.add(day, -offset);
  }

  /** The day for people, such as "Thursday 31 December". */
  static label(day) {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(`${day}T00:00:00Z`));
  }
}
