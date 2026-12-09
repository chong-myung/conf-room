// 서버가 미리 정해 둔 A2UI v0.9 화면 템플릿.
// 각 함수는 "새 surface 하나"를 만드는 메시지 3개를 돌려준다:
//   createSurface → updateComponents(화면 구조) → updateDataModel(화면에 들어갈 데이터)
import type { A2uiMessage } from "@a2ui/web_core/v0_9";
import { CLOSE, OPEN, type Booking, type BookingInfo, type Criteria, type Room } from "../domain/rooms.js";
import { formatDate } from "../time.js";
import { DIMENSIONS, MEASURES, type StatsQuery, type StatsTable } from "../domain/stats.js";
import {
  BOOKING_CALENDAR,
  ROOM_CATALOG_ID,
  ROOM_LIST,
  SEARCH_FORM,
  STATS_FORM,
  STATS_TABLE,
  type CalendarBooking,
  type RoomSummary,
  type StatsOption,
  type StatsGrid,
} from "../../../shared/room-catalog.js";

const VERSION = "v0.9" as const;

/** 화면 이름(액션 이름). 클라이언트 버튼이 이 이름으로 서버에 이벤트를 보낸다. */
export const Actions = {
  search: "search_rooms",
  select: "select_room",
  confirm: "confirm_booking",
  cancel: "cancel",
  month: "show_month",
  cancelBooking: "cancel_booking",
  stats: "show_stats",
} as const;

type Component = { id: string; component: string; [prop: string]: unknown };

let surfaceSeq = 0;

function surface(kind: string, components: Component[], data: Record<string, unknown> = {}): A2uiMessage[] {
  const surfaceId = `${kind}-${++surfaceSeq}`;
  return [
    { version: VERSION, createSurface: { surfaceId, catalogId: ROOM_CATALOG_ID } },
    { version: VERSION, updateComponents: { surfaceId, components } },
    { version: VERSION, updateDataModel: { surfaceId, path: "/", value: data } },
  ] as A2uiMessage[];
}

/** 라벨이 있는 버튼 = Button + 자식 Text 두 개의 컴포넌트. */
function button(id: string, label: string, action: string, context: Record<string, unknown>, primary = false): Component[] {
  return [
    {
      id,
      component: "Button",
      child: `${id}-label`,
      ...(primary ? { variant: "primary" } : {}),
      action: { event: { name: action, context } },
    },
    { id: `${id}-label`, component: "Text", text: label },
  ];
}

function describe(c: Criteria): string {
  return `${formatDate(c.date)} ${c.start}~${c.end} · ${c.attendees}명`;
}

/** 안내 문구만 있는 카드. */
export function messageCard(text: string): A2uiMessage[] {
  return surface("message", [
    { id: "root", component: "Card", child: "text" },
    { id: "text", component: "Text", text },
  ]);
}

export interface FormValues {
  datetime: string; // "YYYY-MM-DDTHH:MM" 또는 ""
  attendees: string;
  duration: string; // 분
}

/**
 * 조건 입력 폼 (전용 컴포넌트 하나). 입력값은 데이터 모델(/datetime 등)에 양방향 바인딩되고,
 * [빈 회의실 찾기]를 누르면 그 값이 액션 context에 담겨 서버로 간다.
 */
export function searchForm(title: string, values: FormValues, min: string): A2uiMessage[] {
  return surface(
    "form",
    [
      {
        id: "root",
        component: SEARCH_FORM,
        title,
        datetime: { path: "/datetime" },
        attendees: { path: "/attendees" },
        duration: { path: "/duration" },
        open: OPEN,
        close: CLOSE,
        min,
        action: {
          event: {
            name: Actions.search,
            context: { datetime: { path: "/datetime" }, attendees: { path: "/attendees" }, duration: { path: "/duration" } },
          },
        },
      },
    ],
    { ...values },
  );
}

