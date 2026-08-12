'use client';

import { useState, useEffect } from 'react';
import { Fraunces, IBM_Plex_Mono } from 'next/font/google';
import { supabase } from '@/lib/supabaseClient';
import { fmtKRW, DONUT_COLORS, Donut, DonutLegend } from '@/lib/chartHelpers';
import Link from 'next/link';

const fraunces = Fraunces({ subsets: ['latin'], weight: ['500', '600'] });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'] });

export default function OverviewPage() {
  const [user, setUser] = useState(undefined);
  const [loading, setLoading] = useState(true);
  const [exchangeRate, setExchangeRate] = useState(1380);
  const [portfolios, setPortfolios] = useState([]); // [{id, name, holdings: [...], subtotal}]
  const [combined, setCombined] = useState([]); // [{key, name, ticker, market, value}]
  const [grandTotal, setGrandTotal] = useState(0);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null));
  }, []);

  useEffect(() => {
    if (!user) return;
    (async () => {
      setLoading(true);

      // 현재 시점 환산에 쓸 환율 (전 포트폴리오에 동일하게 적용 — 저장 시점 환율이 아니라 "지금" 기준)
      let rate = exchangeRate;
      try {
        const res = await fetch('/api/fx');
        const data = await res.json();
        if (res.ok && data.rate) rate = data.rate;
        setExchangeRate(rate);
      } catch (e) {
        // 실패해도 기본값으로 계속 진행
      }

      const { data, error } = await supabase
        .from('portfolios')
        .select('id, name, sort_order, holdings(*)')
        .order('sort_order', { ascending: true });

      if (error) { console.error(error); setLoading(false); return; }

      const combinedMap = {}; // key: market:ticker → 합산된 값
      let total = 0;

      const withSubtotal = (data || []).map((p) => {
        let subtotal = 0;
        (p.holdings || []).forEach((h) => {
          const price = h.market === 'US' ? h.price * rate : h.price;
          const value = h.shares * price;
          subtotal += value;

          const key = `${h.market}:${h.ticker}`;
          if (!combinedMap[key]) {
            combinedMap[key] = { key, name: h.name || h.ticker, ticker: h.ticker, market: h.market, value: 0 };
          }
          combinedMap[key].value += value;
        });
        total += subtotal;
        return { ...p, subtotal };
      });

      setPortfolios(withSubtotal);
      setCombined(Object.values(combinedMap).sort((a, b) => b.value - a.value));
      setGrandTotal(total);
      setLoading(false);
    })();
  }, [user]);

  if (user === undefined || (user && loading)) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#F1F3ED]">
        <p className={`${mono.className} text-xs text-[#5B6B72]`}>불러오는 중...</p>
      </main>
    );
  }

  if (user === null) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F1F3ED] px-4">
        <p className={`${mono.className} text-sm text-[#5B6B72]`}>이 페이지를 보려면 로그인이 필요합니다.</p>
        <Link href="/login" className="text-sm text-[#A6813C] underline underline-offset-2">
          로그인 / 회원가입 하러 가기
        </Link>
      </main>
    );
  }

  const colorMap = {};
  combined.forEach((c, i) => { colorMap[c.key] = DONUT_COLORS[i % DONUT_COLORS.length]; });
  const slices = combined
    .filter((c) => grandTotal > 0 && (c.value / grandTotal) * 100 > 0.01)
    .map((c) => ({ label: c.name, value: grandTotal > 0 ? (c.value / grandTotal) * 100 : 0, color: colorMap[c.key] }));

  return (
    <main className="min-h-screen bg-[#F1F3ED] text-[#1C2A33] px-4 py-10">
      <div className="max-w-3xl mx-auto">
        <div className="flex justify-between items-baseline border-b-2 border-[#1C2A33] pb-4 mb-8 flex-wrap gap-2">
          <h1 className={`${fraunces.className} text-3xl`}>전체 보기</h1>
          <Link href="/" className={`${mono.className} text-xs text-[#5B6B72] underline underline-offset-2 hover:text-[#1C2A33]`}>
            ← 계산기로 돌아가기
          </Link>
        </div>

        {portfolios.length === 0 ? (
          <p className={`${mono.className} text-sm text-[#5B6B72]`}>
            아직 저장된 포트폴리오가 없습니다. 계산기에서 종목을 입력하고 저장부터 해주세요.
          </p>
        ) : (
          <>
            <p className={`${mono.className} text-sm text-[#5B6B72] mb-6`}>
              전체 포트폴리오 합산 자산 <b className="text-[#1C2A33] text-xl">{fmtKRW(grandTotal)}</b>
            </p>

            {/* 전체 구성 도넛 차트 */}
            <section className="mb-10">
              <div className="flex items-center gap-3 mb-3">
                <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>전체 구성</span>
                <span className="flex-1 h-px bg-[#CBCFC2]" />
              </div>
              <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm p-6 flex items-center justify-center gap-6 flex-wrap">
                <Donut slices={slices} size={160} />
                <DonutLegend slices={slices} monoClassName={mono.className} />
              </div>
            </section>

            {/* 포트폴리오별 비중 */}
            <section className="mb-10">
              <div className="flex items-center gap-3 mb-3">
                <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>포트폴리오별 비중</span>
                <span className="flex-1 h-px bg-[#CBCFC2]" />
              </div>
              <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm divide-y divide-[#CBCFC2]">
                {portfolios.map((p) => {
                  const pct = grandTotal > 0 ? (p.subtotal / grandTotal) * 100 : 0;
                  return (
                    <div key={p.id} className="p-4">
                      <div className="flex justify-between items-baseline mb-1.5">
                        <span className={`${fraunces.className} text-base`}>{p.name}</span>
                        <span className={`${mono.className} text-sm`}>{fmtKRW(p.subtotal)} · {pct.toFixed(1)}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E7E9E0]">
                        <div className="h-full rounded-full bg-[#A6813C]" style={{ width: `${Math.min(pct, 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 종목별 합산 내역 */}
            <section>
              <div className="flex items-center gap-3 mb-3">
                <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>종목별 합산</span>
                <span className="flex-1 h-px bg-[#CBCFC2]" />
              </div>
              <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm divide-y divide-[#CBCFC2]">
                {combined.map((c) => (
                  <div key={c.key} className="flex justify-between items-center p-3">
                    <span className={`${fraunces.className} text-sm`}>
                      {c.name}
                      <span className={`${mono.className} text-[10px] text-[#5B6B72] ml-2`}>{c.ticker}</span>
                      <span className={`${mono.className} text-[10px] text-[#5B6B72] border border-[#9BA398] rounded-full px-2 py-0.5 ml-2 align-middle`}>
                        {c.market === 'KR' ? '국내' : '해외'}
                      </span>
                    </span>
                    <span className={`${mono.className} text-sm`}>
                      {fmtKRW(c.value)} · {grandTotal > 0 ? ((c.value / grandTotal) * 100).toFixed(1) : '0.0'}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
