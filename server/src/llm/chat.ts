// LLM과 무관한 대화 기록 형식과 대화 모델 인터페이스.
// 지금은 ClaudeChatModel이 구현하고, 나중에 사내 LLM용 구현체를 추가해 갈아 끼운다.

/** 모델이 부른 도구. input은 모델이 만든 값이라 쓰기 전에 검증한다. */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** 모델의 한 턴: 사용자에게 보일 글(없을 수 있음)과 부른 도구들. */
export interface ModelTurn {
  text: string | null;
  calls: ToolCall[];
}

/**
 * 세션의 대화 기록. 뒤에 덧붙이기만 한다 (앞의 항목을 고치거나 지우지 않는다).
 * - user: 사용자 문장 (기준 날짜 포함)
 * - note: 사용자가 화면 버튼으로 한 일 (예약 확정 등)
 * - assistant: 모델의 턴. raw는 어댑터가 다시 보낼 원본 응답 (어댑터만 해석한다)
 * - tool_result: 서버가 도구를 실행하고 화면에 보여준 것의 요약
 */
export type TranscriptEntry =
  | { role: "user"; text: string }
  | { role: "note"; text: string }
  | { role: "assistant"; turn: ModelTurn; raw: unknown }
  | { role: "tool_result"; callId: string; text: string };

export type ModelResponse = { kind: "turn"; turn: ModelTurn; raw: unknown } | { kind: "refused" };

export interface ChatModel {
  /** 기록 전체를 보고 다음 어시스턴트 턴을 만든다. 기록은 고치지 않는다. */
  respond(transcript: readonly TranscriptEntry[]): Promise<ModelResponse>;
}
