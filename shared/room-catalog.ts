// 회의실 예약 도우미의 A2UI 카탈로그 정의. 서버(메시지 생성·검증)와 웹(렌더링)이 함께 쓴다.
// v0.9에서는 화면 하나가 카탈로그 하나만 쓰므로, 기본 카탈로그에 전용 컴포넌트를 더한 카탈로그를 따로 만든다.
//
// 이 폴더에는 node_modules가 없어서 패키지를 import할 수 없다. 그래서 A2UI의 공통 스키마(CommonSchemas)를
// 각 쪽에서 받아 속성을 만든다. 각 쪽은 결과를 web_core의 스키마에 이어 붙인다. web_core는 자기 zod(3)를 쓰므로 우리 zod로 감싸면 섞여서 깨진다.

/** 우리 카탈로그의 ID. 서버의 createSurface가 이 값을 보내고, 웹은 이 ID로 카탈로그를 고른다. */
export const ROOM_CATALOG_ID = "https://a2ui-room-booking.example/v0_9/catalog.json";

/** 빈 회의실 결과의 한 줄: 이름, 층, 정원, 예약하기 버튼. */
export const ROOM_OPTION = "RoomOption";

type Schemas = { DynamicString: unknown; DynamicNumber: unknown; Action: unknown };

export function roomOptionProps<S extends Schemas>(schemas: S): {
  name: S["DynamicString"];
  floor: S["DynamicString"];
  capacity: S["DynamicNumber"];
  action: S["Action"];
} {
  return {
    name: schemas.DynamicString,
    floor: schemas.DynamicString,
    capacity: schemas.DynamicNumber,
    action: schemas.Action,
  };
}

/** 월간 예약 달력. 날짜 칸에 그날 예약을 보여 주고, 예약을 누르면 달력 안에서 상세를 연다. */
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
}

type CalendarSchemas = Schemas & { DynamicValue: unknown };

export function bookingCalendarProps<S extends CalendarSchemas>(schemas: S): {
  month: S["DynamicString"];
  highlight: S["DynamicValue"];
  bookings: S["DynamicValue"];
  onPrev: S["Action"];
  onNext: S["Action"];
} {
  return {
    month: schemas.DynamicString, // YYYY-MM
    highlight: schemas.DynamicValue, // 강조할 날짜 YYYY-MM-DD, 없으면 null
    bookings: schemas.DynamicValue, // CalendarBooking[]
    onPrev: schemas.Action,
    onNext: schemas.Action,
  };
}
