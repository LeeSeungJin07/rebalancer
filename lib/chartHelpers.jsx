// 메인 화면(app/page.js)과 통합 뷰(app/overview/page.js)에서 공통으로 쓰는
// 숫자 포맷 함수와 도넛 차트 컴포넌트입니다.

export function fmtKRW(n) {
  return Math.round(n).toLocaleString('ko-KR') + '원';
}
export function fmtUSD(n) {
  return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export const DONUT_COLORS = ['#A6813C', '#2F5E8C', '#C23B3B', '#4F7A63', '#7A5C8E', '#B0793F', '#3F6E6B', '#8C5B4A'];

export function Donut({ slices, size = 130 }) {
  const r = size / 2 - 13;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {slices.map((s, i) => {
        const frac = Math.max(s.value, 0) / 100;
        const dash = frac * circumference;
        const el = (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={18}
            strokeDasharray={`${dash} ${circumference - dash}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        );
        offset += dash;
        return el;
      })}
    </svg>
  );
}

export function DonutLegend({ slices, monoClassName = '' }) {
  return (
    <div className={`${monoClassName} flex flex-col gap-1.5 text-[11px]`}>
      {slices.map((s, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: s.color }} />
          <span className="text-[#1C2A33]">{s.label}</span>
          <span className="text-[#5B6B72] ml-auto pl-2">{s.value.toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}
