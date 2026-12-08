import { useEffect, useRef, useState, type FormEvent } from "react";
import { A2uiSurface, MarkdownContext } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import type { ActionPayload } from "@a2ui/web_core/v0_9";
import { injectBasicCatalogStyles } from "@a2ui/web_core/v0_9/basic_catalog";
import { renderMarkdown } from "@a2ui/markdown-it";
import { roomCatalog } from "./roomCatalog";

injectBasicCatalogStyles();

type Entry =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "surface"; id: string }
  | { kind: "error"; text: string };

/** 서버 응답: 일반 답변 글(있을 때만)과 A2UI 메시지 배열. */
interface AgentResponse {
  reply?: string | null;
  messages: unknown[];
}

async function post(url: string, body: unknown): Promise<AgentResponse> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json;
}

export default function App() {
  // 탭마다 대화 세션 하나. 서버가 이 ID로 대화 기록을 기억한다.
  const [sessionId] = useState(() => crypto.randomUUID());
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // 버튼 액션은 processor가 호출하므로 ref로 최신 핸들러를 연결한다.
  const onActionRef = useRef<(action: ActionPayload) => void>(() => {});
  // A2UI 메시지를 해석해 surface(화면 조각) 상태를 관리하는 공식 렌더러 코어.
  const [processor] = useState(
    () => new MessageProcessor([roomCatalog], (action) => onActionRef.current(action)),
  );

  async function run(url: string, body: object) {
    setBusy(true);
    try {
      const { reply, messages } = await post(url, { sessionId, ...body });
      // 답변 글을 먼저 붙이고, 이어서 A2UI 카드를 붙인다.
      if (reply) setEntries((es) => [...es, { kind: "assistant", text: reply }]);
      const errors = processor.processMessagesWithErrors(messages);
      if (errors.length > 0) console.error("A2UI 메시지 오류", errors);
    } catch (err) {
      setEntries((es) => [...es, { kind: "error", text: (err as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  onActionRef.current = (action) => {
    // surfaceId: 버튼이 있던 화면. 서버가 그 화면을 제자리에서 갱신할 때(달 이동) 쓴다.
    void run("/api/action", { action: { name: action.name, surfaceId: action.surfaceId, context: action.context } });
  };

  // 서버가 새 surface를 만들면 대화 목록에 끼워 넣는다.
  useEffect(() => {
    const sub = processor.onSurfaceCreated((surface) =>
      setEntries((es) => [...es, { kind: "surface", id: surface.id }]),
    );
    return () => sub.unsubscribe();
  }, [processor]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setEntries((es) => [...es, { kind: "user", text: value }]);
    setText("");
    void run("/api/chat", { text: value });
  }

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <div className="app">
        <header>회의실 예약 도우미</header>
        <main>
          {entries.length === 0 && (
            <p className="hint">무엇이든 물어보세요. 예: "내일 오후 3시에 4명 회의실 잡아줘"</p>
          )}
          {entries.map((entry, i) => {
            if (entry.kind === "user") return <div key={i} className="bubble user">{entry.text}</div>;
            if (entry.kind === "assistant") return <div key={i} className="bubble assistant">{entry.text}</div>;
            if (entry.kind === "error") return <div key={i} className="bubble error">{entry.text}</div>;
            const surface = processor.getSurfaces().get(entry.id);
            return surface ? (
              <div key={entry.id} className="agent">
                <A2uiSurface surface={surface} />
              </div>
            ) : null;
          })}
          {busy && <div className="bubble pending">생각하는 중…</div>}
          <div ref={bottomRef} />
        </main>
        <form onSubmit={onSubmit}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="회의실 예약 요청을 입력하세요"
            autoFocus
          />
          <button disabled={busy || !text.trim()}>보내기</button>
        </form>
      </div>
    </MarkdownContext.Provider>
  );
}
