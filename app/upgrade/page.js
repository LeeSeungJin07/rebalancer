'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Fraunces, IBM_Plex_Mono } from 'next/font/google';
import { supabase } from '@/lib/supabaseClient';
import Link from 'next/link';

const fraunces = Fraunces({ subsets: ['latin'], weight: ['500', '600'] });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'] });

const PRO_PRICE_KRW = 4900;

const FEATURES = [
  { label: '리밸런싱 계산', free: true, pro: true },
  { label: '포트폴리오', free: '1개', pro: '무제한' },
  { label: '통합 뷰 (전체 자산 합산)', free: false, pro: true },
  { label: '실시간 시세 자동 조회', free: false, pro: true },
  { label: '배당 정보 조회', free: false, pro: true },
  { label: 'CSV 일괄 업로드', free: false, pro: true },
  { label: '리밸런싱 이력', free: true, pro: true },
  { label: '세후 실질 계산', free: true, pro: true },
  { label: '광고 없이 이용', free: false, pro: true },
];

function UpgradePageInner() {
  const searchParams = useSearchParams();
  const [user, setUser] = useState(undefined);
  const [isPro, setIsPro] = useState(false);
  const [loading, setLoading] = useState(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null));
  }, []);

  useEffect(() => {
    if (!user) return;
    supabase.from('profiles').select('is_pro').eq('id', user.id).maybeSingle().then(({ data }) => {
      setIsPro(data?.is_pro || false);
    });
  }, [user]);

  // 토스페이먼츠 SDK를 이 페이지에서만 동적으로 로드
  useEffect(() => {
    if (window.TossPayments) { setScriptReady(true); return; }
    const script = document.createElement('script');
    script.src = 'https://js.tosspayments.com/v2/standard';
    script.onload = () => setScriptReady(true);
    document.body.appendChild(script);
  }, []);

  useEffect(() => {
    if (searchParams.get('success')) setMessage({ type: 'ok', text: '결제가 완료됐습니다! Pro 기능이 활성화됐어요.' });
    if (searchParams.get('error')) setMessage({ type: 'error', text: decodeURIComponent(searchParams.get('error')) });
  }, [searchParams]);

  async function handleUpgrade() {
    if (!user) return;
    if (!scriptReady) {
      alert('결제 모듈을 불러오는 중입니다. 잠시 후 다시 시도해주세요.');
      return;
    }
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();

      // 1) 서버에 먼저 주문을 만들어달라고 요청 (클라이언트가 유저 신원을 자체적으로 주장하지 않음)
      const orderRes = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      });
      const order = await orderRes.json();
      if (!orderRes.ok) throw new Error(order.error || '주문 생성 실패');

      // 2) 토스페이먼츠 결제창 호출
      const clientKey = process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY;
      const tossPayments = window.TossPayments(clientKey);
      const payment = tossPayments.payment({ customerKey: order.customerKey });

      await payment.requestPayment({
        method: 'CARD',
        amount: { currency: 'KRW', value: order.amount },
        orderId: order.orderId,
        orderName: '리밸런서 Pro 월 구독',
        successUrl: `${window.location.origin}/api/payments/confirm`,
        failUrl: `${window.location.origin}/upgrade?error=결제가+취소되었습니다`,
        customerEmail: order.customerEmail,
      });
      // requestPayment는 성공 시 브라우저를 successUrl로 리다이렉트시키므로 이 아래는 실행되지 않음
    } catch (err) {
      // 사용자가 결제창에서 직접 취소한 경우도 여기로 옴 (에러 메시지에 안내되어 있음)
      setMessage({ type: 'error', text: err.message || '결제 요청 중 오류가 발생했습니다' });
      setLoading(false);
    }
  }

  if (user === undefined) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#F1F3ED]">
        <p className={`${mono.className} text-xs text-[#5B6B72]`}>확인 중...</p>
      </main>
    );
  }

  if (user === null) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F1F3ED] px-4">
        <p className={`${mono.className} text-sm text-[#5B6B72]`}>결제하려면 먼저 로그인해주세요.</p>
        <Link href="/login" className="text-sm text-[#A6813C] underline underline-offset-2">로그인 / 회원가입 하러 가기</Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F1F3ED] text-[#1C2A33] px-4 py-10">
      <div className="max-w-lg mx-auto">
        <div className="flex justify-between items-baseline border-b-2 border-[#1C2A33] pb-4 mb-8">
          <h1 className={`${fraunces.className} text-3xl`}>Pro 업그레이드</h1>
          <Link href="/" className={`${mono.className} text-xs text-[#5B6B72] underline underline-offset-2 hover:text-[#1C2A33]`}>
            ← 계산기로 돌아가기
          </Link>
        </div>

        {message && (
          <p className={`${mono.className} text-sm mb-6 p-3 rounded-sm border ${
            message.type === 'ok' ? 'bg-[#F6E4E1]/40 border-[#A6813C] text-[#1C2A33]' : 'bg-[#F6E4E1] border-[#C23B3B] text-[#C23B3B]'
          }`}>
            {message.text}
          </p>
        )}

        {isPro ? (
          <div className="bg-[#FAFBF7] border border-[#A6813C] rounded-sm p-6 text-center">
            <p className={`${mono.className} text-xs tracking-wide uppercase text-[#A6813C] mb-2`}>이미 Pro 회원입니다</p>
            <p className={`${mono.className} text-sm text-[#5B6B72]`}>모든 기능을 자유롭게 이용하실 수 있어요.</p>
          </div>
        ) : (
          <>
            {/* 가격 카드 */}
            <div className="bg-[#1C2A33] text-[#F1F3ED] rounded-sm p-6 mb-6 text-center">
              <p className={`${mono.className} text-[11px] tracking-widest uppercase text-[#A6813C] mb-2`}>PRO</p>
              <p className={`${fraunces.className} text-4xl mb-1`}>
                {PRO_PRICE_KRW.toLocaleString('ko-KR')}
                <span className={`${mono.className} text-sm text-[#9BA398] ml-1`}>원 / 월</span>
              </p>
              <button
                onClick={handleUpgrade}
                disabled={loading}
                className={`${mono.className} w-full mt-5 bg-[#A6813C] hover:bg-[#8C6D30] text-[#1C2A33] font-semibold rounded-sm py-3 text-sm disabled:opacity-50`}
              >
                {loading ? '결제창 여는 중...' : 'Pro로 업그레이드'}
              </button>
              <p className={`${mono.className} text-[10px] text-[#9BA398] mt-3`}>
                테스트 키로 연동되어 있어 실제로 결제되지 않습니다
              </p>
            </div>

            {/* 기능 비교표 */}
            <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm overflow-hidden">
              <div className={`${mono.className} grid grid-cols-[1fr_60px_60px] text-[10px] tracking-wide uppercase text-[#5B6B72] px-4 py-2 border-b border-[#9BA398]`}>
                <span>기능</span>
                <span className="text-center">무료</span>
                <span className="text-center">Pro</span>
              </div>
              <div className="divide-y divide-[#CBCFC2]">
                {FEATURES.map((f) => (
                  <div key={f.label} className={`${mono.className} grid grid-cols-[1fr_60px_60px] items-center px-4 py-2.5 text-xs`}>
                    <span className="text-[#1C2A33]">{f.label}</span>
                    <span className="text-center">
                      {f.free === true ? (
                        <span className="text-[#A6813C]">✓</span>
                      ) : f.free === false ? (
                        <span className="text-[#CBCFC2]">—</span>
                      ) : (
                        <span className="text-[#5B6B72]">{f.free}</span>
                      )}
                    </span>
                    <span className="text-center">
                      {f.pro === true ? (
                        <span className="text-[#A6813C] font-semibold">✓</span>
                      ) : (
                        <span className="text-[#1C2A33] font-semibold">{f.pro}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function UpgradePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center bg-[#F1F3ED]">
          <p className="text-xs text-[#5B6B72]">불러오는 중...</p>
        </main>
      }
    >
      <UpgradePageInner />
    </Suspense>
  );
}