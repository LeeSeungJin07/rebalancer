// 서버(Next.js API 라우트)에서만 쓰는 관리자용 Supabase 클라이언트.
// service role 키는 RLS를 우회할 수 있는 강력한 키이므로 절대 브라우저 코드나
// NEXT_PUBLIC_ 접두사가 붙은 환경변수에 넣지 마세요. 서버 라우트에서만 import 하세요.
//
// .env.local (서버 전용, .gitignore에 반드시 포함):
//   SUPABASE_URL=https://xxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY=eyJ...   ← Supabase 프로젝트 설정 > API > service_role

import { createClient } from '@supabase/supabase-js';

export const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);
