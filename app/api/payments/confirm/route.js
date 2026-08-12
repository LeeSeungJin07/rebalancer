// GET /api/payments/confirm?paymentKey=...&orderId=...&amount=...
// 토스페이먼츠 결제창에서 결제를 마치면 브라우저가 이 주소로 리다이렉트됩니다
// (requestPayment의 successUrl로 지정). 여기서 실제로 토스에 "승인" API를 호출해야
// 결제가 최종 완료됩니다 — 이 호출 전까지는 아직 결제가 확정된 게 아닙니다.

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const paymentKey = searchParams.get('paymentKey');
  const orderId = searchParams.get('orderId');
  const amount = searchParams.get('amount');

  if (!paymentKey || !orderId || !amount) {
    return NextResponse.redirect(new URL('/upgrade?error=잘못된+결제+응답입니다', request.url));
  }

  try {
    const basicAuth = Buffer.from(`${process.env.TOSS_SECRET_KEY}:`).toString('base64');
    const res = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${basicAuth}`,
      },
      body: JSON.stringify({ paymentKey, orderId, amount: Number(amount) }),
    });
    const data = await res.json();

    if (!res.ok) {
      console.error('토스 결제 승인 실패:', data);
      await supabaseAdmin.from('orders').update({ status: 'failed' }).eq('order_id', orderId);
      return NextResponse.redirect(new URL(`/upgrade?error=${encodeURIComponent(data.message || '결제 승인 실패')}`, request.url));
    }

    // 승인 성공 → 이 주문번호로 만들어둔 주문을 찾아서, 그 주문의 주인에게만 is_pro를 켜줌
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select('user_id, amount')
      .eq('order_id', orderId)
      .single();

    if (orderError || !order) {
      console.error('주문 정보를 찾을 수 없음:', orderId);
      return NextResponse.redirect(new URL('/upgrade?error=주문+정보를+찾을+수+없습니다', request.url));
    }

    // 금액 위변조 방지: 실제 승인된 금액이 우리가 만들어둔 주문 금액과 같은지 확인
    if (Number(amount) !== Number(order.amount)) {
      console.error('결제 금액 불일치:', { requested: order.amount, confirmed: amount });
      return NextResponse.redirect(new URL('/upgrade?error=결제+금액이+일치하지+않습니다', request.url));
    }

    await supabaseAdmin.from('orders').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('order_id', orderId);
    await supabaseAdmin.from('profiles').update({ is_pro: true }).eq('id', order.user_id);

    return NextResponse.redirect(new URL('/upgrade?success=1', request.url));
  } catch (err) {
    console.error('결제 승인 처리 중 오류:', err);
    return NextResponse.redirect(new URL('/upgrade?error=결제+처리+중+오류가+발생했습니다', request.url));
  }
}