/** 검색 결과 (전용 컴포넌트 하나). 줄의 [예약하기]는 /selected에 방 ID를 써 넣고 select 액션을 보낸다. */
export function searchResults(c: Criteria, rooms: Room[]): A2uiMessage[] {
  const summaries: RoomSummary[] = rooms.map((r) => ({ id: r.id, name: r.name, floor: r.floor, capacity: r.capacity }));
  return surface(
    "results",
    [
      {
        id: "root",
        component: ROOM_LIST,
        title: `예약 가능한 회의실 · ${describe(c)}`,
        rooms: { path: "/rooms" },
        selected: { path: "/selected" },
        action: { event: { name: Actions.select, context: { roomId: { path: "/selected" }, ...c } } },
      },
    ],
    { rooms: summaries, selected: "" },
  );
}

/** 데이터 모델의 path 값이 비어 있지 않아야 한다는 A2UI 검사. */
function required(path: string, message: string) {
  return { condition: { call: "required", args: { value: { path } } }, message };
}

/**
 * 예약 확인 화면. 회의 제목과 예약자는 데이터 모델(/title, /booker)에 묶인 입력칸이고,
 * [예약 확정]은 두 칸이 다 차야 켜지며 그 값을 액션 context에 담아 보낸다. notice는 서버가 돌려보낼 때의 안내다.
 */
export function confirmCard(c: Criteria, room: Room, info: BookingInfo = { title: "", booker: "" }, notice?: string): A2uiMessage[] {
  return surface(
    "confirm",
    [
      { id: "root", component: "Card", child: "col" },
      { id: "col", component: "Column", children: ["title", "detail", ...(notice ? ["notice"] : []), "meeting-title", "booker", "buttons"] },
      { id: "title", component: "Text", text: "이대로 예약할까요?", variant: "h4" },
      { id: "detail", component: "Text", text: `**${room.name}** (${room.floor}) · ${describe(c)}` },
      ...(notice ? [{ id: "notice", component: "Text", text: notice }] : []),
      { id: "meeting-title", component: "TextField", label: "회의 제목", value: { path: "/title" }, checks: [required("/title", "회의 제목을 입력해 주세요.")] },
      { id: "booker", component: "TextField", label: "예약자", value: { path: "/booker" }, checks: [required("/booker", "예약자를 입력해 주세요.")] },
      { id: "buttons", component: "Row", children: ["confirm", "cancel"] },
      {
        id: "confirm",
        component: "Button",
        child: "confirm-label",
        variant: "primary",
        checks: [required("/title", "회의 제목을 입력해 주세요."), required("/booker", "예약자를 입력해 주세요.")],
        action: { event: { name: Actions.confirm, context: { roomId: room.id, ...c, title: { path: "/title" }, booker: { path: "/booker" } } } },
      },
      { id: "confirm-label", component: "Text", text: "예약 확정" },
      ...button("cancel", "취소", Actions.cancel, {}),
    ],
    { ...info },
  );
}

/**
 * 월간 예약 달력 (전용 컴포넌트 하나). 이전/다음 달 버튼은 서버에 그 달을 요청하고, 서버는 calendarUpdate로 답한다.
 * 상세의 [취소 확정]은 /canceling에 예약 ID를 써 넣고 취소 액션을 보낸다. 서버는 이것도 calendarUpdate로 답한다.
 */
export function bookingCalendar(month: string, highlight: string | null, bookings: CalendarBooking[], now: string): A2uiMessage[] {
  return surface(
    "calendar",
    [
      {
        id: "root",
        component: BOOKING_CALENDAR,
        month: { path: "/month" },
        highlight: { path: "/highlight" },
        bookings: { path: "/bookings" },
        onPrev: { event: { name: Actions.month, context: { month: { path: "/prev" } } } },
        onNext: { event: { name: Actions.month, context: { month: { path: "/next" } } } },
        now: { path: "/now" },
        canceling: { path: "/canceling" },
        onCancel: {
          event: {
            name: Actions.cancelBooking,
            context: { bookingId: { path: "/canceling" }, month: { path: "/month" }, highlight: { path: "/highlight" } },
          },
        },
      },
    ],
    calendarData(month, highlight, bookings, now),
  );
}

