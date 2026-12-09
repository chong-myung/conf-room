import { describe, expect, it } from "vitest";
import { MessageProcessor } from "@a2ui/web_core";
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
} from "../../shared/room-catalog.js";
import type { A2uiMessage } from "@a2ui/web_core/v0_9";
import { BookingAgent, type ClientAction } from "./agent.js";
import { addMinutes, RoomService } from "./domain/rooms.js";
import type { ChatModel, ModelTurn, TranscriptEntry } from "./llm/chat.js";
import { Actions } from "./ui/templates.js";

/** 웹과 같은 카탈로그(기본 + 전용 컴포넌트)로 서버 메시지를 검증한다. */
const roomCatalog = new Catalog(
  ROOM_CATALOG_ID,
  "0.9",
  [
    ...basicCatalog.components.values(),
    { name: ROOM_LIST, schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(roomListProps(CommonSchemas)) },
    { name: SEARCH_FORM, schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(searchFormProps(CommonSchemas)) },
    { name: BOOKING_CALENDAR, schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(bookingCalendarProps(CommonSchemas)) },
    { name: STATS_FORM, schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(statsFormProps(CommonSchemas)) },
    { name: STATS_TABLE, schema: CommonSchemas.ComponentCommon.omit({ id: true }).extend(statsTableProps(CommonSchemas)) },
  ],
  [...basicCatalog.functions.values()],
  basicCatalog.themeSchema,
);

/** LLM 대신 정해진 턴을 차례로 돌려주고, 받은 대화 기록을 남기는 가짜 모델. */
function scripted(...turns: Array<ModelTurn | "refused">) {
  const seen: TranscriptEntry[][] = [];
  const model: ChatModel = {
    respond: async (transcript) => {
      seen.push([...transcript]);
      const next = turns[seen.length - 1];
      if (next === undefined) throw new Error("no scripted turn left");
      return next === "refused" ? { kind: "refused" } : { kind: "turn", turn: next, raw: [{ type: "text", text: `raw-${seen.length}` }] };
    },
  };
  return { model, seen };
}
const reply = (text: string): ModelTurn => ({ text, calls: [] });
const tool = (name: string, input: unknown, id = `call-${name}`): ModelTurn => ({ text: null, calls: [{ id, name, input }] });
const search = (input: Partial<Record<"date" | "startTime" | "durationMinutes" | "attendees", unknown>>) =>
  tool("search_rooms", { date: null, startTime: null, durationMinutes: null, attendees: null, ...input });

/** 공식 A2UI 렌더러 코어로 메시지를 처리해 스펙 위반이 없는지 확인하고, surface 종류를 돌려준다. */
function render(messages: A2uiMessage[]) {
  const processor = new MessageProcessor([roomCatalog]);
  expect(processor.processMessagesWithErrors(messages)).toEqual([]);
  return [...processor.getSurfaces().keys()].map((id) => id.split("-")[0]);
}

/** 메시지에서 특정 액션 버튼의 context를 꺼낸다 (데이터 바인딩 없는 literal 값만). */
function actionContext(messages: A2uiMessage[], name: string): Record<string, unknown> {
  for (const m of messages) {
    if (!("updateComponents" in m)) continue;
    for (const c of m.updateComponents.components as Array<Record<string, any>>) {
      if (c.action?.event?.name === name) return c.action.event.context ?? {};
    }
  }
  throw new Error(`action ${name} not found`);
}

const surfaceIdOf = (msgs: A2uiMessage[]) => (msgs.find((m) => "createSurface" in m) as any).createSurface.surfaceId as string;
const dataOf = (msgs: A2uiMessage[]) => (msgs.find((m) => "updateDataModel" in m) as any).updateDataModel.value;
const S = "session-1";
/** 테스트의 지금: 서울 2026-12-08 12:00. 실제 시계를 쓰면 날짜가 지나며 결과가 바뀐다. */
const NOW = () => new Date("2026-12-08T03:00:00Z");
/** 확인 카드의 입력칸에 사용자가 적었다고 치는 제목과 예약자. */
const INFO = { title: "주간회의", booker: "김철수" };
const rootOf = (msgs: A2uiMessage[]) => (msgs.find((m) => "updateComponents" in m) as any).updateComponents.components[0];

