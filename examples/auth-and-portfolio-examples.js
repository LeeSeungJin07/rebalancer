// 이 파일은 실행되는 라우트가 아니라 "이런 식으로 쓰면 됩니다" 참고용 예제 모음입니다.
// 실제로는 각 함수를 React 컴포넌트의 이벤트 핸들러(가입 버튼 onClick 등)에 연결해서 쓰세요.
// 인증과 CRUD는 백엔드 라우트 없이 supabaseClient로 프론트에서 직접 처리합니다.
// (RLS 정책이 DB 차원에서 접근을 막아주기 때문에 안전합니다)

import { supabase } from '@/lib/supabaseClient';

// ── 회원가입 ─────────────────────────────────────────────
// 성공하면 확인 이메일이 자동으로 발송됩니다 (Supabase Auth 설정에서 on/off 가능)
export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data.user;
}

// ── 로그인 ───────────────────────────────────────────────
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

// ── 로그아웃 ─────────────────────────────────────────────
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// ── 현재 로그인 여부 확인 (페이지 진입 시, 새로고침 시 등) ─────
export async function getCurrentUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user; // 로그인 안 돼있으면 null
}

// ── 로그인 상태 변화 구독 (로그인/로그아웃 시 UI 자동 갱신용) ────
// React 컴포넌트의 useEffect 안에서 호출하고, 반환값으로 구독 해제
export function onAuthStateChange(callback) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    callback(session?.user ?? null);
  });
  return () => subscription.unsubscribe();
}

// ── 내 포트폴리오 목록 불러오기 ───────────────────────────
// RLS 덕분에 로그인한 사용자 본인 것만 자동으로 조회됩니다.
export async function loadMyPortfolios() {
  const { data, error } = await supabase
    .from('portfolios')
    .select('*, holdings(*)')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

// ── 포트폴리오 새로 만들기 ─────────────────────────────────
export async function createPortfolio({ name, newInvestment, threshold, minTradeAmount, exchangeRate }) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('로그인이 필요합니다');

  const { data, error } = await supabase
    .from('portfolios')
    .insert({
      user_id: user.id,
      name,
      new_investment: newInvestment,
      threshold,
      min_trade_amount: minTradeAmount,
      exchange_rate: exchangeRate,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ── 보유 종목 저장 (기존 것 지우고 새로 넣는 방식 — 프로토타입엔 이게 제일 단순함) ──
export async function saveHoldings(portfolioId, holdings) {
  const { error: deleteError } = await supabase
    .from('holdings')
    .delete()
    .eq('portfolio_id', portfolioId);
  if (deleteError) throw deleteError;

  if (holdings.length === 0) return [];

  const rows = holdings.map((h, i) => ({
    portfolio_id: portfolioId,
    market: h.market,
    ticker: h.ticker,
    shares: h.shares,
    price: h.price,
    target_weight: h.weight,
    sort_order: i,
  }));

  const { data, error } = await supabase.from('holdings').insert(rows).select();
  if (error) throw error;
  return data;
}

// ── 시세 조회 (이건 서버 라우트를 거침 — API 키를 숨겨야 하니까) ──
export async function fetchPrice(market, ticker) {
  const res = await fetch(`/api/prices?market=${market}&ticker=${encodeURIComponent(ticker)}`);
  if (!res.ok) throw new Error('시세 조회 실패');
  return res.json(); // { price, currency, cached, fetchedAt }
}
