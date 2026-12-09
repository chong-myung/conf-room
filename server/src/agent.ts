// 대화 흐름: 사용자 문장은 LLM에 보내 답변이나 도구 호출을 받고, 도구 호출과 버튼 액션은 A2UI 화면으로 만든다.
import type { A2uiMessage } from "@a2ui/web_core/v0_9";
import { z } from "zod";
import { addMinutes, checkHours, type BookingInfo, type Criteria, type RoomService } from "./domain/rooms.js";
import { DIMENSIONS, MEASURES, type StatsQuery } from "./domain/stats.js";
import type { ChatModel, ToolCall, TranscriptEntry } from "./llm/chat.js";
import { formatDate, nowInSeoul, todayInSeoul } from "./time.js";
import {
  Actions,
  bookingCalendar,
  calendarUpdate,
  confirmCard,
  doneCard,
  messageCard,
  searchForm,
  searchResults,
  statsForm,
  statsTable,
  type FormValues,
  type StatsFormValues,
} from "./ui/templates.js";

const DEFAULT_DURATION = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 클라이언트가 보내는 버튼 액션 (A2UI ActionPayload 중 필요한 부분). */
export interface ClientAction {
  name: string;
  /** 버튼이 있던 surface. 그 자리를 갱신하는 액션(달 이동)에 쓴다. */
  surfaceId?: string;
  context: Record<string, unknown>;
}

/** 사용자 문장에 대한 응답: 말풍선 글(없을 수 있음)과 A2UI 메시지. */
export interface ChatResult {
  reply: string | null;
  messages: A2uiMessage[];
}

/** 화면에 보여줄 것과, 그것을 대화 기록에 남길 요약. */
interface Shown {
  messages: A2uiMessage[];
  summary: string | null;
}

// 버튼 액션 context는 클라이언트에서, 도구 input은 모델에서 오므로 믿지 않고 검증한다.
const CriteriaSchema = z.object({
  date: z.string().regex(DATE),
  start: z.string().regex(TIME),
  end: z.string().regex(TIME),
  attendees: z.coerce.number().int().positive(),
});
const RoomActionSchema = CriteriaSchema.extend({ roomId: z.string() });
const InfoSchema = z.object({
  title: z.string().trim().min(1).max(50),
  booker: z.string().trim().min(1).max(20),
});
const FormSchema = z.object({
  datetime: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/),
  attendees: z.coerce.number().int().positive(),
  duration: z.coerce.number().int().positive(),
});
const SearchInputSchema = z.object({
  date: z.string().nullable(),
  startTime: z.string().nullable(),
  durationMinutes: z.number().int().nullable(),
  attendees: z.number().int().nullable(),
});
type SearchInput = z.infer<typeof SearchInputSchema>;
const ListInputSchema = z.object({ date: z.string().nullable() });
const MonthActionSchema = z.object({ month: z.string().regex(MONTH) });
const CancelActionSchema = z.object({
  bookingId: z.string().min(1),
  month: z.string().regex(MONTH),
  highlight: z.string().regex(DATE).nullable(),
});
const DimensionSchema = z.enum(Object.keys(DIMENSIONS) as [keyof typeof DIMENSIONS, ...(keyof typeof DIMENSIONS)[]]);
const MeasureSchema = z.enum(Object.keys(MEASURES) as [keyof typeof MEASURES, ...(keyof typeof MEASURES)[]]);
// 모델이 한 칸을 잘못 채워도 나머지(사용자가 말한 행과 열)는 살린다: 틀린 칸만 null로 본다.
const StatsInputSchema = z.object({
  rows: DimensionSchema.nullable().catch(null),
  cols: DimensionSchema.nullable().catch(null),
  measure: MeasureSchema.nullable().catch(null),
  from: z.string().regex(DATE).nullable().catch(null),
  to: z.string().regex(DATE).nullable().catch(null),
});
type StatsInput = z.infer<typeof StatsInputSchema>;
const StatsQuerySchema = z.object({
  rows: DimensionSchema,
  cols: DimensionSchema,
  measure: MeasureSchema,
  from: z.string().regex(DATE),
  to: z.string().regex(DATE),
});
const CALENDAR_SURFACE = /^calendar-\d+$/;