describe("일반 대화", () => {
  it("예약과 무관한 질문에는 말풍선 답변만 하고 화면은 그리지 않는다", async () => {
    const { model, seen } = scripted(reply("점심으로는 국밥 어떠세요?"));
    const agent = new BookingAgent(model, new RoomService(), () => new Date("2026-12-08T03:00:00Z"));
    const result = await agent.handleText(S, "점심 뭐 먹지?");
    expect(result).toEqual({ reply: "점심으로는 국밥 어떠세요?", messages: [] });
    expect(seen[0]).toEqual([{ role: "user", text: "[기준 날짜: 2026-12-08 (화)]\n점심 뭐 먹지?" }]);
  });

  it("다음 요청에 앞선 대화, 도구 결과, 화면 버튼 동작이 순서대로 들어간다", async () => {
    const { model, seen } = scripted(search({ date: "2026-12-09", startTime: "10:00", attendees: 4 }), reply("네, 방금 회의실 A를 잡으셨어요."));
    const agent = new BookingAgent(model, new RoomService(), NOW);

    const first = await agent.handleText(S, "내일 10시 4명");
    await agent.handleAction(S, { name: Actions.confirm, context: { ...actionContext(first.messages, Actions.select), roomId: "A", ...INFO } });
    await agent.handleText(S, "방금 뭐 예약했지?");

    expect(seen[1].map((e) => e.role)).toEqual(["user", "assistant", "tool_result", "note", "user"]);
    expect(seen[1][2]).toMatchObject({ role: "tool_result", callId: "call-search_rooms" });
    expect((seen[1][2] as { text: string }).text).toContain("회의실 A, 회의실 B, 회의실 C, 대회의실");
    expect((seen[1][3] as { text: string }).text).toContain("회의실 A 예약 확정 (BK-1");
    // 앞선 항목은 처음 보낸 그대로다 (기록은 덧붙이기만 한다).
    expect(seen[1].slice(0, 1)).toEqual(seen[0]);
  });

  it("거절된 요청은 사과 문구를 보이고 기록에 남기지 않는다", async () => {
    const { model } = scripted("refused");
    const agent = new BookingAgent(model, new RoomService(), NOW);
    expect(await agent.handleText(S, "...")).toEqual({ reply: "죄송해요, 그 요청에는 답할 수 없어요.", messages: [] });
    expect(agent.transcript(S)).toEqual([]);
  });

  it("세션마다 기록이 따로다", async () => {
    const { model, seen } = scripted(reply("a"), reply("b"));
    const agent = new BookingAgent(model, new RoomService(), NOW);
    await agent.handleText("s1", "안녕");
    await agent.handleText("s2", "안녕");
    expect(seen[1]).toHaveLength(1);
  });
});

