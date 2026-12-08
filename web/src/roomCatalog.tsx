// 회의실 예약 도우미의 A2UI 카탈로그: 기본 카탈로그 + 전용 컴포넌트.
// 컴포넌트의 이름과 속성은 서버와 함께 쓰는 shared/room-catalog.ts가 정한다. 여기서는 그리는 법만 정한다.
import { createComponentImplementation } from "@a2ui/react";
import { Catalog, CommonSchemas } from "@a2ui/web_core/v0_9";
import { basicCatalog } from "@a2ui/web_core/v0_9/basic_catalog";
import {
  BOOKING_CALENDAR,
  ROOM_CATALOG_ID,
  ROOM_OPTION,
  bookingCalendarProps,
  roomOptionProps,
  type CalendarBooking,
} from "../../shared/room-catalog";
import { BookingCalendar } from "./BookingCalendar";

const RoomOptionApi = {
  name: ROOM_OPTION,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(roomOptionProps(CommonSchemas)),
};

// props는 데이터 바인딩이 풀린 값이다. action은 누르면 서버로 이벤트를 보내는 함수다.
const RoomOption = createComponentImplementation(RoomOptionApi, ({ props }) => (
  <div className="room-option">
    <div>
      <div className="room-name">{props.name}</div>
      <div className="room-meta">
        {props.floor} · 최대 {props.capacity}명
      </div>
    </div>
    <button type="button" onClick={() => void props.action()}>
      예약하기
    </button>
  </div>
));

const BookingCalendarApi = {
  name: BOOKING_CALENDAR,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(bookingCalendarProps(CommonSchemas)),
};

// 달 이동은 같은 surface의 데이터만 바뀐다. key로 달마다 새로 그려 열려 있던 상세 패널을 닫는다.
const BookingCalendarImpl = createComponentImplementation(BookingCalendarApi, ({ props }) => (
  <BookingCalendar
    key={props.month}
    month={props.month}
    highlight={typeof props.highlight === "string" ? props.highlight : null}
    bookings={Array.isArray(props.bookings) ? (props.bookings as CalendarBooking[]) : []}
    onPrev={() => void props.onPrev()}
    onNext={() => void props.onNext()}
  />
));

export const roomCatalog = new Catalog(
  ROOM_CATALOG_ID,
  "0.9",
  [...basicCatalog.components.values(), RoomOption, BookingCalendarImpl],
  [...basicCatalog.functions.values()],
  basicCatalog.themeSchema,
);
