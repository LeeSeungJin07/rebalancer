// POST /api/payments/create-order
// 결제를 시작하기 전에 호출합니다. 클라이언트가 보낸 유저 정보를 그대로 믿지 않고,
// Authorization 헤더의 Supabase 접근토큰을 서버에서 직접 검증해서 진짜 로그인한
// 유저가 맞는지 확인한 다음에만 주문을 만듭니다.

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

const PRO_PRICE_KRW = 4900; // Pro 월 구독료 — 실제 가격 정책 정해지면 여기만 바꾸면 됨

export async function POST(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace('Bearer ', '');

  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) {
    return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  }

  const orderId = `order_${crypto.randomUUID()}`;

  const { error } = await supabaseAdmin.from('orders').insert({
    order_id: orderId,
    user_id: user.id,
    amount: PRO_PRICE_KRW,
    status: 'pending',
  });
  if (error) {
    return NextResponse.json({ error: '주문 생성 실패: ' + error.message }, { status: 500 });
  }

  return NextResponse.json({ orderId, amount: PRO_PRICE_KRW, customerKey: user.id, customerEmail: user.email });
}