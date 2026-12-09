// 통계 기준 고르기 폼. 값은 서버 데이터 모델에 양방향으로 묶여 있어서, 여기서 고른 값을 setter로 써 넣으면
// [통계 보기] 액션의 context가 그 값을 읽어 서버로 보낸다. 서버도 같은 값을 다시 검사한다.
import type { StatsOption } from "../../shared/room-catalog";

interface Props {
  title: string;
  dimensions: StatsOption[];
  measures: StatsOption[];
  rows: string;
  cols: string;
  measure: string;
  from: string; // YYYY-MM-DD
  to: string;
  setRows: (value: string) => void;
  setCols: (value: string) => void;
  setMeasure: (value: string) => void;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  onSubmit: () => void;
}

function Chips({ id, label, options, value, disabled, onPick }: { id: string; label: string; options: StatsOption[]; value: string; disabled?: string; onPick: (v: string) => void }) {
  return (
    <div className="field">
      <span id={id}>{label}</span>
      <div className="chips" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} disabled={o.value === disabled} onClick={() => onPick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function StatsForm(props: Props) {
  // 행과 열은 서로 다른 기준이어야 해서, 한쪽에서 고른 기준은 다른 쪽에서 끈다.
  const ready = props.rows !== "" && props.cols !== "" && props.rows !== props.cols && props.measure !== "" && props.from !== "" && props.to !== "" && props.from <= props.to;
  return (
    <section className="search-form" aria-label={props.title}>
      <h4>{props.title}</h4>
      <Chips id="stats-form-rows" label="행 기준" options={props.dimensions} value={props.rows} disabled={props.cols} onPick={props.setRows} />
      <Chips id="stats-form-cols" label="열 기준" options={props.dimensions} value={props.cols} disabled={props.rows} onPick={props.setCols} />
      <Chips id="stats-form-measure" label="값" options={props.measures} value={props.measure} onPick={props.setMeasure} />
      <div className="field">
        <span>기간</span>
        <div className="stats-period">
          <input type="date" aria-label="시작일" value={props.from} onChange={(e) => props.setFrom(e.target.value)} />~
          <input type="date" aria-label="종료일" value={props.to} onChange={(e) => props.setTo(e.target.value)} />
        </div>
        {props.from > props.to && props.to !== "" && <p className="field-hint">시작일이 종료일보다 늦어요.</p>}
      </div>
      <button type="button" className="primary" disabled={!ready} onClick={props.onSubmit}>
        통계 보기
      </button>
    </section>
  );
}
