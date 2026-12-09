// 회의실 예약 도우미의 A2UI 카탈로그: 기본 카탈로그 + 전용 컴포넌트.
// 컴포넌트의 이름과 속성은 서버와 함께 쓰는 shared/room-catalog.ts가 정한다. 여기서는 그리는 법만 정한다.
import { createComponentImplementation } from "@a2ui/react";
import { Catalog, CommonSchemas } from "@a2ui/web_core/v0_9";
import { basicCatalog } from "@a2ui/web_core/v0_9/basic_catalog";
import {
  BOOKING_CALENDAR,
  ROOM_CATALOG_ID,
  ROOM_LIST,
  SEARCH_FORM,
  STATS_FORM,
  STATS_TABLE,
  bookingCalendarProps,
  roomListProps,
  searchFormProps,
  statsFormProps,
  statsTableProps,
  type CalendarBooking,
  type RoomSummary,
  type StatsOption,
  type StatsGrid,
} from "../../shared/room-catalog";
import { BookingCalendar } from "./BookingCalendar";
import { SearchForm } from "./SearchForm";
import { StatsForm } from "./StatsForm";
import { StatsTable } from "./StatsTable";

const RoomListApi = {
  name: ROOM_LIST,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(roomListProps(CommonSchemas)),
};

// props는 데이터 바인딩이 풀린 값이다. action은 누르면 서버로 이벤트를 보내는 함수이고,
// 그 context는 누른 순간의 데이터 모델을 읽는다. 그래서 setSelected로 방 ID를 먼저 써 넣고 action을 부른다.
const RoomList = createComponentImplementation(RoomListApi, ({ props }) => {
  const rooms = Array.isArray(props.rooms) ? (props.rooms as RoomSummary[]) : [];
  return (
    <section className="room-list" aria-label={props.title}>
      <h4>{props.title}</h4>
      <ul>
        {rooms.map((room) => (
          <li key={room.id} className="room-option">
            <div>
              <div className="room-name">{room.name}</div>
              <div className="room-meta">
                {room.floor} · 최대 {room.capacity}명
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                props.setSelected(room.id);
                void props.action();
              }}
            >
              예약하기
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
});

const SearchFormApi = {
  name: SEARCH_FORM,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(searchFormProps(CommonSchemas)),
};

const SearchFormImpl = createComponentImplementation(SearchFormApi, ({ props }) => (
  <SearchForm
    title={props.title}
    datetime={props.datetime ?? ""}
    attendees={props.attendees ?? ""}
    duration={props.duration ?? ""}
    open={props.open}
    close={props.close}
    min={props.min}
    setDatetime={props.setDatetime}
    setAttendees={props.setAttendees}
    setDuration={props.setDuration}
    onSubmit={() => void props.action()}
  />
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
    now={props.now ?? ""}
    onPrev={() => void props.onPrev()}
    onNext={() => void props.onNext()}
    onCancel={(bookingId) => {
      // 액션의 context가 /canceling을 읽으므로 예약 ID를 먼저 써 넣는다 (RoomList의 selected와 같은 방식).
      props.setCanceling(bookingId);
      void props.onCancel();
    }}
  />
));

const StatsFormApi = {
  name: STATS_FORM,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(statsFormProps(CommonSchemas)),
};

const options = (value: unknown) => (Array.isArray(value) ? (value as StatsOption[]) : []);

const StatsFormImpl = createComponentImplementation(StatsFormApi, ({ props }) => (
  <StatsForm
    title={props.title}
    dimensions={options(props.dimensions)}
    measures={options(props.measures)}
    rows={props.rows ?? ""}
    cols={props.cols ?? ""}
    measure={props.measure ?? ""}
    from={props.from ?? ""}
    to={props.to ?? ""}
    setRows={props.setRows}
    setCols={props.setCols}
    setMeasure={props.setMeasure}
    setFrom={props.setFrom}
    setTo={props.setTo}
    onSubmit={() => void props.action()}
  />
));

const StatsTableApi = {
  name: STATS_TABLE,
  schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(statsTableProps(CommonSchemas)),
};

const StatsTableImpl = createComponentImplementation(StatsTableApi, ({ props }) => (
  <StatsTable
    title={props.title}
    measure={props.measure}
    grid={Array.isArray(props.grid) ? (props.grid as StatsGrid) : []}
    fileName={props.fileName}
  />
));

export const roomCatalog = new Catalog(
  ROOM_CATALOG_ID,
  "0.9",
  [...basicCatalog.components.values(), RoomList, SearchFormImpl, BookingCalendarImpl, StatsFormImpl, StatsTableImpl],
  [...basicCatalog.functions.values()],
  basicCatalog.themeSchema,
);