/** 이미 그려진 달력(surfaceId)의 데이터만 바꾼다. 새 카드 없이 그 자리에서 다른 달로 바뀐다. */
export function calendarUpdate(surfaceId: string, month: string, highlight: string | null, bookings: CalendarBooking[], now: string): A2uiMessage[] {
  return [{ version: VERSION, updateDataModel: { surfaceId, path: "/", value: calendarData(month, highlight, bookings, now) } }] as A2uiMessage[];
}

function calendarData(month: string, highlight: string | null, bookings: CalendarBooking[], now: string) {
  return { month, highlight, prev: shiftMonth(month, -1), next: shiftMonth(month, 1), bookings, now, canceling: "" };
}

/** "2026-12", +1 → "2027-01" */
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 예약 완료 화면. */
export function doneCard(booking: Booking, room: Room, attendees: number): A2uiMessage[] {
  const c: Criteria = { date: booking.date, start: booking.start, end: booking.end, attendees };
  return messageCard(`✅ 예약 완료 (${booking.id})\n\n**${room.name}** (${room.floor}) · ${describe(c)}\n\n${booking.title} · 예약자 ${booking.booker}`);
}

/** 통계 기준을 고르는 폼에 채워 둘 값. 아직 고르지 않은 기준은 "". */
export interface StatsFormValues {
  rows: string;
  cols: string;
  measure: string;
  from: string;
  to: string;
}

const options = (labels: Record<string, string>): StatsOption[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** 통계 기준 고르기 폼 (전용 컴포넌트 하나). [통계 보기]를 누르면 고른 값이 액션 context에 담겨 서버로 간다. */
export function statsForm(title: string, values: StatsFormValues): A2uiMessage[] {
  const field = (name: keyof StatsFormValues) => ({ path: `/${name}` });
  return surface(
    "stats-form",
    [
      {
        id: "root",
        component: STATS_FORM,
        title,
        dimensions: { path: "/dimensions" },
        measures: { path: "/measures" },
        rows: field("rows"),
        cols: field("cols"),
        measure: field("measure"),
        from: field("from"),
        to: field("to"),
        action: {
          event: {
            name: Actions.stats,
            context: { rows: field("rows"), cols: field("cols"), measure: field("measure"), from: field("from"), to: field("to") },
          },
        },
      },
    ],
    { ...values, dimensions: options(DIMENSIONS), measures: options(MEASURES) },
  );
}

/** 이용 통계 표 (전용 컴포넌트 하나). 예약이 없으면 머리줄과 합계 줄만 있는 표가 된다. */
export function statsTable(q: StatsQuery, t: StatsTable): A2uiMessage[] {
  const rowHeader = DIMENSIONS[q.rows];
  const colHeader = DIMENSIONS[q.cols];
  const grid: StatsGrid = [
    [`${rowHeader} / ${colHeader}`, ...t.cols, "합계"],
    ...t.rows.map((r, i) => [r, ...t.cells[i], t.rowTotals[i]]),
    ["합계", ...t.colTotals, t.total],
  ];
  return surface(
    "stats",
    [{ id: "root", component: STATS_TABLE, title: { path: "/title" }, measure: { path: "/measure" }, grid: { path: "/grid" }, fileName: { path: "/fileName" } }],
    {
      title: `회의실 이용 통계 · ${q.from} ~ ${q.to} · ${rowHeader} × ${colHeader}`,
      measure: MEASURES[q.measure],
      grid,
      fileName: `회의실-이용통계_${q.from}_${q.to}_${rowHeader}x${colHeader}.xlsx`,
    },
  );
}
