'use client';

import { useEffect } from 'react';

// Pro 사용자에게는 광고를 아예 렌더링하지 않습니다 (프리미엄 혜택).
// 사용법: <AdSlot slot="1234567890" isPro={isPro} />
export default function AdSlot({ slot, isPro }) {
  useEffect(() => {
    if (isPro) return;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch (e) {
      console.error('AdSense push failed:', e);
    }
  }, [isPro]);

  if (isPro) return null;

  return (
    <div className="my-6 text-center">
      <p className="text-[9px] text-[#9BA398] mb-1 tracking-wide">광고</p>
      <ins
        className="adsbygoogle"
        style={{ display: 'block' }}
        data-ad-client={process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID}
        data-ad-slot={slot}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}