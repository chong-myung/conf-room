const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 서울 기준 오늘 날짜(YYYY-MM-DD)와 요일. */
export function todayInSeoul(now: Date): { date: string; weekday: string } {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now);
  return { date, weekday: WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] };
}

/** 서울 기준 지금 "YYYY-MM-DDTHH:MM". 서울은 서머타임이 없어 UTC+9로 고정이다. */
export function nowInSeoul(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

/** "2026-12-09" → "12월 9일(수)" */
export function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WEEKDAYS[d.getUTCDay()]})`;
}