const PAST = "이미 지난 시간이에요. 지금 이후로 골라 주세요.";
const NEED_INFO = "회의 제목(50자까지)과 예약자(20자까지)를 입력해 주세요.";

const STATS_ASK = "통계를 어떤 기준으로 볼까요? 행과 열을 골라 주세요.";
const STATS_SAME = "행과 열은 서로 다른 기준으로 골라 주세요.";
const STATS_RANGE = "기간의 시작일이 종료일보다 늦어요. 다시 골라 주세요.";
const STATS_BAD = "통계 기준을 다시 골라 주세요.";

const EMPTY_SEARCH: SearchInput = { date: null, startTime: null, durationMinutes: null, attendees: null };

export class BookingAgent {
  /** 세션별 대화 기록 (서버 메모리). 뒤에 덧붙이기만 한다. */
  private readonly sessions = new Map<string, TranscriptEntry[]>();
  /** 같은 세션의 요청은 한 번에 하나씩 처리한다 (기록 순서가 모델이 본 순서와 같도록). */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly model: ChatModel,
    private readonly rooms: RoomService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** 세션의 대화 기록 (읽기 전용). */
  transcript(sessionId: string): readonly TranscriptEntry[] {
    return this.sessions.get(sessionId) ?? [];
  }

  handleText(sessionId: string, text: string): Promise<ChatResult> {
    return this.serialize(sessionId, () => this.chat(sessionId, text));
  }

  handleAction(sessionId: string, action: ClientAction): Promise<A2uiMessage[]> {
    return this.serialize(sessionId, () => {
      const shown = this.runAction(action);
      if (shown.summary) this.log(sessionId).push({ role: "note", text: shown.summary });
      return shown.messages;
    });
  }

  private async chat(sessionId: string, text: string): Promise<ChatResult> {
    const { date, weekday } = todayInSeoul(this.now());
    const user: TranscriptEntry = { role: "user", text: `[기준 날짜: ${date} (${weekday})]\n${text}` };
    const log = this.log(sessionId);

    const response = await this.model.respond([...log, user]);
    // 거절되면 기록에 남기지 않는다 (사용자 문장도 함께 버려 기록이 어긋나지 않게).
    if (response.kind === "refused") return { reply: "죄송해요, 그 요청에는 답할 수 없어요.", messages: [] };

    log.push(user, { role: "assistant", turn: response.turn, raw: response.raw });
    const messages: A2uiMessage[] = [];
    for (const call of response.turn.calls) {
      const shown = this.runTool(call);
      messages.push(...shown.messages);
      log.push({ role: "tool_result", callId: call.id, text: shown.summary ?? "처리하지 못함" });
    }
    return { reply: response.turn.text, messages };
  }

  private runTool(call: ToolCall): Shown {
    switch (call.name) {
      case "search_rooms": {
        const input = SearchInputSchema.safeParse(call.input);
        return this.search(input.success ? input.data : EMPTY_SEARCH);
      }
      case "list_bookings": {
        const input = ListInputSchema.safeParse(call.input);
        return this.list(input.success ? input.data.date : null);
      }
      case "booking_stats": {
        const input = StatsInputSchema.safeParse(call.input ?? {});
        return this.stats(input.success ? input.data : { rows: null, cols: null, measure: null, from: null, to: null });
      }
      default:
        return { messages: [], summary: `알 수 없는 도구라 실행하지 않음: ${call.name}` };
    }
  }