describe("search_rooms 도구", () => {
  it("조건이 다 있으면 인원을 수용하는 빈 방 목록을 그린다", async () => {
    const { model } = scripted(search({ date: "2026-12-09", startTime: "15:00", attendees: 5 }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "내일 3시 5명");
    expect(result.reply).toBeNull();
    expect(render(result.messages)).toEqual(["results"]);
    expect(dataOf(result.messages).rooms.map((r: any) => r.id)).toEqual(["B", "C", "D"]);
  });

  it("인원이 빠지면 아는 값을 채운 폼을 그린다", async () => {
    const { model } = scripted(search({ date: "2026-12-09", startTime: "15:00" }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "내일 3시");
    expect(render(result.messages)).toEqual(["form"]);
    expect(dataOf(result.messages)).toEqual({ datetime: "2026-12-09T15:00", attendees: "", duration: "60" });
  });

  it("모델이 형식에 안 맞는 입력을 주면 빈 폼을 그린다", async () => {
    const { model } = scripted(search({ attendees: "많이" }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "회의실");
    expect(render(result.messages)).toEqual(["form"]);
  });

  it("운영 시간 밖이면 사유와 함께 폼을 그린다", async () => {
    const { model } = scripted(search({ date: "2026-12-09", startTime: "17:30", attendees: 5 }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "5시 반");
    expect(render(result.messages)).toEqual(["form"]);
  });

  it("글과 도구 호출이 함께 오면 둘 다 돌려준다", async () => {
    const { model } = scripted({ text: "찾아볼게요.", calls: [{ id: "c1", name: "list_bookings", input: { date: "2026-12-09" } }] });
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "내일 예약 현황");
    expect(result.reply).toBe("찾아볼게요.");
    expect(render(result.messages)).toEqual(["calendar"]);
  });
});

describe("list_bookings 도구 (월간 달력)", () => {
  const seeded = () =>
    new RoomService(undefined, [
      { id: "BK-2", roomId: "C", date: "2026-12-08", start: "14:00", end: "15:00", title: "주간회의", booker: "김철수" },
      { id: "BK-1", roomId: "A", date: "2026-12-08", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" },
      { id: "BK-3", roomId: "B", date: "2026-12-31", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" },
      { id: "BK-4", roomId: "D", date: "2027-01-05", start: "09:00", end: "10:00", title: "주간회의", booker: "김철수" },
    ]);

  it("날짜가 없으면 오늘(서울 기준)이 든 달의 예약을 날짜·시간순으로, 오늘을 강조해 그린다", async () => {
    // 2026-12-07T16:00Z = 서울 12월 8일 01:00. UTC 날짜와 다른 경우로 시간대 처리를 확인한다.
    const { model } = scripted(tool("list_bookings", { date: null }));
    const agent = new BookingAgent(model, seeded(), () => new Date("2026-12-07T16:00:00Z"));
    const result = await agent.handleText(S, "예약 현황 보여줘");
    expect(render(result.messages)).toEqual(["calendar"]);
    const data = dataOf(result.messages);
    expect(data).toMatchObject({ month: "2026-12", highlight: "2026-12-08", prev: "2026-11", next: "2027-01" });
    expect(data.bookings.map((b: any) => b.id)).toEqual(["BK-1", "BK-2", "BK-3"]);
    // 상세 패널에 쓸 정보가 함께 온다.
    expect(data.bookings[0]).toEqual({
      id: "BK-1", date: "2026-12-08", start: "10:00", end: "11:00", room: "회의실 A", floor: "3층", capacity: 4, title: "주간회의", booker: "김철수",
    });
  });

  it("날짜를 주면 그 달을 열고 그 날을 강조한다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2027-01-05" }));
    const result = await new BookingAgent(model, seeded(), NOW).handleText(S, "1월 5일 예약 현황");
    expect(dataOf(result.messages)).toMatchObject({ month: "2027-01", highlight: "2027-01-05", prev: "2026-12", next: "2027-02" });
    expect(dataOf(result.messages).bookings.map((b: any) => b.id)).toEqual(["BK-4"]);
  });

  it("예약이 없는 달도 빈 달력을 그린다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2027-03-10" }));
    const result = await new BookingAgent(model, seeded(), NOW).handleText(S, "3월 예약 현황");
    expect(render(result.messages)).toEqual(["calendar"]);
    expect(dataOf(result.messages).bookings).toEqual([]);
  });

  it("달력의 이전/다음 버튼은 새 카드 없이 그 달력의 데이터만 바꾸고 대화 기록에 남긴다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }));
    const agent = new BookingAgent(model, seeded(), NOW);
    const shown = (await agent.handleText(S, "예약 현황")).messages;
    const surfaceId = surfaceIdOf(shown);

    const update = await agent.handleAction(S, { name: Actions.month, surfaceId, context: { month: "2027-01" } });
    // 같은 클라이언트가 두 응답을 차례로 처리한 상태: surface는 하나, 데이터는 1월.
    const processor = new MessageProcessor([roomCatalog]);
    expect(processor.processMessagesWithErrors([...shown, ...update])).toEqual([]);
    expect([...processor.getSurfaces().keys()]).toEqual([surfaceId]);
    expect(update).toEqual([{ version: "v0.9", updateDataModel: { surfaceId, path: "/", value: expect.objectContaining({ month: "2027-01", highlight: null, prev: "2026-12", next: "2027-02" }) } }]);
    expect(dataOf(update).bookings.map((b: any) => b.id)).toEqual(["BK-4"]);
    expect(agent.transcript(S).at(-1)).toMatchObject({ role: "note", text: expect.stringContaining("2027-01") });
  });

  it("달력이 아닌 surface나 surface 없이 온 달 이동은 안내 카드로 막는다", async () => {
    const agent = new BookingAgent(scripted().model, seeded(), NOW);
    for (const surfaceId of [undefined, "results-3"]) {
      const messages = await agent.handleAction(S, { name: Actions.month, surfaceId, context: { month: "2027-01" } });
      expect(render(messages)).toEqual(["message"]);
    }
    expect(agent.transcript(S)).toEqual([]);
  });

  it("잘못된 달은 안내 카드로 막고 기록에 남기지 않는다", async () => {
    const agent = new BookingAgent(scripted().model, seeded(), NOW);
    const messages = await agent.handleAction(S, { name: Actions.month, surfaceId: "calendar-1", context: { month: "2027-13" } });
    expect(render(messages)).toEqual(["message"]);
    expect(agent.transcript(S)).toEqual([]);
  });
});

