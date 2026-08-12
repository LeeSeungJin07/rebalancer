// GET /api/dividends?ticker=AAPL
// 최근 1년간(TTM, Trailing Twelve Months) 주당 배당금 합계를 반환합니다.
// 현재는 해외(US) 종목만 지원합니다 — 국내 종목은 시세 조회와 마찬가지로 아직 provider 미연결.

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 배당은 자주 안 바뀌니 24시간 캐싱

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const ticker = searchParams.get('ticker');
  if (!ticker) {
    return NextResponse.json({ error: 'ticker 쿼리 파라미터가 필요합니다' }, { status: 400 });
  }

  const { data: cached } = await supabaseAdmin
    .from('dividend_cache')
    .select('*')
    .eq('ticker', ticker)
    .maybeSingle();

  const isFresh = cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_TTL_MS;
  if (isFresh) {
    return NextResponse.json({ ttmDividend: cached.ttm_dividend, currency: cached.currency, cached: true });
  }

  try {
    const res = await fetch(
      `https://api.twelvedata.com/dividends?symbol=${encodeURIComponent(ticker)}&apikey=${process.env.TWELVE_DATA_API_KEY}`
    );
    const data = await res.json();
    const list = data.dividends || [];

    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

    const ttm = list
      .filter((d) => d.ex_date && new Date(d.ex_date) >= oneYearAgo)
      .reduce((sum, d) => sum + (parseFloat(d.amount) || 0), 0);

    await supabaseAdmin.from('dividend_cache').upsert(
      { ticker, ttm_dividend: ttm, currency: 'USD', fetched_at: new Date().toISOString() },
      { onConflict: 'ticker' }
    );

    // ttm이 0인 건 에러가 아니라 "무배당 종목"일 수 있으므로 정상 응답으로 처리
    return NextResponse.json({ ttmDividend: ttm, currency: 'USD', cached: false });
  } catch (err) {
    console.error('dividend fetch failed:', err);
    if (cached) {
      return NextResponse.json({ ttmDividend: cached.ttm_dividend, currency: cached.currency, cached: true, stale: true });
    }
    return NextResponse.json({ error: '배당 정보 조회 실패' }, { status: 502 });
  }
}