  private runAction(action: ClientAction): Shown {
    switch (action.name) {
      case Actions.search: {
        const form = FormSchema.safeParse(action.context);
        if (!form.success) {
          return {
            messages: this.form("입력값을 확인해 주세요. 모든 칸을 채워야 해요.", toFormValues(action.context)),
            summary: null,
          };
        }
        const [date, time] = form.data.datetime.split("T");
        const shown = this.showResults({
          date,
          start: time.slice(0, 5),
          end: addMinutes(time.slice(0, 5), form.data.duration),
          attendees: form.data.attendees,
        });
        return { ...shown, summary: `폼으로 다시 검색함. ${shown.summary}` };
      }
      case Actions.select: {
        const parsed = RoomActionSchema.safeParse(action.context);
        const room = parsed.success ? this.rooms.getRoom(parsed.data.roomId) : undefined;
        if (!parsed.success || !room) return { messages: messageCard("잘못된 요청이에요. 다시 검색해 주세요."), summary: null };
        return { messages: confirmCard(parsed.data, room), summary: `${room.name} (${describe(parsed.data)})를 골라 확인 중` };
      }
      case Actions.confirm: {
        const parsed = RoomActionSchema.safeParse(action.context);
        if (!parsed.success) return { messages: messageCard("잘못된 요청이에요. 다시 검색해 주세요."), summary: null };
        const { roomId, ...criteria } = parsed.data;
        const room = this.rooms.getRoom(roomId);
        const problem = this.checkCriteria(criteria);
        if (problem) {
          // 확인 카드가 떠 있는 사이 시간이 지난 경우 등: 예약하지 않고 사유가 적힌 폼으로 돌려보낸다.
          return { messages: this.form(problem, criteriaToForm(criteria)), summary: `${room?.name ?? roomId} 예약 거절: ${problem}` };
        }
        const info = InfoSchema.safeParse(action.context);
        if (!info.success) {
          // 화면의 버튼은 빈칸이면 꺼지지만 서버도 다시 본다: 적은 값을 살려 같은 확인 카드를 다시 보여준다.
          if (!room) return { messages: messageCard("잘못된 요청이에요. 다시 검색해 주세요."), summary: null };
          return { messages: confirmCard(criteria, room, toInfo(action.context), NEED_INFO), summary: null };
        }
        const booking = this.rooms.book(roomId, criteria, info.data);
        if (!booking || !room) {
          // 그사이 다른 예약이 들어온 경우: 최신 빈 방 목록을 다시 보여준다.
          const shown = this.showResults(criteria);
          return {
            messages: [...messageCard("방금 그 시간에 다른 예약이 들어왔어요."), ...shown.messages],
            summary: `${room?.name ?? roomId} 예약 실패 (이미 예약됨). ${shown.summary}`,
          };
        }
        return {
          messages: doneCard(booking, room, criteria.attendees),
          summary: `${room.name} 예약 확정 (${booking.id}, ${describe(criteria)}, 제목 "${booking.title}", 예약자 ${booking.booker})`,
        };
      }
      case Actions.month: {
        const parsed = MonthActionSchema.safeParse(action.context);
        const surfaceId = action.surfaceId;
        if (!parsed.success || !surfaceId || !CALENDAR_SURFACE.test(surfaceId)) {
          return { messages: messageCard("잘못된 요청이에요. 예약 현황을 다시 물어봐 주세요."), summary: null };
        }
        const { bookings, summary } = this.monthBookings(parsed.data.month);
        return {
          messages: calendarUpdate(surfaceId, parsed.data.month, null, bookings, nowInSeoul(this.now())),
          summary: `달력에서 다른 달로 이동함. ${summary}`,
        };
      }
      case Actions.cancelBooking: {
        const parsed = CancelActionSchema.safeParse(action.context);
        const surfaceId = action.surfaceId;
        if (!parsed.success || !surfaceId || !CALENDAR_SURFACE.test(surfaceId)) {
          return { messages: messageCard("잘못된 요청이에요. 예약 현황을 다시 물어봐 주세요."), summary: null };
        }
        const { bookingId, month, highlight } = parsed.data;
        const result = this.cancelBooking(bookingId);
        // 결과와 상관없이 그 달력을 최신 예약으로 다시 그린다 (이미 지워진 예약이면 화면에서도 사라진다).
        const { bookings, summary } = this.monthBookings(month);
        return {
          messages: [...calendarUpdate(surfaceId, month, highlight, bookings, nowInSeoul(this.now())), ...messageCard(result.text)],
          summary: `${result.summary}. ${summary}`,
        };
      }
      case Actions.stats: {
        const parsed = StatsQuerySchema.safeParse(action.context);
        if (!parsed.success) return { messages: statsForm(STATS_BAD, toStatsValues(action.context)), summary: null };
        const shown = this.stats(parsed.data);
        return { ...shown, summary: `통계 폼으로 다시 조회함. ${shown.summary}` };
      }
      case Actions.cancel:
        return { messages: messageCard("예약을 취소했어요. 다른 조건으로 다시 말씀해 주세요."), summary: "확인 단계에서 예약을 취소함" };
      default:
        return { messages: messageCard("알 수 없는 동작이에요."), summary: null };
    }
  }

