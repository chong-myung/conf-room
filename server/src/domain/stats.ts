// 예약 이용 통계: 사용자가 고른 행 기준 × 열 기준으로 예약을 나눠 건수나 이용 시간을 센다.
import { toMinutes, type Booking, type Room } from "./rooms.js";

export const DIMENSIONS = {
  room: "회의실",
  floor: "층",
  booker: "예약자",
  date: "날짜",
  weekday: "요일",
  hour: "시작 시간대",
  month: "월",
} as const;
export type Dimension = keyof typeof DIMENSIONS;

export const MEASURES = { count: "예약 건수", hours: "이용 시간(시간)" } as const;
export type Measure = keyof typeof MEASURES;

export interface StatsQuery {
  rows: Dimension;
  cols: Dimension;
  measure: Measure;
  from: string; // YYYY-MM-DD, 이날부터
  to: string; // YYYY-MM-DD, 이날까지
}

/** 피벗 표. cells[i][j]는 rows[i] × cols[j]의 값이다. 예약이 없는 행과 열은 넣지 않는다. */
export interface StatsTable {
  rows: string[];
  cols: string[];
  cells: number[][];
  rowTotals: number[];
  colTotals: number[];
  total: number;
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

/** 예약 하나의 기준 값. 정렬 순서를 함께 돌려준다 (회의실은 목록 순서, 요일은 월요일부터). */
function keyOf(dimension: Dimension, b: Booking, rooms: Room[]): { label: string; order: string } {
  const roomIndex = rooms.findIndex((r) => r.id === b.roomId);
  const room = rooms[roomIndex];
  switch (dimension) {
    case "room":
      return { label: room?.name ?? b.roomId, order: String(roomIndex).padStart(3, "0") };
    case "floor":
      return { label: room?.floor ?? "?", order: (room?.floor ?? "?").padStart(4, "0") };
    case "booker":
      return { label: b.booker, order: b.booker };
    case "date":
      return { label: b.date, order: b.date };
    case "weekday": {
      const day = (new Date(`${b.date}T00:00:00Z`).getUTCDay() + 6) % 7; // 월요일 = 0
      return { label: WEEKDAYS[day], order: String(day) };
    }
    case "hour":
      return { label: `${b.start.slice(0, 2)}시`, order: b.start.slice(0, 2) };
    case "month":
      return { label: b.date.slice(0, 7), order: b.date.slice(0, 7) };
  }
}

function valueOf(measure: Measure, b: Booking): number {
  return measure === "count" ? 1 : (toMinutes(b.end) - toMinutes(b.start)) / 60;
}

export function bookingStats(bookings: Booking[], rooms: Room[], q: StatsQuery): StatsTable {
  const inRange = bookings.filter((b) => b.date >= q.from && b.date <= q.to);
  const labels = (dimension: Dimension) => {
    const seen = new Map<string, string>();
    for (const b of inRange) {
      const { label, order } = keyOf(dimension, b, rooms);
      seen.set(label, order);
    }
    return [...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([label]) => label);
  };
  const rows = labels(q.rows);
  const cols = labels(q.cols);
  const cells = rows.map(() => cols.map(() => 0));
  for (const b of inRange) {
    const i = rows.indexOf(keyOf(q.rows, b, rooms).label);
    const j = cols.indexOf(keyOf(q.cols, b, rooms).label);
    cells[i][j] += valueOf(q.measure, b);
  }
  const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
  return {
    rows,
    cols,
    cells,
    rowTotals: cells.map(sum),
    colTotals: cols.map((_, j) => sum(cells.map((row) => row[j]))),
    total: sum(cells.map(sum)),
  };
}
