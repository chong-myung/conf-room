// 서버가 미리 정해 둔 A2UI v0.9 화면 템플릿.
// 각 함수는 "새 surface 하나"를 만드는 메시지 3개를 돌려준다:
//   createSurface → updateComponents(화면 구조) → updateDataModel(화면에 들어갈 데이터)
import type { A2uiMessage } from "@a2ui/web_core/v0_9";
import { type Booking, type Criteria, type Room } from "../domain/rooms.js";
import { formatDate } from "../time.js";
import { BOOKING_CALENDAR, ROOM_CATALOG_ID, ROOM_OPTION, type CalendarBooking } from "../../../shared/room-catalog.js";

const VERSION = "v0.9" as const;

/** 화면 이름(액션 이름). 클라이언트 버튼이 이 이름으로 서버에 이벤트를 보낸다. */
export const Actions = {
  search: "search_rooms",
  select: "select_room",
  confirm: "confirm_booking",
  cancel: "cancel",
  month: "show_month",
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
 * 조건 입력 폼. 입력값은 데이터 모델(/datetime 등)에 양방향 바인딩되고,
 * [검색] 버튼을 누르면 그 값이 액션 context에 담겨 서버로 간다.
 */
export function searchForm(title: string, values: FormValues): A2uiMessage[] {
  return surface(
    "form",
    [
      { id: "root", component: "Card", child: "col" },
      { id: "col", component: "Column", children: ["title", "when", "attendees", "duration", "submit"] },
      { id: "title", component: "Text", text: title, variant: "h4" },
      { id: "when", component: "DateTimeInput", label: "날짜와 시작 시간", enableDate: true, enableTime: true, value: { path: "/datetime" } },
      { id: "attendees", component: "TextField", label: "참석 인원", variant: "number", value: { path: "/attendees" } },
      { id: "duration", component: "TextField", label: "회의 시간(분)", variant: "number", value: { path: "/duration" } },
      ...button(
        "submit",
        "빈 회의실 찾기",
        Actions.search,
        { datetime: { path: "/datetime" }, attendees: { path: "/attendees" }, duration: { path: "/duration" } },
        true,
      ),
    ],
    { ...values },
  );
}

/** 검색 결과. 회의실 목록은 List 템플릿으로 데이터(/rooms) 개수만큼 반복해서 그린다. */
export function searchResults(c: Criteria, rooms: Room[]): A2uiMessage[] {
  return surface(
    "results",
    [
      { id: "root", component: "Card", child: "col" },
      { id: "col", component: "Column", children: ["title", "rooms"] },
      { id: "title", component: "Text", text: `예약 가능한 회의실 · ${describe(c)}`, variant: "h4" },
      { id: "rooms", component: "List", children: { componentId: "room-row", path: "/rooms" } },
      // 아래는 목록의 "한 줄" 템플릿(전용 컴포넌트). path가 "/"로 시작하지 않으면 각 항목 기준 상대 경로다.
      {
        id: "room-row",
        component: ROOM_OPTION,
        name: { path: "name" },
        floor: { path: "floor" },
        capacity: { path: "capacity" },
        action: { event: { name: Actions.select, context: { roomId: { path: "id" }, ...c } } },
      },
    ],
    { rooms: rooms.map((r) => ({ id: r.id, name: r.name, floor: r.floor, capacity: r.capacity })) },
  );
}

/** 예약 확인 화면. */
export function confirmCard(c: Criteria, room: Room): A2uiMessage[] {
  return surface("confirm", [
    { id: "root", component: "Card", child: "col" },
    { id: "col", component: "Column", children: ["title", "detail", "buttons"] },
    { id: "title", component: "Text", text: "이대로 예약할까요?", variant: "h4" },
    { id: "detail", component: "Text", text: `**${room.name}** (${room.floor}) · ${describe(c)}` },
    { id: "buttons", component: "Row", children: ["confirm", "cancel"] },
    ...button("confirm", "예약 확정", Actions.confirm, { roomId: room.id, ...c }, true),
    ...button("cancel", "취소", Actions.cancel, {}),
  ]);
}

/** 월간 예약 달력 (전용 컴포넌트 하나). 이전/다음 달 버튼은 서버에 그 달을 요청하고, 서버는 calendarUpdate로 답한다. */
export function bookingCalendar(month: string, highlight: string | null, bookings: CalendarBooking[]): A2uiMessage[] {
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
      },
    ],
    calendarData(month, highlight, bookings),
  );
}

/** 이미 그려진 달력(surfaceId)의 데이터만 바꾼다. 새 카드 없이 그 자리에서 다른 달로 바뀐다. */
export function calendarUpdate(surfaceId: string, month: string, highlight: string | null, bookings: CalendarBooking[]): A2uiMessage[] {
  return [{ version: VERSION, updateDataModel: { surfaceId, path: "/", value: calendarData(month, highlight, bookings) } }] as A2uiMessage[];
}

function calendarData(month: string, highlight: string | null, bookings: CalendarBooking[]) {
  return { month, highlight, prev: shiftMonth(month, -1), next: shiftMonth(month, 1), bookings };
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
  return messageCard(`✅ 예약 완료 (${booking.id})\n\n**${room.name}** (${room.floor}) · ${describe(c)}`);
}
