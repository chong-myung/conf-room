// 회의실 목업 데이터와 예약 로직. 나중에 사내 예약 시스템 API로 교체할 부분이다.
import { bookingStats, type StatsQuery, type StatsTable } from "./stats.js";

export interface Room {
  id: string;
  name: string;
  capacity: number;
  floor: string;
}

/** 검색·예약 조건. 시간은 "HH:MM", 날짜는 "YYYY-MM-DD". */
export interface Criteria {
  date: string;
  start: string;
  end: string;
  attendees: number;
}

export interface Booking {
  id: string;
  roomId: string;
  date: string;
  start: string;
  end: string;
  /** 회의 제목 */
  title: string;
  /** 예약한 사람의 이름. 로그인이 없어 사용자가 적은 이름 그대로다. */
  booker: string;
}

/** 예약할 때 사용자가 적는 정보. */
export type BookingInfo = Pick<Booking, "title" | "booker">;

export const ROOMS: Room[] = [
  { id: "A", name: "회의실 A", capacity: 4, floor: "3층" },
  { id: "B", name: "회의실 B", capacity: 6, floor: "3층" },
  { id: "C", name: "회의실 C", capacity: 8, floor: "4층" },
  { id: "D", name: "대회의실", capacity: 20, floor: "5층" },
];

export const OPEN = "09:00";
export const CLOSE = "18:00";

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function addMinutes(hhmm: string, minutes: number): string {
  const total = toMinutes(hhmm) + minutes;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 조건이 운영 시간 안에 있는지 확인한다. 문제가 있으면 사유를, 없으면 null을 돌려준다. */
export function checkHours(c: Criteria): string | null {
  if (toMinutes(c.start) >= toMinutes(c.end)) return "종료 시간이 시작 시간보다 늦어야 해요.";
  if (toMinutes(c.start) < toMinutes(OPEN) || toMinutes(c.end) > toMinutes(CLOSE)) {
    return `회의실은 ${OPEN}~${CLOSE} 사이에만 예약할 수 있어요.`;
  }
  return null;
}

export class RoomService {
  private bookings: Booking[];
  private nextId = 1;

  constructor(
    private readonly rooms: Room[] = ROOMS,
    seed: Booking[] = [],
  ) {
    this.bookings = [...seed];
  }

  getRoom(id: string): Room | undefined {
    return this.rooms.find((r) => r.id === id);
  }

  /** 인원을 수용할 수 있고 해당 시간에 비어 있는 회의실 (작은 방부터). */
  findAvailable(c: Criteria): Room[] {
    return this.rooms
      .filter((r) => r.capacity >= c.attendees && this.isFree(r.id, c))
      .sort((a, b) => a.capacity - b.capacity);
  }

  /** 한 달(YYYY-MM)의 예약을 날짜·시간순으로. */
  listBookingsInMonth(month: string): Booking[] {
    return this.bookings
      .filter((b) => b.date.startsWith(`${month}-`))
      .sort((a, b) => a.date.localeCompare(b.date) || toMinutes(a.start) - toMinutes(b.start) || a.roomId.localeCompare(b.roomId));
  }

  /** 기간 안의 예약을 행 기준 × 열 기준으로 센 통계 표. */
  stats(q: StatsQuery): StatsTable {
    return bookingStats(this.bookings, this.rooms, q);
  }

  book(roomId: string, c: Criteria, info: BookingInfo): Booking | null {
    const room = this.getRoom(roomId);
    if (!room || room.capacity < c.attendees || checkHours(c) || !this.isFree(roomId, c)) return null;
    const booking: Booking = { id: `BK-${this.nextId++}`, roomId, date: c.date, start: c.start, end: c.end, ...info };
    this.bookings.push(booking);
    return booking;
  }

  getBooking(id: string): Booking | undefined {
    return this.bookings.find((b) => b.id === id);
  }

  /** 예약을 지운다. 지운 예약을, 없으면 null을 돌려준다. */
  cancel(id: string): Booking | null {
    const index = this.bookings.findIndex((b) => b.id === id);
    if (index < 0) return null;
    return this.bookings.splice(index, 1)[0];
  }

  private isFree(roomId: string, c: Criteria): boolean {
    return !this.bookings.some(
      (b) =>
        b.roomId === roomId &&
        b.date === c.date &&
        toMinutes(b.start) < toMinutes(c.end) &&
        toMinutes(c.start) < toMinutes(b.end),
    );
  }
}
