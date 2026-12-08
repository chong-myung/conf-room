import { describe, expect, it } from "vitest";
import { toMessages } from "./claude.js";
import type { TranscriptEntry } from "./chat.js";

describe("toMessages", () => {
  const raw = [
    { type: "thinking", thinking: "", signature: "sig" },
    { type: "tool_use", id: "t1", name: "search_rooms", input: { date: null } },
  ];
  const transcript: TranscriptEntry[] = [
    { role: "user", text: "u1" },
    { role: "assistant", turn: { text: null, calls: [{ id: "t1", name: "search_rooms", input: { date: null } }] }, raw },
    { role: "tool_result", callId: "t1", text: "폼을 표시함" },
    { role: "note", text: "예약 확정" },
    { role: "user", text: "u2" },
  ];

  it("도구 결과를 맨 앞에 두고 그 뒤 항목들을 한 user 메시지로 묶는다", () => {
    expect(toMessages(transcript)).toEqual([
      { role: "user", content: [{ type: "text", text: "u1" }] },
      { role: "assistant", content: raw },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "t1", content: "폼을 표시함" },
          { type: "text", text: "[화면 동작] 예약 확정" },
          { type: "text", text: "u2" },
        ],
      },
    ]);
  });

  it("어시스턴트 원본 응답(추론 블록 포함)을 고치지 않고 그대로 보낸다", () => {
    expect(toMessages(transcript)[1].content).toBe(raw);
  });

  it("기록을 덧붙여도 앞부분 메시지는 바뀌지 않는다", () => {
    const longer = toMessages([...transcript, { role: "assistant", turn: { text: "ok", calls: [] }, raw: [{ type: "text", text: "ok" }] }]);
    expect(longer.slice(0, 3)).toEqual(toMessages(transcript));
  });
});
