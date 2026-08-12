// GET /api/prices?market=US&ticker=AAPL
//
// 시세 API 키(TWELVE_DATA_API_KEY 등)를 브라우저에 노출시키면 안 되기 때문에
// 이 부분만 서버 라우트로 만듭니다. 나머지(회원가입/로그인/포트폴리오 저장)는
// 프론트에서 supabaseClient로 직접 처리하면 됩니다.
//
// 동작 순서:
//   1) price_cache 테이블에 15분 이내 값이 있으면 그걸 그대로 반환 (API 호출 절약)
//   2) 없거나 오래됐으면 실제 provider를 호출해서 새로 받아오고, 캐시에 저장
//   3) provider 호출이 실패해도 오래된 캐시라도 있으면 그거라도 반환 (완전 실패보다 나음)

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getKisAccessToken, KIS_BASE_URL } from '@/lib/kisAuth';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15분

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const ticker = searchParams.get('ticker');
  const market = searchParams.get('market'); // 'KR' | 'US'

  if (!ticker || !market) {
    return NextResponse.json(
      { error: 'ticker, market 쿼리 파라미터가 필요합니다' },
      { status: 400 }
    );
  }

  const { data: cached } = await supabaseAdmin
    .from('price_cache')
    .select('*')
    .eq('ticker', ticker)
    .eq('market', market)
    .maybeSingle();

  const isFresh =
    cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_TTL_MS;

  if (isFresh) {
    return NextResponse.json({
      price: cached.price,
      currency: cached.currency,
      cached: true,
      fetchedAt: cached.fetched_at,
    });
  }

  try {
    const fresh = await fetchPriceFromProvider(market, ticker);

    await supabaseAdmin.from('price_cache').upsert(
      {
        ticker,
        market,
        price: fresh.price,
        currency: fresh.currency,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: 'market,ticker' }
    );

    return NextResponse.json({ ...fresh, cached: false });
  } catch (err) {
    console.error('price fetch failed:', err);

    // provider 호출 실패해도 캐시가 있으면 오래된 값이라도 내려줌
    if (cached) {
      return NextResponse.json({
        price: cached.price,
        currency: cached.currency,
        cached: true,
        stale: true,
        fetchedAt: cached.fetched_at,
      });
    }

    return NextResponse.json({ error: '시세 조회에 실패했습니다' }, { status: 502 });
  }
}

async function fetchPriceFromProvider(market, ticker) {
  if (market === 'US') {
    // 예시: Twelve Data 무료 티어 (하루 800회)
    // https://twelvedata.com 에서 무료 가입 후 API 키 발급
    const res = await fetch(
      `https://api.twelvedata.com/price?symbol=${encodeURIComponent(
        ticker
      )}&apikey=${process.env.TWELVE_DATA_API_KEY}`
    );
    const data = await res.json();
    if (!data.price) throw new Error('twelve data 응답에 price 없음: ' + JSON.stringify(data));
    return { price: parseFloat(data.price), currency: 'USD' };
  }

  if (market === 'KR') {
    const code = ticker.trim();
    if (!/^\d{6}$/.test(code)) {
      throw new Error('국내 종목 티커는 6자리 숫자 종목코드여야 합니다 (예: 삼성전자 = 005930)');
    }

    const token = await getKisAccessToken();
    const res = await fetch(
      `${KIS_BASE_URL}/uapi/domestic-stock/v1/quotations/inquire-price?FID_COND_MRKT_DIV_CODE=J&FID_INPUT_ISCD=${code}`,
      {
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          authorization: `Bearer ${token}`,
          appkey: process.env.KIS_APP_KEY,
          appsecret: process.env.KIS_APP_SECRET,
          tr_id: 'FHKST01010100', // 주식현재가 시세 조회
          custtype: 'P', // 개인
        },
      }
    );
    const data = await res.json();
    const price = parseFloat(data?.output?.stck_prpr);
    if (!price) throw new Error('KIS 응답에 현재가(stck_prpr) 없음: ' + JSON.stringify(data));
    return { price, currency: 'KRW' };
  }

  throw new Error('알 수 없는 market: ' + market);
}