  /** 조건이 다 있으면 바로 결과를, 빠진 게 있으면 아는 값으로 채운 폼을 보여준다. */
  private search(input: SearchInput): Shown {
    const date = input.date && DATE.test(input.date) ? input.date : null;
    const start = input.startTime && TIME.test(input.startTime) ? input.startTime : null;
    const duration = input.durationMinutes && input.durationMinutes > 0 ? input.durationMinutes : DEFAULT_DURATION;
    const attendees = input.attendees && input.attendees > 0 ? input.attendees : null;

    if (!date || !start || !attendees) {
      return {
        messages: this.form("조건을 조금만 더 알려주세요.", {
          datetime: date ? `${date}T${start ?? "09:00"}` : "",
          attendees: attendees ? String(attendees) : "",
          duration: String(duration),
        }),
        summary: "날짜·시간·인원 중 빠진 것이 있어 입력 폼을 표시함",
      };
    }
    return this.showResults({ date, start, end: addMinutes(start, duration), attendees });
  }

  private showResults(c: Criteria): Shown {
    const problem = this.checkCriteria(c);
    if (problem) return { messages: this.form(problem, criteriaToForm(c)), summary: `입력 폼을 표시함: ${problem}` };

    const available = this.rooms.findAvailable(c);
    if (available.length === 0) {
      return {
        messages: this.form("그 시간에는 빈 회의실이 없어요. 조건을 바꿔 보세요.", criteriaToForm(c)),
        summary: `${describe(c)}에 빈 회의실이 없어 입력 폼을 표시함`,
      };
    }
    return {
      messages: searchResults(c, available),
      summary: `${describe(c)} 예약 가능한 회의실을 표시함: ${available.map((r) => r.name).join(", ")}`,
    };
  }

  /** 날짜를 말하지 않았으면 오늘(서울 기준) 예약을 보여준다. */
  /** 요청한 날짜(없으면 오늘)가 든 달의 달력을, 그 날을 강조해 보여준다. */
  private list(requested: string | null): Shown {
    const date = requested && DATE.test(requested) ? requested : todayInSeoul(this.now()).date;
    return this.calendar(date.slice(0, 7), date);
  }

  /**
   * 행과 열이 다 있으면 통계 표를, 빠졌으면 아는 값으로 채운 기준 고르기 폼을 보여준다.
   * 기간은 없으면 이번 달이다. 한쪽 끝만 말하면 다른 끝은 그 날짜가 든 달의 1일이나 말일이다.
   */
  private stats(input: StatsInput): Shown {
    const month = todayInSeoul(this.now()).date.slice(0, 7);
    const values: StatsFormValues = {
      rows: input.rows ?? "",
      cols: input.cols ?? "",
      measure: input.measure ?? "count",
      from: input.from ?? `${(input.to ?? month).slice(0, 7)}-01`,
      to: input.to ?? lastDay((input.from ?? month).slice(0, 7)),
    };
    const ask = (problem: string): Shown => ({ messages: statsForm(problem, values), summary: `통계 기준 고르기 폼을 표시함: ${problem}` });
    if (!input.rows || !input.cols) return ask(STATS_ASK);
    if (input.rows === input.cols) return ask(STATS_SAME);
    if (values.from > values.to) return ask(STATS_RANGE);

    const q: StatsQuery = { rows: input.rows, cols: input.cols, measure: input.measure ?? "count", from: values.from, to: values.to };
    const table = this.rooms.stats(q);
    const lines = table.rows.map((r, i) => `${r}: ${table.cols.map((c, j) => `${c} ${table.cells[i][j]}`).join(", ")}`);
    return {
      messages: statsTable(q, table),
      summary: `${q.from}~${q.to} 이용 통계 표를 표시함 (행 ${DIMENSIONS[q.rows]}, 열 ${DIMENSIONS[q.cols]}, 값 ${MEASURES[q.measure]}, 합계 ${table.total}${lines.length ? `; ${lines.join(" / ")}` : ""})`,
    };
  }