describe("버튼 액션", () => {
  const noModel = scripted().model;

  it("폼 제출 → 결과 → 선택 → 확정 → 같은 시간에는 그 방이 빠진다", async () => {
    const rooms = new RoomService();
    const agent = new BookingAgent(noModel, rooms, NOW);

    const results = await agent.handleAction(S, {
      name: Actions.search,
      context: { datetime: "2026-12-09T10:00", attendees: "4", duration: "30" },
    });
    expect(render(results)).toEqual(["results"]);

    // 목록의 roomId는 데이터 바인딩(/selected)이라, 클라이언트가 채워 보내는 값을 흉내 낸다.
    const select: ClientAction = { name: Actions.select, context: { ...actionContext(results, Actions.select), roomId: "A" } };
    const confirm = await agent.handleAction(S, select);
    expect(render(confirm)).toEqual(["confirm"]);

    // 제목과 예약자는 데이터 바인딩(/title, /booker)이라, 클라이언트가 입력칸 값을 채워 보내는 것을 흉내 낸다.
    const done = await agent.handleAction(S, { name: Actions.confirm, context: { ...actionContext(confirm, Actions.confirm), ...INFO } });
    expect(render(done)).toEqual(["message"]);
    expect(JSON.stringify(done)).toContain("예약 완료");

    expect(rooms.findAvailable({ date: "2026-12-09", start: "10:00", end: "10:30", attendees: 4 }).map((r) => r.id))
      .not.toContain("A");
    expect(agent.transcript(S).map((e) => e.role)).toEqual(["note", "note", "note"]);
  });

  it("이미 잡힌 방을 확정하면 실패를 알리고 남은 방을 다시 보여준다", async () => {
    const rooms = new RoomService(undefined, [{ id: "X", roomId: "A", date: "2026-12-09", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" }]);
    const agent = new BookingAgent(noModel, rooms, NOW);
    const msgs = await agent.handleAction(S, {
      name: Actions.confirm,
      context: { roomId: "A", date: "2026-12-09", start: "10:30", end: "11:00", attendees: 2, ...INFO },
    });
    expect(render(msgs)).toEqual(["message", "results"]);
  });

  it("조작된 액션 context는 거부하고 기록에 남기지 않는다", async () => {
    const agent = new BookingAgent(noModel, new RoomService(), NOW);
    const msgs = await agent.handleAction(S, { name: Actions.confirm, context: { roomId: "A", date: "어제" } });
    expect(JSON.stringify(msgs)).toContain("잘못된 요청");
    expect(agent.transcript(S)).toEqual([]);
  });
});

describe("지난 날짜·시간", () => {
  const noModel = scripted().model;

  it("지난 시작 시간이면 사유와 함께 폼을 그리고, 폼에 서울 기준 지금 시각을 넘긴다", async () => {
    const { model } = scripted(search({ date: "2026-12-08", startTime: "10:00", attendees: 4 }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "오늘 10시 4명");
    expect(render(result.messages)).toEqual(["form"]);
    expect(rootOf(result.messages)).toMatchObject({ title: "이미 지난 시간이에요. 지금 이후로 골라 주세요.", min: "2026-12-08T12:00" });
  });

  it("지났으면서 운영 시간 밖이어도 지난 시간 사유를 먼저 보인다 (폼 안내와 같은 순서)", async () => {
    const { model } = scripted(search({ date: "2026-12-08", startTime: "08:00", attendees: 4 }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "오늘 8시 4명");
    expect(rootOf(result.messages).title).toBe("이미 지난 시간이에요. 지금 이후로 골라 주세요.");
  });

  it("지금 시각에 시작하는 예약은 받는다", async () => {
    const { model } = scripted(search({ date: "2026-12-08", startTime: "12:00", attendees: 4 }));
    const result = await new BookingAgent(model, new RoomService(), NOW).handleText(S, "오늘 12시 4명");
    expect(render(result.messages)).toEqual(["results"]);
  });

  it("폼으로 지난 날짜를 보내면 결과 대신 폼을 그린다", async () => {
    const agent = new BookingAgent(noModel, new RoomService(), NOW);
    const messages = await agent.handleAction(S, { name: Actions.search, context: { datetime: "2026-12-07T15:00", attendees: "4", duration: "60" } });
    expect(render(messages)).toEqual(["form"]);
    expect(rootOf(messages).title).toBe("이미 지난 시간이에요. 지금 이후로 골라 주세요.");
  });

  it("지난 시간의 예약 확정은 거절하고 예약을 만들지 않는다", async () => {
    const rooms = new RoomService();
    const agent = new BookingAgent(noModel, rooms, NOW);
    const messages = await agent.handleAction(S, {
      name: Actions.confirm,
      context: { roomId: "A", date: "2026-12-08", start: "11:00", end: "11:30", attendees: 2 },
    });
    expect(render(messages)).toEqual(["form"]);
    expect(rooms.findAvailable({ date: "2026-12-08", start: "11:00", end: "11:30", attendees: 2 }).map((r) => r.id)).toContain("A");
  });
});

describe("확정된 예약 취소 (달력 상세)", () => {
  // NOW = 서울 2026-12-08 12:00. BK-1은 이미 지났고 BK-2, BK-3은 앞으로의 예약이다.
  const seeded = () =>
    new RoomService(undefined, [
      { id: "BK-1", roomId: "A", date: "2026-12-08", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" },
      { id: "BK-2", roomId: "C", date: "2026-12-08", start: "14:00", end: "15:00", title: "주간회의", booker: "김철수" },
      { id: "BK-3", roomId: "B", date: "2026-12-31", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" },
    ]);

  /** 달력을 그리고, 클라이언트가 /canceling에 예약 ID를 써 넣고 보내는 취소 액션을 흉내 낸다. */
  async function showThenCancel(agent: BookingAgent, bookingId: string) {
    const shown = (await agent.handleText(S, "예약 현황")).messages;
    const surfaceId = surfaceIdOf(shown);
    const data = dataOf(shown);
    const update = await agent.handleAction(S, {
      name: Actions.cancelBooking,
      surfaceId,
      context: { bookingId, month: data.month, highlight: data.highlight },
    });
    return { shown, surfaceId, update };
  }

  it("달력은 지금 시각과 비어 있는 취소 대상을 받고, 취소 액션은 그 값과 보던 달을 읽는다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }));
    const shown = (await new BookingAgent(model, seeded(), NOW).handleText(S, "예약 현황")).messages;
    expect(dataOf(shown)).toMatchObject({ now: "2026-12-08T12:00", canceling: "" });
    expect(rootOf(shown).onCancel.event).toEqual({
      name: Actions.cancelBooking,
      context: { bookingId: { path: "/canceling" }, month: { path: "/month" }, highlight: { path: "/highlight" } },
    });
  });

  it("앞으로의 예약을 취소하면 그 달력이 제자리에서 갱신되고, 다시 조회해도 나오지 않는다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }), tool("list_bookings", { date: "2026-12-08" }));
    const rooms = seeded();
    const agent = new BookingAgent(model, rooms, NOW);
    const { shown, surfaceId, update } = await showThenCancel(agent, "BK-2");

    // 같은 클라이언트가 두 응답을 차례로 처리한 상태: 그 달력은 갱신되고 안내 카드가 하나 붙는다.
    const processor = new MessageProcessor([roomCatalog]);
    expect(processor.processMessagesWithErrors([...shown, ...update])).toEqual([]);
    expect([...processor.getSurfaces().keys()].map((id) => id.split("-")[0])).toEqual(["calendar", "message"]);
    expect(update[0]).toMatchObject({ updateDataModel: { surfaceId, path: "/", value: { month: "2026-12", highlight: "2026-12-08" } } });
    expect(dataOf(update).bookings.map((b: any) => b.id)).toEqual(["BK-1", "BK-3"]);
    expect(JSON.stringify(update)).toContain("예약을 취소했어요 (BK-2)");

    // 읽기만 하는 두 번째 경로: 다시 조회한 달력에도 없고, 그 시간에 방이 다시 비었다.
    const again = await agent.handleText(S, "예약 현황 다시");
    expect(dataOf(again.messages).bookings.map((b: any) => b.id)).toEqual(["BK-1", "BK-3"]);
    expect(rooms.findAvailable({ date: "2026-12-08", start: "14:00", end: "15:00", attendees: 8 }).map((r) => r.id)).toContain("C");
    expect(agent.transcript(S).find((e) => e.role === "note")).toMatchObject({ text: expect.stringContaining("BK-2) 예약을 취소함") });
  });

  it("이미 시작했거나 지난 예약은 취소하지 않고 사유를 알린다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }));
    const rooms = seeded();
    const { update } = await showThenCancel(new BookingAgent(model, rooms, NOW), "BK-1");
    expect(JSON.stringify(update)).toContain("이미 시작했거나 지난 예약은 취소할 수 없어요.");
    expect(rooms.getBooking("BK-1")).toBeDefined();
    expect(dataOf(update).bookings.map((b: any) => b.id)).toEqual(["BK-1", "BK-2", "BK-3"]);
  });

  it("지금 시각에 시작하는 예약은 아직 취소할 수 있다 (예약할 때와 같은 기준)", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }));
    const rooms = new RoomService(undefined, [{ id: "BK-9", roomId: "A", date: "2026-12-08", start: "12:00", end: "13:00", title: "주간회의", booker: "김철수" }]);
    await showThenCancel(new BookingAgent(model, rooms, NOW), "BK-9");
    expect(rooms.getBooking("BK-9")).toBeUndefined();
  });

  it("이미 취소된 예약을 다시 취소하면 알리고 최신 달력으로 갱신한다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-08" }));
    const rooms = seeded();
    rooms.cancel("BK-3"); // 달력을 띄운 뒤 다른 탭에서 지운 경우
    const { update } = await showThenCancel(new BookingAgent(model, rooms, NOW), "BK-3");
    expect(JSON.stringify(update)).toContain("이미 취소되었거나 없는 예약이에요.");
    expect(dataOf(update).bookings.map((b: any) => b.id)).toEqual(["BK-1", "BK-2"]);
  });

  it("달력이 아닌 surface나 잘못된 context의 취소는 안내 카드로 막고 기록에 남기지 않는다", async () => {
    const rooms = seeded();
    const agent = new BookingAgent(scripted().model, rooms, NOW);
    const bad: ClientAction[] = [
      { name: Actions.cancelBooking, context: { bookingId: "BK-2", month: "2026-12", highlight: null } },
      { name: Actions.cancelBooking, surfaceId: "results-3", context: { bookingId: "BK-2", month: "2026-12", highlight: null } },
      { name: Actions.cancelBooking, surfaceId: "calendar-1", context: { bookingId: "", month: "2026-12", highlight: null } },
      { name: Actions.cancelBooking, surfaceId: "calendar-1", context: { bookingId: "BK-2", month: "2026-13", highlight: null } },
    ];
    for (const action of bad) expect(render(await agent.handleAction(S, action))).toEqual(["message"]);
    expect(rooms.getBooking("BK-2")).toBeDefined();
    expect(agent.transcript(S)).toEqual([]);
  });
});

