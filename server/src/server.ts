import express from "express";
import { BookingAgent } from "./agent.js";
import { RoomService } from "./domain/rooms.js";
import { ClaudeChatModel } from "./llm/claude.js";

// 사내 LLM으로 바꿀 때는 여기서 다른 ChatModel 구현체를 넣으면 된다.
const agent = new BookingAgent(new ClaudeChatModel(), new RoomService());

const app = express();
app.use(express.json());

/** 브라우저 탭마다 만드는 대화 세션 ID. */
function sessionIdOf(body: unknown): string | null {
  const id = (body as { sessionId?: unknown } | undefined)?.sessionId;
  return typeof id === "string" && id.length > 0 && id.length <= 100 ? id : null;
}

// 사용자 문장 → 말풍선 글 + A2UI 메시지 배열
app.post("/api/chat", async (req, res) => {
  const sessionId = sessionIdOf(req.body);
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!sessionId || !text) {
    res.status(400).json({ error: "sessionId와 text가 필요합니다." });
    return;
  }
  try {
    res.json(await agent.handleText(sessionId, text));
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "LLM 호출에 실패했습니다. 서버 로그를 확인하세요." });
  }
});

// A2UI 버튼 액션 → A2UI 메시지 배열
app.post("/api/action", async (req, res) => {
  const sessionId = sessionIdOf(req.body);
  const action = req.body?.action;
  if (!sessionId || typeof action?.name !== "string" || typeof action?.context !== "object" || action.context === null) {
    res.status(400).json({ error: "sessionId, action.name, action.context가 필요합니다." });
    return;
  }
  const surfaceId = typeof action.surfaceId === "string" ? action.surfaceId : undefined;
  res.json({ messages: await agent.handleAction(sessionId, { name: action.name, surfaceId, context: action.context }) });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`agent server: http://localhost:${port}`));
