# 회의실 예약 도우미 (A2UI 학습 프로젝트)

일반 대화에는 말풍선으로 답하고, 회의실 찾기·예약 현황 요청에는 **A2UI v0.9** 화면(폼, 결과 목록, 확인 카드, 예약 달력)을 그리는 예제입니다.

```
[web: React + @a2ui/react]  ──/api──▶  [server: Node + Express]
                                         ├─ llm/       대화 → 답변 또는 도구 호출 (지금은 Claude)
                                         ├─ ui/        조건 → A2UI 화면 (서버 템플릿)
                                         └─ domain/    회의실 목업 데이터·예약 로직
```

LLM은 일반 질문에 답하거나, 예약 관련 요청이면 도구(`search_rooms`, `list_bookings`)를 부릅니다.
화면은 LLM이 아니라 서버 템플릿(`server/src/ui/templates.ts`)이 만듭니다. 그래서 LLM을 바꿔도 화면은 그대로입니다.
화면은 A2UI 기본 컴포넌트에 **전용 컴포넌트**를 더한 우리 카탈로그로 그립니다.
- `shared/room-catalog.ts`: 카탈로그 ID와 전용 컴포넌트의 이름·속성. 서버와 웹이 함께 씁니다.
- `web/src/roomCatalog.tsx`: 전용 컴포넌트를 React로 그리는 법. 지금은 결과 목록 `RoomList`, 조건 입력 폼 `SearchForm`(`web/src/SearchForm.tsx`), 월간 예약 달력 `BookingCalendar`(`web/src/BookingCalendar.tsx`)가 있습니다.
- 전용 컴포넌트를 더하려면 위 두 파일에 하나씩 추가하고, 서버 템플릿에서 그 이름을 씁니다.
대화 기록은 브라우저 탭(세션)별로 서버 메모리에 남아, 같은 탭에서는 앞선 대화와 버튼으로 한 예약을 기억합니다.

## 실행

```bash
# 1) Claude 인증 (둘 중 하나)
ant auth login            # 또는 ANTHROPIC_API_KEY 환경 변수 설정

# 2) 서버 (터미널 1)
cd server && npm install && npm run dev     # http://localhost:3001

# 3) 웹 (터미널 2)
cd web && npm install && npm run dev        # http://localhost:5173
```

## 확인

```bash
cd server && npm test        # 대화 흐름 + 공식 A2UI 검증기로 메시지 스펙 검사
cd server && npm run typecheck
cd web && npm run build
```

## 흐름

0. "회의 짧게 끝내는 팁 알려줘" → **말풍선 답변** (같은 탭에서는 이어서 물어볼 수 있음)
1. "내일 오후 3시에 4명" → 조건이 다 있으면 **검색 결과**, 빠졌으면 아는 값을 채운 **입력 폼**
2. [예약하기] → **확인 카드** → [예약 확정] → **완료 카드**
3. 버튼을 누르면 A2UI 액션(`search_rooms`, `select_room`, `confirm_booking`, `cancel`, `show_month`)이 `/api/action`으로 갑니다.
4. "예약 현황 보여줘" → **월간 달력**. 예약을 누르면 달력 안에서 상세가 열리고(서버 호출 없음), ◀ ▶로 그 달력이 제자리에서 다른 달로 바뀝니다(`show_month` → 그 surface의 `updateDataModel`만 응답).

## 사내 LLM으로 바꾸려면

`server/src/llm/chat.ts`의 `ChatModel` 인터페이스를 구현한 클래스를 만들고,
`server/src/server.ts`에서 `ClaudeChatModel` 대신 넣으면 됩니다.
사내 LLM이 도구 호출(function calling)을 지원해야 합니다. 대화 기록(`TranscriptEntry[]`)을 그 LLM의 메시지 형식으로 바꾸는 부분은
`server/src/llm/claude.ts`의 `toMessages`를 참고하세요.