describe("예약 제목과 예약자", () => {
  const noModel = scripted().model;
  const criteria = { roomId: "A", date: "2026-12-09", start: "16:00", end: "17:00", attendees: 4 };

  it("확인 카드는 빈 제목·예약자 입력칸을 그리고, 확정 버튼은 두 칸이 차야 켜지며 그 값을 보낸다", async () => {
    const confirm = await new BookingAgent(noModel, new RoomService(), NOW).handleAction(S, { name: Actions.select, context: criteria });
    expect(render(confirm)).toEqual(["confirm"]);
    expect(dataOf(confirm)).toEqual({ title: "", booker: "" });
    const components = (confirm.find((m) => "updateComponents" in m) as any).updateComponents.components;
    expect(components.filter((c: any) => c.component === "TextField").map((c: any) => [c.label, c.value])).toEqual([
      ["회의 제목", { path: "/title" }],
      ["예약자", { path: "/booker" }],
    ]);
    const button = components.find((c: any) => c.id === "confirm");
    expect(button.checks.map((c: any) => c.condition.args.value)).toEqual([{ path: "/title" }, { path: "/booker" }]);
    expect(actionContext(confirm, Actions.confirm)).toMatchObject({ title: { path: "/title" }, booker: { path: "/booker" } });
  });

  it("확정하면 제목과 예약자가 저장되어 완료 카드와 달력 상세 데이터에 나오고, 대화 기록에도 남는다", async () => {
    const { model } = scripted(tool("list_bookings", { date: "2026-12-09" }));
    const agent = new BookingAgent(model, new RoomService(), NOW);
    const done = await agent.handleAction(S, { name: Actions.confirm, context: { ...criteria, title: "  분기 리뷰 ", booker: "이영희" } });
    expect(JSON.stringify(done)).toContain("분기 리뷰 · 예약자 이영희");

    const calendar = await agent.handleText(S, "내일 예약 현황");
    expect(dataOf(calendar.messages).bookings).toEqual([expect.objectContaining({ id: "BK-1", title: "분기 리뷰", booker: "이영희" })]);
    expect(agent.transcript(S)[0]).toMatchObject({ role: "note", text: expect.stringContaining('제목 "분기 리뷰", 예약자 이영희') });
  });

  it("제목이나 예약자가 비었거나 너무 길면 예약하지 않고, 적은 값을 살린 확인 카드를 안내와 함께 다시 그린다", async () => {
    const rooms = new RoomService();
    const agent = new BookingAgent(noModel, rooms, NOW);
    for (const info of [{ title: "", booker: "김철수" }, { title: "주간회의", booker: "   " }, { booker: "김철수" }, { title: "가".repeat(51), booker: "김철수" }]) {
      const messages = await agent.handleAction(S, { name: Actions.confirm, context: { ...criteria, ...info } });
      expect(render(messages)).toEqual(["confirm"]);
      expect(JSON.stringify(messages)).toContain("회의 제목(50자까지)과 예약자(20자까지)를 입력해 주세요.");
      expect(dataOf(messages)).toEqual({ title: info.title ?? "", booker: info.booker });
    }
    expect(rooms.listBookingsInMonth("2026-12")).toEqual([]);
    expect(agent.transcript(S)).toEqual([]);
  });
});

