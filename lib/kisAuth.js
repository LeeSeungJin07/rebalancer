// 한국투자증권(KIS) Open API의 접근토큰을 발급받고 캐싱합니다.
// 토큰은 24시간 유효하므로, 매 시세 조회마다 새로 발급받지 않고
// kis_token_cache 테이블에 저장해뒀다가 만료 임박 시에만 재발급합니다.
// (너무 자주 재발급을 시도하면 KIS 쪽에서 거부당할 수 있어 캐싱이 필수입니다)

import { supabaseAdmin } from '@/lib/supabaseAdmin';

// 실전투자 도메인이 기본값입니다. 모의투자 계좌로 신청했다면
// .env.local에 KIS_BASE_URL=https://openapivts.koreainvestment.com:29443 를 넣어 덮어쓰세요.
export const KIS_BASE_URL = process.env.KIS_BASE_URL || 'https://openapi.koreainvestment.com:9443';

export async function getKisAccessToken() {
  const { data: cached } = await supabaseAdmin
    .from('kis_token_cache')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  const REFRESH_BUFFER_MS = 5 * 60 * 1000; // 만료 5분 전부터는 미리 갱신
  if (cached && new Date(cached.expires_at).getTime() - REFRESH_BUFFER_MS > Date.now()) {
    return cached.access_token;
  }

  const res = await fetch(`${KIS_BASE_URL}/oauth2/tokenP`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      appkey: process.env.KIS_APP_KEY,
      appsecret: process.env.KIS_APP_SECRET,
    }),
  });
  const data = await res.json();
  if (!data.access_token) {
    throw new Error('KIS 접근토큰 발급 실패: ' + JSON.stringify(data));
  }

  const expiresInSec = data.expires_in || 86400; // 보통 24시간(86400초)
  const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

  await supabaseAdmin.from('kis_token_cache').upsert({
    id: 1,
    access_token: data.access_token,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  });

  return data.access_token;
}