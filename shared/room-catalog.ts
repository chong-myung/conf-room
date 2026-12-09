// 회의실 예약 도우미의 A2UI 카탈로그 정의. 서버(메시지 생성·검증)와 웹(렌더링)이 함께 쓴다.
// v0.9에서는 화면 하나가 카탈로그 하나만 쓰므로, 기본 카탈로그에 전용 컴포넌트를 더한 카탈로그를 따로 만든다.
//
// 이 폴더에는 node_modules가 없어서 패키지를 import할 수 없다. 그래서 A2UI의 공통 스키마(CommonSchemas)를
// 각 쪽에서 받아 속성을 만든다. 각 쪽은 결과를 web_core의 스키마에 이어 붙인다. web_core는 자기 zod(3)를 쓰므로 우리 zod로 감싸면 섞여서 깨진다.

/** 우리 카탈로그의 ID. 서버의 createSurface가 이 값을 보내고, 웹은 이 ID로 카탈로그를 고른다. */
export const ROOM_CATALOG_ID = "https://a2ui-room-booking.example/v0_9/catalog.json";

type Schemas = { DynamicString: unknown; DynamicValue: unknown; Action: unknown };

/** 빈 회의실 결과 목록: 제목과 회의실 줄들. 줄의 [예약하기]는 selected에 그 방 ID를 써 넣고 action을 보낸다. */
export const ROOM_LIST = "RoomList";

/** 목록의 rooms 데이터 한 건. */
export interface RoomSummary {
  id: string;
  name: string;
  floor: string;
  capacity: number;
}

export function roomListProps<S extends Schemas>(schemas: S): {
  title: S["DynamicString"];
  rooms: S["DynamicValue"];
  selected: S["DynamicString"];
  action: S["Action"];
} {
  return {
    title: schemas.DynamicString,
    rooms: schemas.DynamicValue, // RoomSummary[]
    selected: schemas.DynamicString, // 누른 줄의 방 ID. action의 context가 이 경로를 읽는다.
    action: schemas.Action,
  };
}

/** 예약 조건 폼: 날짜, 운영 시간 안의 시작 시간 버튼, 인원 스테퍼, 회의 시간 칩. 값은 데이터 모델에 양방향으로 묶인다. */
export const SEARCH_FORM = "SearchForm";

export function searchFormProps<S extends Schemas>(schemas: S): {
  title: S["DynamicString"];
  datetime: S["DynamicString"];
  attendees: S["DynamicString"];
  duration: S["DynamicString"];
  open: S["DynamicString"];
  close: S["DynamicString"];
  min: S["DynamicString"];
  action: S["Action"];
} {
  return {
    title: schemas.DynamicString,
    datetime: schemas.DynamicString, // "YYYY-MM-DDTHH:MM" 또는 ""
    attendees: schemas.DynamicString,
    duration: schemas.DynamicString, // 분
    open: schemas.DynamicString, // 운영 시작 HH:MM
    close: schemas.DynamicString, // 운영 끝 HH:MM
    min: schemas.DynamicString, // 서울 기준 지금 YYYY-MM-DDTHH:MM. 이보다 이른 시작은 고를 수 없다.
    action: schemas.Action,
  };
}

/** 월간 예약 달력. 날짜 칸에 그날 예약을 보여 주고, 예약을 누르면 달력 안에서 상세를 연다. 상세에서 예약을 취소할 수 있다. */
export const BOOKING_CALENDAR = "BookingCalendar";

/** 달력의 bookings 데이터 한 건. 상세 패널에 쓸 정보까지 함께 보낸다. */
export interface CalendarBooking {
  id: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string;
  room: string;
  floor: string;
  capacity: number;
  title: string; // 회의 제목
  booker: string; // 예약자 이름
}

export function bookingCalendarProps<S extends Schemas>(schemas: S): {
  month: S["DynamicString"];
  highlight: S["DynamicValue"];
  bookings: S["DynamicValue"];
  now: S["DynamicString"];
  canceling: S["DynamicString"];
  onPrev: S["Action"];
  onNext: S["Action"];
  onCancel: S["Action"];
} {
  return {
    month: schemas.DynamicString, // YYYY-MM
    highlight: schemas.DynamicValue, // 강조할 날짜 YYYY-MM-DD, 없으면 null
    bookings: schemas.DynamicValue, // CalendarBooking[]
    now: schemas.DynamicString, // 서울 기준 지금 YYYY-MM-DDTHH:MM. 이보다 일찍 시작한 예약은 취소할 수 없다.
    canceling: schemas.DynamicString, // 취소를 확정한 예약 ID. onCancel의 context가 이 경로를 읽는다.
    onPrev: schemas.Action,
    onNext: schemas.Action,
    onCancel: schemas.Action,
  };
}

/** 통계 기준 고르기 폼: 행 기준, 열 기준, 값, 기간. 값은 데이터 모델에 양방향으로 묶인다. */
export const STATS_FORM = "StatsForm";

/** 고를 수 있는 기준이나 값 하나. value는 서버가 정한 ID, label은 화면에 보일 이름이다. */
export interface StatsOption {
  value: string;
  label: string;
}

export function statsFormProps<S extends Schemas>(schemas: S): {
  title: S["DynamicString"];
  dimensions: S["DynamicValue"];
  measures: S["DynamicValue"];
  rows: S["DynamicString"];
  cols: S["DynamicString"];
  measure: S["DynamicString"];
  from: S["DynamicString"];
  to: S["DynamicString"];
  action: S["Action"];
} {
  return {
    title: schemas.DynamicString,
    dimensions: schemas.DynamicValue, // StatsOption[]: 행과 열로 고를 수 있는 기준
    measures: schemas.DynamicValue, // StatsOption[]: 칸에 넣을 값
    rows: schemas.DynamicString, // 고른 행 기준 ID 또는 ""
    cols: schemas.DynamicString, // 고른 열 기준 ID 또는 ""
    measure: schemas.DynamicString,
    from: schemas.DynamicString, // YYYY-MM-DD
    to: schemas.DynamicString, // YYYY-MM-DD
    action: schemas.Action,
  };
}

/** 이용 통계 표: 행 × 열의 값과 합계. [엑셀 다운로드]는 서버를 거치지 않고 화면의 표를 그대로 .xlsx로 받는다. */
export const STATS_TABLE = "StatsTable";

/**
 * 통계 표 그대로의 2차원 배열. 화면 표와 엑셀 시트가 같은 배열을 쓴다.
 * 첫 줄은 머리줄("행 기준 / 열 기준", 열 이름들, "합계"), 가운데 줄은 [행 이름, 값들, 행 합계], 마지막 줄은 ["합계", 열 합계들, 총합계]다.
 */
export type StatsGrid = (string | number)[][];

export function statsTableProps<S extends Schemas>(schemas: S): {
  title: S["DynamicString"];
  measure: S["DynamicString"];
  grid: S["DynamicValue"];
  fileName: S["DynamicString"];
} {
  return {
    title: schemas.DynamicString,
    measure: schemas.DynamicString, // 칸 값의 이름 (예: 예약 건수)
    grid: schemas.DynamicValue, // StatsGrid
    fileName: schemas.DynamicString, // 내려받을 파일 이름 (.xlsx)
  };
}