describe("이용 통계 (booking_stats)", () => {
  // 12월: 2026-12-07(월), 12-08(화), 12-10(목). 1월 예약은 이번 달 기간 밖이다.
  const seeded = () =>
    new RoomService(undefined, [
      { id: "BK-1", roomId: "A", date: "2026-12-07", start: "10:00", end: "11:00", title: "주간회의", booker: "김철수" },
      { id: "BK-2", roomId: "A", date: "2026-12-08", start: "14:00", end: "15:30", title: "리뷰", booker: "이영희" },
      { id: "BK-3", roomId: "C", date: "2026-12-08", start: "10:00", end: "12:00", title: "기획", booker: "김철수" },
      { id: "BK-4", roomId: "D", date: "2026-12-10", start: "09:00", end: "10:00", title: "전체회의", booker: "이영희" },
      { id: "BK-5", roomId: "B", date: "2027-01-05", start: "09:00", end: "10:00", title: "신년", booker: "박민수" },
    ]);
  const stats = (input: Record<string, unknown>) => tool("booking_stats", { rows: null, cols: null, measure: null, from: null, to: null, ...input });

  it("말한 행과 열로 이번 달 예약 건수를 세어 합계와 함께 표로 보여준다", async () => {
    const { model } = scripted(stats({ rows: "room", cols: "weekday" }));
    const agent = new BookingAgent(model, seeded(), NOW);
    const result = await agent.handleText(S, "회의실별 요일별 이용 통계");

    expect(render(result.messages)).toEqual(["stats"]);
    const data = dataOf(result.messages);
    expect(data.title).toBe("회의실 이용 통계 · 2026-12-01 ~ 2026-12-31 · 회의실 × 요일");
    expect(data.measure).toBe("예약 건수");
    expect(data.grid).toEqual([
      ["회의실 / 요일", "월", "화", "목", "합계"],
      ["회의실 A", 1, 1, 0, 2],
      ["회의실 C", 0, 1, 0, 1],
      ["대회의실", 0, 0, 1, 1],
      ["합계", 1, 2, 1, 4],
    ]);
    expect(data.fileName).toBe("회의실-이용통계_2026-12-01_2026-12-31_회의실x요일.xlsx");
    expect(agent.transcript(S).at(-1)).toMatchObject({ role: "tool_result", text: expect.stringContaining("합계 4") });
  });

  it("이용 시간을 고르면 칸에 시간 합을, 기간을 말하면 그 기간만 센다", async () => {
    const { model } = scripted(stats({ rows: "booker", cols: "month", measure: "hours", from: "2026-12-08", to: "2027-01-31" }));
    const result = await new BookingAgent(model, seeded(), NOW).handleText(S, "예약자별 월별 이용 시간, 12월 8일부터 1월까지");

    expect(dataOf(result.messages).grid).toEqual([
      ["예약자 / 월", "2026-12", "2027-01", "합계"],
      ["김철수", 2, 0, 2],
      ["박민수", 0, 1, 1],
      ["이영희", 2.5, 0, 2.5],
      ["합계", 4.5, 1, 5.5],
    ]);
  });

  it("행이나 열을 말하지 않으면 아는 값을 채운 기준 고르기 폼을 보여주고, 폼에서 고른 대로 표를 그린다", async () => {
    const { model } = scripted(stats({ rows: "floor" }));
    const agent = new BookingAgent(model, seeded(), NOW);
    const result = await agent.handleText(S, "층별 통계 보여줘");

    expect(render(result.messages)).toEqual(["stats"]);
    expect(rootOf(result.messages)).toMatchObject({ component: STATS_FORM, title: "통계를 어떤 기준으로 볼까요? 행과 열을 골라 주세요." });
    const data = dataOf(result.messages);
    expect(data).toMatchObject({ rows: "floor", cols: "", measure: "count", from: "2026-12-01", to: "2026-12-31" });
    expect(data.dimensions.map((d: { label: string }) => d.label)).toEqual(["회의실", "층", "예약자", "날짜", "요일", "시작 시간대", "월"]);

    // 폼의 [통계 보기]: context는 데이터 모델을 읽는다. 사용자가 열에 "시작 시간대"를 골랐다고 친다.
    const shown = await agent.handleAction(S, { name: Actions.stats, context: { ...data, cols: "hour" } });
    expect(rootOf(shown).component).toBe(STATS_TABLE);
    expect(dataOf(shown).grid).toEqual([
      ["층 / 시작 시간대", "09시", "10시", "14시", "합계"],
      ["3층", 0, 1, 1, 2],
      ["4층", 0, 1, 0, 1],
      ["5층", 1, 0, 0, 1],
      ["합계", 1, 2, 1, 4],
    ]);
  });

  it("행과 열이 같거나 기간이 뒤집혔으면 표 대신 사유를 적은 폼을 다시 보여준다", async () => {
    const { model } = scripted(stats({ rows: "room", cols: "room" }), stats({ rows: "room", cols: "date", from: "2026-12-31", to: "2026-12-01" }));
    const agent = new BookingAgent(model, seeded(), NOW);

    expect(rootOf((await agent.handleText(S, "회의실별 회의실별")).messages).title).toBe("행과 열은 서로 다른 기준으로 골라 주세요.");
    expect(rootOf((await agent.handleText(S, "거꾸로 된 기간")).messages).title).toBe("기간의 시작일이 종료일보다 늦어요. 다시 골라 주세요.");
  });

  it("폼에서 온 값이 기준 목록에 없거나 날짜가 아니면 표를 그리지 않고 폼을 다시 보여준다", async () => {
    const agent = new BookingAgent(scripted().model, seeded(), NOW);
    for (const context of [
      { rows: "room", cols: "nope", measure: "count", from: "2026-12-01", to: "2026-12-31" },
      { rows: "room", cols: "date", measure: "count", from: "12월", to: "2026-12-31" },
      { rows: "room", cols: "room", measure: "count", from: "2026-12-01", to: "2026-12-31" },
    ]) {
      const shown = await agent.handleAction(S, { name: Actions.stats, context });
      expect(rootOf(shown).component).toBe(STATS_FORM);
    }
  });

  it("이용 시간은 분 단위로 더해 소수 둘째 자리까지 보낸다 (10분 6건 = 1시간, 10분 1건 = 0.17시간)", async () => {
    const tenMinutes = (i: number) => ({ id: `BK-${i}`, roomId: "A", date: "2026-12-09", start: addMinutes("09:00", i * 10), end: addMinutes("09:00", i * 10 + 10), title: "짧은 회의", booker: "김철수" });
    const rooms = new RoomService(undefined, [0, 1, 2, 3, 4, 5].map(tenMinutes));
    const { model } = scripted(stats({ rows: "room", cols: "booker", measure: "hours" }), stats({ rows: "room", cols: "booker", measure: "hours", from: "2026-12-09", to: "2026-12-09" }));
    const agent = new BookingAgent(model, rooms, NOW);
    expect(dataOf((await agent.handleText(S, "회의실별 예약자별 이용 시간")).messages).grid).toEqual([
      ["회의실 / 예약자", "김철수", "합계"],
      ["회의실 A", 1, 1],
      ["합계", 1, 1],
    ]);
    rooms.cancel("BK-0");
    rooms.cancel("BK-1");
    rooms.cancel("BK-2");
    rooms.cancel("BK-3");
    rooms.cancel("BK-4");
    expect(dataOf((await agent.handleText(S, "다시")).messages).grid[1]).toEqual(["회의실 A", 0.17, 0.17]);
  });

  it("시작일만 말하면 그 달 말일까지, 모델이 한 칸을 잘못 채우면 그 칸만 버리고 말한 행과 열은 살린다", async () => {
    const { model } = scripted(stats({ rows: "room", cols: "weekday", from: "2027-01-05" }), stats({ rows: "room", cols: "weekday", from: "12월" }));
    const agent = new BookingAgent(model, seeded(), NOW);
    expect(dataOf((await agent.handleText(S, "1월 5일부터")).messages).title).toBe("회의실 이용 통계 · 2027-01-05 ~ 2027-01-31 · 회의실 × 요일");
    expect(dataOf((await agent.handleText(S, "12월")).messages).title).toBe("회의실 이용 통계 · 2026-12-01 ~ 2026-12-31 · 회의실 × 요일");
  });

  it("기간에 예약이 없으면 머리줄과 0인 합계 줄만 있는 표가 된다", async () => {
    const { model } = scripted(stats({ rows: "room", cols: "date", from: "2026-11-01", to: "2026-11-30" }));
    const result = await new BookingAgent(model, seeded(), NOW).handleText(S, "11월 통계");
    expect(dataOf(result.messages).grid).toEqual([["회의실 / 날짜", "합계"], ["합계", 0]]);
  });
});
