'use client';
// 맨 위 'use client' 필수: 이 페이지는 useState, onClick 같은 상호작용이 있어서
// Next.js App Router의 기본값인 서버 컴포넌트가 아니라 클라이언트 컴포넌트로 동작해야 합니다.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  function switchMode(next) {
    setMode(next);
    setError(null);
    setMessage(null);
    setConfirmPassword('');
  }

  async function handleSubmit(e) {
    e.preventDefault(); // 폼 기본 제출(새로고침) 막기
    setError(null);
    setMessage(null);

    if (mode === 'signup' && password !== confirmPassword) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'reset') {
        // 재설정 링크를 이메일로 발송. 사용자가 그 링크를 클릭하면
        // /update-password 로 이동하면서 임시 로그인 세션이 자동으로 생깁니다.
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/update-password`,
        });
        if (error) throw error;
        setMessage('가입된 이메일이라면 잠시 후 재설정 링크가 도착합니다. 메일함(스팸함도) 확인해주세요.');
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;

        if (data.session) {
          // 이메일 인증이 꺼져있으면 가입과 동시에 로그인 상태가 됨 → 바로 메인으로 이동
          router.push('/');
        } else if (data.user && data.user.identities && data.user.identities.length === 0) {
          // Supabase는 보안상(이메일 추측 공격 방지) 이미 가입된 이메일이어도 에러를 던지지 않고
          // identities를 빈 배열로 돌려줍니다. 이게 "이미 가입됨"을 구분하는 유일한 신호입니다.
          setError('이미 가입된 이메일입니다. 로그인해주세요.');
        } else {
          // 이메일 인증이 켜져있으면 인증 전까지는 로그인 세션이 없음
          setMessage('가입 완료! 이메일함에서 인증 메일을 확인한 뒤 로그인해주세요.');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push('/'); // 로그인 성공 → 메인 화면으로 이동
      }
    } catch (err) {
      // Confirm email이 꺼져있으면 Supabase가 "User already registered" 영문 에러를 그대로 던짐
      if (err.message?.toLowerCase().includes('already registered')) {
        setError('이미 가입된 이메일입니다. 로그인해주세요.');
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  const titles = { login: '로그인', signup: '회원가입', reset: '비밀번호 재설정' };
  const subtitles = {
    login: '계정으로 로그인하세요',
    signup: '이메일과 비밀번호로 가입하세요',
    reset: '가입하신 이메일로 재설정 링크를 보내드립니다',
  };
  const submitLabels = { login: '로그인', signup: '가입하기', reset: '재설정 링크 보내기' };

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-lg shadow p-8">
        <h1 className="text-xl font-semibold mb-1">{titles[mode]}</h1>
        <p className="text-sm text-gray-500 mb-6">{subtitles[mode]}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-gray-600 mb-1">이메일</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border rounded px-3 py-2 text-sm"
              placeholder="you@example.com"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <label className="block text-sm text-gray-600 mb-1">비밀번호</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border rounded px-3 py-2 text-sm"
                placeholder="6자 이상"
              />
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label className="block text-sm text-gray-600 mb-1">비밀번호 확인</label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full border rounded px-3 py-2 text-sm"
                placeholder="비밀번호를 한 번 더 입력하세요"
              />
            </div>
          )}

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="text-xs text-gray-400 underline block ml-auto"
            >
              비밀번호를 잊으셨나요?
            </button>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          {message && <p className="text-sm text-green-600">{message}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-black text-white rounded py-2 text-sm font-medium disabled:opacity-50"
          >
            {loading ? '처리 중...' : submitLabels[mode]}
          </button>
        </form>

        {mode === 'reset' ? (
          <button onClick={() => switchMode('login')} className="w-full text-center text-sm text-gray-500 mt-4 underline">
            로그인으로 돌아가기
          </button>
        ) : (
          <button
            onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
            className="w-full text-center text-sm text-gray-500 mt-4 underline"
          >
            {mode === 'login' ? '계정이 없으신가요? 회원가입' : '이미 계정이 있으신가요? 로그인'}
          </button>
        )}
      </div>
    </main>
  );
}