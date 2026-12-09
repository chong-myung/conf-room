import Anthropic from "@anthropic-ai/sdk";
import { DIMENSIONS, MEASURES } from "../domain/stats.js";
import type { ChatModel, ModelResponse, ToolCall, TranscriptEntry } from "./chat.js";

// 대화 기록과 함께 매번 그대로 보내므로 바꾸지 않는다 (바뀌면 이전 턴의 추론 블록이 무효가 된다).
// 오늘 날짜처럼 바뀌는 값은 여기가 아니라 사용자 메시지 앞에 붙인다.
const SYSTEM_PROMPT = `너는 사내 업무를 돕는 친절한 비서다. 일반적인 질문과 대화에는 간결하게 답한다.
사용자에게 보이는 글은 모두 한국어로 쓴다. 도구를 부르기 전이나 후에 덧붙이는 말도 한국어로 쓴다.
답변은 마크다운 없이 일반 텍스트로 쓴다.

회의실 관련 요청은 도구로 처리한다.
- 회의실을 찾거나 예약하려 하면 search_rooms를 부른다. 문장에 없는 값은 추측하지 말고 null로 둔다.
- 예약된 회의나 예약 현황을 보려 하면 list_bookings를 부른다. 확정된 예약을 취소하려 할 때도 list_bookings로 달력을 보여 준다. 사용자는 달력에서 그 예약을 눌러 취소한다.
- 회의실 이용 내역의 통계나 집계를 보려 하면 booking_stats를 부른다. 행과 열로 쓸 기준을 문장에서 찾고, 말하지 않은 것은 추측하지 말고 null로 둔다. 빠진 기준은 화면의 폼에서 사용자가 고른다.
- 도구를 부르면 결과가 화면에 카드로 표시된다. 카드 내용을 글로 반복하지 말고, 필요하면 한 문장만 덧붙인다.
- 예약 확정과 취소는 사용자가 카드의 버튼으로 한다. 너는 직접 예약하거나 취소할 수 없다.

날짜와 시간 규칙:
- 각 사용자 메시지 앞의 [기준 날짜]로 "내일", "다음 주 월요일" 같은 상대 날짜를 YYYY-MM-DD로 계산한다.
- 시간은 24시간제 HH:MM으로 쓴다. 오전/오후 언급 없이 1~7시면 오후로 본다.
- "1시간 반"은 90처럼 분으로 쓴다.

[화면 동작]으로 시작하는 메시지는 사용자가 카드의 버튼으로 한 일이다. 대화 맥락으로만 쓴다.`;

const nullable = (type: "string" | "integer", description: string) => ({
  anyOf: [{ type }, { type: "null" }],
  description,
});

const nullableEnum = (values: Record<string, string>, description: string) => ({
  anyOf: [{ type: "string", enum: Object.keys(values) }, { type: "null" }],
  description: `${description} (${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(", ")})`,
});

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_rooms",
    description: "조건에 맞는 빈 회의실을 찾아 화면에 보여준다. 조건이 빠지면 화면에 입력 폼이 대신 표시된다.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        date: nullable("string", "YYYY-MM-DD. 언급이 없으면 null"),
        startTime: nullable("string", "24시간제 HH:MM. 언급이 없으면 null"),
        durationMinutes: nullable("integer", "회의 길이(분). 언급이 없으면 null"),
        attendees: nullable("integer", "참석 인원. 언급이 없으면 null"),
      },
      required: ["date", "startTime", "durationMinutes", "attendees"],
      additionalProperties: false,
    },
  },
  {
    name: "list_bookings",
    description: "전체 회의실 예약을 월간 달력으로 화면에 보여준다. 주어진 날짜가 든 달을 열고 그 날을 강조한다.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { date: nullable("string", "YYYY-MM-DD. 특정 달만 언급하면 그 달의 1일. 언급이 없으면 null (오늘)") },
      required: ["date"],
      additionalProperties: false,
    },
  },
  {
    name: "booking_stats",
    description: "회의실 예약 이용 통계를 행 기준 × 열 기준의 표로 화면에 보여준다. 표에는 엑셀 다운로드 버튼이 있다. 행이나 열이 빠지면 기준을 고르는 폼이 대신 표시된다.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        rows: nullableEnum(DIMENSIONS, "표의 행 기준. 언급이 없으면 null"),
        cols: nullableEnum(DIMENSIONS, "표의 열 기준. 언급이 없으면 null"),
        measure: nullableEnum(MEASURES, "칸에 넣을 값. 언급이 없으면 null (예약 건수)"),
        from: nullable("string", "기간 시작 YYYY-MM-DD. 언급이 없으면 null (이번 달)"),
        to: nullable("string", "기간 끝 YYYY-MM-DD. 언급이 없으면 null (이번 달)"),
      },
      required: ["rows", "cols", "measure", "from", "to"],
      additionalProperties: false,
    },
  },
];

/**
 * 대화 기록 → Claude messages. 같은 기록이면 항상 같은 결과가 나와야 한다 (기록이 바이트 단위로 유지되어야 함).
 * 어시스턴트 턴은 원본 응답(raw)을 고치지 않고 그대로 보낸다. 그 사이의 항목들은 한 user 메시지로 묶는다.
 */
export function toMessages(transcript: readonly TranscriptEntry[]): Anthropic.Beta.BetaMessageParam[] {
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  let pending: Anthropic.Beta.BetaContentBlockParam[] = [];
  const flush = () => {
    if (pending.length > 0) messages.push({ role: "user", content: pending });
    pending = [];
  };
  for (const entry of transcript) {
    switch (entry.role) {
      case "assistant":
        flush();
        messages.push({ role: "assistant", content: entry.raw as Anthropic.Beta.BetaContentBlockParam[] });
        break;
      case "tool_result":
        pending.push({ type: "tool_result", tool_use_id: entry.callId, content: entry.text });
        break;
      case "note":
        pending.push({ type: "text", text: `[화면 동작] ${entry.text}` });
        break;
      case "user":
        pending.push({ type: "text", text: entry.text });
        break;
    }
  }
  flush();
  return messages;
}

export class ClaudeChatModel implements ChatModel {
  // 인증: ANTHROPIC_API_KEY 환경 변수 또는 `ant auth login` 프로필을 자동으로 읽는다.
  private readonly client = new Anthropic();

  async respond(transcript: readonly TranscriptEntry[]): Promise<ModelResponse> {
    const response = await this.client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low" },
      // 안전 분류기가 요청을 거절하면 서버가 다른 모델로 자동 재시도한다.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      messages: toMessages(transcript),
    });

    if (response.stop_reason === "refusal") return { kind: "refused" };

    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    const calls: ToolCall[] = response.content.flatMap((block) =>
      block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
    );
    return { kind: "turn", turn: { text: text || null, calls }, raw: response.content };
  }
}
