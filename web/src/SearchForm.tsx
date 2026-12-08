// 예약 조건 폼. 값은 서버 데이터 모델에 양방향으로 묶여 있어서, 여기서 바꾼 값을 setter로 써 넣으면
// [빈 회의실 찾기] 액션의 context가 그 값을 읽어 서버로 보낸다. 서버도 같은 값을 다시 검사한다.

const DURATIONS = [30, 60, 90, 120];
const SLOT_MINUTES = 30;

interface Props {
  title: string;
  datetime: string; // "YYYY-MM-DDTHH:MM" 또는 ""
  attendees: string;
  duration: string; // 분
  open: string; // HH:MM
  close: string; // HH:MM
  min: string; // 서울 기준 지금 YYYY-MM-DDTHH:MM. 이보다 이른 시작은 고를 수 없다.
  setDatetime: (value: string) => void;
  setAttendees: (value: string) => void;
  setDuration: (value: string) => void;
  onSubmit: () => void;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** 서버가 미리 채운 값이 보기에 없으면(예: 10:15, 45분) 보기에 끼워 넣어 그 값이 보이게 한다. */
function withValue<T>(options: T[], value: T | null, compare: (a: T, b: T) => number): T[] {
  return value === null || options.includes(value) ? options : [...options, value].sort(compare);
}

export function SearchForm(props: Props) {
  const [date = "", time = ""] = props.datetime.split("T");
  const people = Number(props.attendees) || 0;
  const minutes = Number(props.duration) || 0;

  const slots: string[] = [];
  for (let t = toMinutes(props.open); t < toMinutes(props.close); t += SLOT_MINUTES) slots.push(toTime(t));
  const inHours = (start: string) => toMinutes(start) >= toMinutes(props.open) && toMinutes(start) + minutes <= toMinutes(props.close);
  // 문자열 비교로 충분하다: 둘 다 "YYYY-MM-DDTHH:MM" 형식이다.
  const isPast = (start: string) => date !== "" && `${date}T${start}` < props.min;
  const fits = (start: string) => inHours(start) && !isPast(start);
  const ready = date !== "" && time !== "" && people > 0 && minutes > 0 && fits(time);
  const minDate = props.min.slice(0, 10);
  let hint: string | null = null;
  if (date !== "" && date < minDate) hint = "지난 날짜예요. 오늘 이후로 골라 주세요.";
  else if (time && isPast(time)) hint = "지난 시간이에요. 지금 이후로 골라 주세요.";
  else if (time && !inHours(time)) hint = `${props.open}~${props.close} 안에 끝나야 해요. 시작 시간이나 회의 시간을 바꿔 주세요.`;

  const setWhen = (d: string, t: string) => props.setDatetime(d || t ? `${d}T${t}` : "");

  return (
    <section className="search-form" aria-label={props.title}>
      <h4>{props.title}</h4>

      <label className="field">
        <span>날짜</span>
        <input type="date" min={minDate} value={date} onChange={(e) => setWhen(e.target.value, time)} />
      </label>

      <div className="field">
        <span id="search-form-time">시작 시간</span>
        <div className="chips" role="group" aria-labelledby="search-form-time">
          {withValue(slots, time || null, (a, b) => toMinutes(a) - toMinutes(b)).map((t) => (
            <button key={t} type="button" aria-pressed={t === time} disabled={!fits(t)} onClick={() => setWhen(date, t)}>
              {t}
            </button>
          ))}
        </div>
        {hint && <p className="field-hint">{hint}</p>}
      </div>

      <div className="field">
        <span id="search-form-people">참석 인원</span>
        <div className="stepper">
          <button type="button" aria-label="인원 줄이기" disabled={people <= 1} onClick={() => props.setAttendees(String(people - 1))}>
            −
          </button>
          <input
            type="number"
            min={1}
            aria-labelledby="search-form-people"
            value={props.attendees}
            onChange={(e) => props.setAttendees(e.target.value)}
          />
          <button type="button" aria-label="인원 늘리기" onClick={() => props.setAttendees(String(people + 1))}>
            +
          </button>
        </div>
      </div>

      <div className="field">
        <span id="search-form-duration">회의 시간</span>
        <div className="chips" role="group" aria-labelledby="search-form-duration">
          {withValue(DURATIONS, minutes || null, (a, b) => a - b).map((d) => (
            <button key={d} type="button" aria-pressed={d === minutes} onClick={() => props.setDuration(String(d))}>
              {d}분
            </button>
          ))}
        </div>
      </div>

      <button type="button" className="primary" disabled={!ready} onClick={props.onSubmit}>
        빈 회의실 찾기
      </button>
    </section>
  );
}
