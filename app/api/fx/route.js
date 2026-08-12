// GET /api/fx
// USD/KRW 환율을 조회합니다. price_cache 테이블을 market='FX'로 재사용해서 캐싱합니다.
// (시세 조회와 동일한 패턴: 캐시 확인 → 없으면 provider 호출 → 캐시 갱신)

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15분
const FX_MARKET = 'FX';
const FX_TICKER = 'USDKRW';

export async function GET() {
  const { data: cached } = await supabaseAdmin
    .from('price_cache')
    .select('*')
    .eq('market', FX_MARKET)
    .eq('ticker', FX_TICKER)
    .maybeSingle();

  const isFresh = cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_TTL_MS;
  if (isFresh) {
    return NextResponse.json({ rate: cached.price, cached: true, fetchedAt: cached.fetched_at });
  }

  try {
    // Twelve Data의 exchange_rate 엔드포인트 (시세 조회와 같은 API 키 재사용)
    const res = await fetch(
      `https://api.twelvedata.com/exchange_rate?symbol=USD/KRW&apikey=${process.env.TWELVE_DATA_API_KEY}`
    );
    const data = await res.json();
    const rate = parseFloat(data.rate);
    if (!rate) throw new Error('provider 응답에 rate 없음: ' + JSON.stringify(data));

    await supabaseAdmin.from('price_cache').upsert(
      { market: FX_MARKET, ticker: FX_TICKER, price: rate, currency: 'KRW', fetched_at: new Date().toISOString() },
      { onConflict: 'market,ticker' }
    );

    return NextResponse.json({ rate, cached: false });
  } catch (err) {
    console.error('fx fetch failed:', err);
    if (cached) {
      return NextResponse.json({ rate: cached.price, cached: true, stale: true, fetchedAt: cached.fetched_at });
    }
    return NextResponse.json({ error: '환율 조회 실패' }, { status: 502 });
  }
}