  /** 지난 시간과 운영 시간을 확인한다. 문제가 있으면 사유를, 없으면 null. 폼 안내와 같은 순서로 지난 시간을 먼저 본다. */
  private checkCriteria(c: Criteria): string | null {
    return `${c.date}T${c.start}` < nowInSeoul(this.now()) ? PAST : checkHours(c);
  }

  /** 조건 폼. 지난 날짜·시간 버튼을 끌 수 있게 서울 기준 지금 시각을 함께 넘긴다. */
  private form(title: string, values: FormValues): A2uiMessage[] {
    return searchForm(title, values, nowInSeoul(this.now()));
  }

  private calendar(month: string, highlight: string | null): Shown {
    const { bookings, summary } = this.monthBookings(month);
    return { messages: bookingCalendar(month, highlight, bookings, nowInSeoul(this.now())), summary };
  }

  /** 확정된 예약을 취소한다. 이미 시작했거나 지난 예약은 남겨 둔다 (예약할 때와 같은 기준). */
  private cancelBooking(id: string): { text: string; summary: string } {
    const booking = this.rooms.getBooking(id);
    if (!booking) return { text: "이미 취소되었거나 없는 예약이에요.", summary: `없는 예약(${id})이라 취소하지 못함` };
    const room = this.rooms.getRoom(booking.roomId)!;
    const label = `${room.name} ${formatDate(booking.date)} ${booking.start}~${booking.end}`;
    if (`${booking.date}T${booking.start}` < nowInSeoul(this.now())) {
      return { text: "이미 시작했거나 지난 예약은 취소할 수 없어요.", summary: `${label} (${id}) 취소 거절: 이미 시작했거나 지남` };
    }
    this.rooms.cancel(id);
    return { text: `🗑️ 예약을 취소했어요 (${id})\n\n**${label}**`, summary: `${label} (${id}) 예약을 취소함` };
  }

  /** 한 달의 예약(달력 데이터)과, 대화 기록에 남길 요약. */
  private monthBookings(month: string) {
    const bookings = this.rooms.listBookingsInMonth(month).map((b) => {
      const room = this.rooms.getRoom(b.roomId)!;
      return { id: b.id, date: b.date, start: b.start, end: b.end, room: room.name, floor: room.floor, capacity: room.capacity, title: b.title, booker: b.booker };
    });
    const detail = bookings.map((b) => `${b.date} ${b.start}~${b.end} ${b.room} "${b.title}" 예약자 ${b.booker} (${b.id})`).join(", ");
    return { bookings, summary: `${month} 예약 달력을 표시함 (${bookings.length}건${detail ? `: ${detail}` : ""})` };
  }

  private log(sessionId: string): TranscriptEntry[] {
    let log = this.sessions.get(sessionId);
    if (!log) this.sessions.set(sessionId, (log = []));
    return log;
  }

  private serialize<T>(sessionId: string, fn: () => T | Promise<T>): Promise<T> {
    const next = (this.queues.get(sessionId) ?? Promise.resolve()).then(fn);
    this.queues.set(sessionId, next.catch(() => undefined));
    return next;
  }
}

function describe(c: Criteria): string {
  return `${c.date} ${c.start}~${c.end}, ${c.attendees}명`;
}

function criteriaToForm(c: Criteria): FormValues {
  const minutes = (Date.parse(`1970-01-01T${c.end}Z`) - Date.parse(`1970-01-01T${c.start}Z`)) / 60000;
  return { datetime: `${c.date}T${c.start}`, attendees: String(c.attendees), duration: String(minutes) };
}

function toInfo(ctx: Record<string, unknown>): BookingInfo {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { title: str(ctx.title), booker: str(ctx.booker) };
}

function toStatsValues(ctx: Record<string, unknown>): StatsFormValues {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { rows: str(ctx.rows), cols: str(ctx.cols), measure: str(ctx.measure), from: str(ctx.from), to: str(ctx.to) };
}

/** "2026-02" → "2026-02-28" */
function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

function toFormValues(ctx: Record<string, unknown>): FormValues {
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  return { datetime: str(ctx.datetime), attendees: str(ctx.attendees), duration: str(ctx.duration) };
}
