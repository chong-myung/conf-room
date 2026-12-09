// 이용 통계 표. 서버가 보낸 2차원 배열(shared/room-catalog.ts의 StatsGrid)을 그대로 그린다.
// [엑셀 다운로드]는 서버를 거치지 않고 같은 배열을 .xlsx 시트로 만들어 내려받는다.
// 엑셀 라이브러리는 누를 때 불러온다 (첫 화면 번들에 넣지 않는다).
import type { StatsGrid } from "../../shared/room-catalog";

interface Props {
  title: string;
  measure: string;
  grid: StatsGrid;
  fileName: string;
}

/** 이용 시간은 0.5시간 단위라 소수가 생긴다. 소수점 둘째 자리까지만 보인다. */
const show = (v: string | number) => (typeof v === "number" ? String(Math.round(v * 100) / 100) : v);

async function download(grid: StatsGrid, fileName: string) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  await writeExcelFile(sheet(grid)).toFile(fileName);
}

/** 시트는 화면 표와 같은 모양이다. 머리줄, 행 이름, 합계 줄은 굵게 쓴다. */
function sheet(grid: StatsGrid) {
  return grid.map((row, i) =>
    row.map((value, j) => (i === 0 || j === 0 || i === grid.length - 1 ? { value, fontWeight: "bold" as const } : { value })),
  );
}

export function StatsTable({ title, measure, grid, fileName }: Props) {
  const [head = [], ...rest] = grid;
  const body = rest.slice(0, -1);
  const foot = rest.at(-1) ?? [];
  return (
    <section className="stats" aria-label="회의실 이용 통계">
      <div className="stats-header">
        <h4>{title}</h4>
        <button type="button" disabled={body.length === 0} onClick={() => void download(grid, fileName)}>
          엑셀 다운로드
        </button>
      </div>
      {body.length === 0 ? (
        <p>이 기간에는 예약이 없어요.</p>
      ) : (
        <table>
          <caption>{measure}</caption>
          <thead>
            <tr>
              {head.map((v, j) => (
                <th key={j} scope="col">
                  {v}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map(([label, ...values], i) => (
              <tr key={i}>
                <th scope="row">{label}</th>
                {values.map((v, j) => (
                  <td key={j}>{show(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              {foot.map((v, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {v}
                  </th>
                ) : (
                  <td key={j}>{show(v)}</td>
                ),
              )}
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}
