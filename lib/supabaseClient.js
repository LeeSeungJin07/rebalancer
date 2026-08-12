// 브라우저(프론트엔드)에서 쓰는 Supabase 클라이언트.
// 회원가입, 로그인, 로그아웃, 그리고 portfolios/holdings 조회·저장에 이걸 씁니다.
// anon key는 브라우저에 노출돼도 안전합니다 — 실제 접근 제한은 DB의 RLS 정책이 담당합니다.
//
// .env.local 에 아래 두 값을 넣어두세요 (Supabase 프로젝트 설정 > API 에서 확인):
//   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
//   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...

import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);
