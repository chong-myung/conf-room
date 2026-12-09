// 월간 예약 달력. 데이터는 서버가 보내고(shared/room-catalog.ts의 CalendarBooking),
// 예약을 눌렀을 때의 상세 패널은 서버 호출 없이 이 컴포넌트 안에서 연다.
// 상세의 [예약 취소]는 한 번 더 묻고, [취소 확정]을 눌러야 서버에 취소를 보낸다.
import { useState } from "react";
import type { CalendarBooking } from "../../shared/room-catalog";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

interface Props {
  month: string; // YYYY-MM
  highlight: string | null;
  bookings: CalendarBooking[];
  now: string; // 서울 기준 YYYY-MM-DDTHH:MM. 이보다 일찍 시작한 예약은 취소 버튼을 보이지 않는다.
  onPrev: () => void;
  onNext: () => void;
  onCancel: (bookingId: string) => void;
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

export function BookingCalendar({ month, highlight, bookings, now, onPrev, onNext, onCancel }: Props) {
  // ID로 들고 있어서, 취소되어 bookings에서 빠지면 상세 패널도 함께 닫힌다.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const selected = bookings.find((b) => b.id === selectedId) ?? null;
  const cancellable = selected !== null && `${selected.date}T${selected.start}` >= now;
  const [y, m] = month.split("-").map(Number);

  const select = (id: string | null) => {
    setSelectedId(id);
    setConfirming(false);
  };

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
                    onClick={() => select(b.id)}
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
            <button type="button" onClick={() => select(null)}>
              닫기
            </button>
          </div>
          <dl>
            <dt>제목</dt>
            <dd>{selected.title}</dd>
            <dt>예약자</dt>
            <dd>{selected.booker}</dd>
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
          {cancellable && (
            <div className="calendar-detail-actions">
              {confirming ? (
                <>
                  <span>이 예약을 취소할까요?</span>
                  <button type="button" className="danger" onClick={() => onCancel(selected.id)}>
                    취소 확정
                  </button>
                  <button type="button" onClick={() => setConfirming(false)}>
                    돌아가기
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirming(true)}>
                  예약 취소
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
