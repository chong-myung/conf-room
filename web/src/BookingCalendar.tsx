// 월간 예약 달력. 데이터는 서버가 보내고(shared/room-catalog.ts의 CalendarBooking),
// 예약을 눌렀을 때의 상세 패널은 서버 호출 없이 이 컴포넌트 안에서 연다.
import { useState } from "react";
import type { CalendarBooking } from "../../shared/room-catalog";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

interface Props {
  month: string; // YYYY-MM
  highlight: string | null;
  bookings: CalendarBooking[];
  onPrev: () => void;
  onNext: () => void;
}

/** "2026-12-08" → "12월 8일(화)" */
function formatDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${WEEKDAYS[d.getUTCDay()]})`;
}

/** 달의 칸: 첫 주의 앞쪽 빈칸(null) + 1일부터 말일까지의 날짜. */
function monthCells(month: string): (string | null)[] {
  const [y, m] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dates = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  return [...Array<null>(firstWeekday).fill(null), ...dates];
}

export function BookingCalendar({ month, highlight, bookings, onPrev, onNext }: Props) {
  const [selected, setSelected] = useState<CalendarBooking | null>(null);
  const [y, m] = month.split("-").map(Number);

  return (
    <div className="calendar">
      <div className="calendar-header">
        <button type="button" aria-label="이전 달" onClick={onPrev}>
          ◀
        </button>
        <h4>
          {y}년 {m}월 예약 현황 · {bookings.length}건
        </h4>
        <button type="button" aria-label="다음 달" onClick={onNext}>
          ▶
        </button>
      </div>
      <div className="calendar-grid" role="grid" aria-label={`${y}년 ${m}월`}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="calendar-weekday" role="columnheader">
            {w}
          </div>
        ))}
        {monthCells(month).map((date, i) =>
          date === null ? (
            <div key={`blank-${i}`} className="calendar-cell blank" />
          ) : (
            <div key={date} className={`calendar-cell${date === highlight ? " highlight" : ""}`} role="gridcell" aria-label={formatDate(date)}>
              <div className="calendar-day">{Number(date.slice(8))}</div>
              {bookings
                .filter((b) => b.date === date)
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`calendar-booking${selected?.id === b.id ? " selected" : ""}`}
                    onClick={() => setSelected(b)}
                  >
                    {b.start} {b.room}
                  </button>
                ))}
            </div>
          ),
        )}
      </div>
      {selected && (
        <section className="calendar-detail" aria-label="예약 상세">
          <div className="calendar-detail-header">
            <strong>예약 상세 · {selected.id}</strong>
            <button type="button" onClick={() => setSelected(null)}>
              닫기
            </button>
          </div>
          <dl>
            <dt>회의실</dt>
            <dd>
              {selected.room} ({selected.floor}) · 최대 {selected.capacity}명
            </dd>
            <dt>날짜</dt>
            <dd>{formatDate(selected.date)}</dd>
            <dt>시간</dt>
            <dd>
              {selected.start}~{selected.end}
            </dd>
          </dl>
        </section>
      )}
    </div>
  );
}
