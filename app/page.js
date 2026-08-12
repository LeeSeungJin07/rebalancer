'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Fraunces, IBM_Plex_Mono } from 'next/font/google';
import Papa from 'papaparse';
import { supabase } from '@/lib/supabaseClient';
import { fmtKRW, fmtUSD, DONUT_COLORS, Donut, DonutLegend } from '@/lib/chartHelpers';
import AdSlot from '@/components/AdSlot';
import Link from 'next/link';

const fraunces = Fraunces({ subsets: ['latin'], weight: ['500', '600'] });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'] });

let rowCounter = 0; // 리렌더링에도 안전한 고유 id 발급용

// ── 리밸런싱 계산 로직 (변경 없음) ──
function calculateRebalancing(holdings, { newInvestment, threshold, minTradeAmount, exchangeRate, feeRate, sellTaxRate }) {
  const enriched = holdings.map((h) => {
    const priceRaw = parseFloat(h.price) || 0;
    const price = h.market === 'US' ? priceRaw * (parseFloat(exchangeRate) || 0) : priceRaw;
    return { ...h, priceRaw, price, shares: parseFloat(h.shares) || 0, weight: parseFloat(h.weight) || 0 };
  });

  const totalValue = enriched.reduce((s, h) => s + h.shares * h.price, 0) + (parseFloat(newInvestment) || 0);

  const results = enriched.map((h) => {
    const currentValue = h.shares * h.price;
    const currentWeight = totalValue > 0 ? (currentValue / totalValue) * 100 : 0;
    const targetValue = totalValue * (h.weight / 100);
    const diff = targetValue - currentValue;
    const diffWeight = Math.abs(currentWeight - h.weight);

    let tradeShares = 0;
    let action = 'hold';
    if (diffWeight >= (parseFloat(threshold) || 0) && h.price > 0) {
      const raw = Math.round(diff / h.price);
      const amountKRW = Math.abs(raw) * h.price;
      if (amountKRW >= (parseFloat(minTradeAmount) || 0)) {
        tradeShares = raw;
        action = tradeShares > 0 ? 'buy' : tradeShares < 0 ? 'sell' : 'hold';
      }
    }

    const actualShares = h.shares + tradeShares;
    const actualValue = actualShares * h.price;
    const actualWeight = totalValue > 0 ? (actualValue / totalValue) * 100 : 0;
    const weightError = actualWeight - h.weight;
    const tradeAmountKRW = Math.abs(tradeShares) * h.price; // 원화 환산 매매금액 (수수료/세금 계산 기준)
    const tradeAmountDisplay = h.market === 'US' ? Math.abs(tradeShares) * h.priceRaw : Math.abs(tradeShares) * h.price;

    // 매매 수수료: 매수/매도 공통. 세금: 국내(KR) 매도에만 증권거래세 적용
    // (해외 매도는 양도소득세 대상이지만 매입원가 정보가 없어 정확한 계산이 불가능해 반영하지 않음)
    const feeAmount = tradeAmountKRW * ((parseFloat(feeRate) || 0) / 100);
    const taxAmount = action === 'sell' && h.market === 'KR' ? tradeAmountKRW * ((parseFloat(sellTaxRate) || 0) / 100) : 0;
    const netAmountKRW = action === 'sell' ? tradeAmountKRW - feeAmount - taxAmount : tradeAmountKRW + feeAmount;

    return {
      ...h,
      currentWeight,
      action,
      tradeShares: Math.abs(tradeShares),
      tradeAmountDisplay,
      tradeAmountKRW,
      feeAmount,
      taxAmount,
      netAmountKRW,
      actualWeight,
      weightError,
    };
  });

  return { results, totalValue };
}

function emptyHolding() {
  rowCounter += 1;
  return { key: rowCounter, market: 'KR', name: '', ticker: '', shares: '', price: '', weight: '' };
}

const inputCls = `${mono.className} bg-transparent border-0 border-b border-[#CBCFC2] focus:border-[#A6813C] outline-none px-1 py-1 text-sm w-full`;
const labelCls = `${mono.className} text-[10px] tracking-wide uppercase text-[#5B6B72]`;

export default function HomePage() {
  const router = useRouter();

  function promptUpgrade(message) {
    if (confirm(message + '\n\n업그레이드 페이지로 이동할까요?')) {
      router.push('/upgrade');
    }
  }

  function promptLogin(message) {
    if (confirm(message + '\n\n로그인 페이지로 이동할까요?')) {
      router.push('/login');
    }
  }
  const [user, setUser] = useState(undefined);
  const [isPro, setIsPro] = useState(false);
  const [portfolios, setPortfolios] = useState([]); // [{id, name}]
  const [portfolioId, setPortfolioId] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [holdings, setHoldings] = useState([emptyHolding(), emptyHolding()]);
  const [newInvestment, setNewInvestment] = useState(0);
  const [threshold, setThreshold] = useState(1.5);
  const [minTradeAmount, setMinTradeAmount] = useState(50000);
  const [feeRate, setFeeRate] = useState(0.015);
  const [sellTaxRate, setSellTaxRate] = useState(0.18);
  const [exchangeRate, setExchangeRate] = useState(1380);
  const [fxStatus, setFxStatus] = useState('');
  const [fxLoading, setFxLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]); // [{id, total_value, created_at}]
  const [saveStatus, setSaveStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [priceLoadingKey, setPriceLoadingKey] = useState(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // 로그인 확인되면 내 포트폴리오 "목록"부터 가볍게 불러옴
  useEffect(() => {
    if (!user) return;
    refreshPortfolioList(true);
  }, [user]);

  // Pro 여부 조회 (profiles 테이블, 본인 것만 RLS로 조회 가능)
  useEffect(() => {
    if (!user) return;
    supabase
      .from('profiles')
      .select('is_pro')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) { console.error(error); return; }
        setIsPro(data?.is_pro || false);
      });
  }, [user]);

  async function refreshPortfolioList(autoSelectFirst) {
    const { data, error } = await supabase
      .from('portfolios')
      .select('id, name, sort_order')
      .order('sort_order', { ascending: true });
    if (error) { console.error(error); return; }
    setPortfolios(data || []);
    if (autoSelectFirst && data && data.length > 0) {
      loadPortfolio(data[0].id);
    }
    return data || [];
  }

  // 선택한 포트폴리오 1개의 상세(설정 + 보유종목)를 불러와 화면에 채움
  async function loadPortfolio(id) {
    setSwitching(true);
    try {
      const { data: p, error } = await supabase
        .from('portfolios')
        .select('*, holdings(*)')
        .eq('id', id)
        .single();
      if (error) throw error;

      setPortfolioId(p.id);
      setNewInvestment(p.new_investment);
      setThreshold(p.threshold);
      setMinTradeAmount(p.min_trade_amount);
      setFeeRate(p.fee_rate ?? 0.015);
      setSellTaxRate(p.sell_tax_rate ?? 0.18);
      setExchangeRate(p.exchange_rate);

      const loaded = (p.holdings || [])
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((h) => {
          rowCounter += 1;
          return { key: rowCounter, market: h.market, name: h.name || '', ticker: h.ticker, shares: h.shares, price: h.price, weight: h.target_weight };
        });
      setHoldings(loaded.length > 0 ? loaded : [emptyHolding(), emptyHolding()]);
      setResult(null); // 다른 포트폴리오로 넘어가면 이전 정산 결과는 지움
      setSaveStatus(`불러옴 (${new Date(p.updated_at).toLocaleString('ko-KR')})`);
      loadHistory(id);
    } catch (e) {
      console.error(e);
      setSaveStatus('불러오기 실패: ' + e.message);
    } finally {
      setSwitching(false);
    }
  }

  // 이 포트폴리오의 리밸런싱 이력(최근 20개) 조회
  async function loadHistory(pid) {
    const { data, error } = await supabase
      .from('portfolio_snapshots')
      .select('id, total_value, created_at')
      .eq('portfolio_id', pid)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) { console.error(error); return; }
    setHistory(data || []);
  }

  // 이 포트폴리오의 이력을 전부 삭제 (정산 결과 자체는 안 지워짐, 기록만 초기화)
  async function resetHistory() {
    if (!portfolioId) return;
    if (!confirm('이 포트폴리오의 리밸런싱 이력을 모두 삭제할까요? 되돌릴 수 없습니다.')) return;
    const { error } = await supabase.from('portfolio_snapshots').delete().eq('portfolio_id', portfolioId);
    if (error) { alert('초기화 실패: ' + error.message); return; }
    setHistory([]);
  }

  // 이력 항목 하나만 삭제 (정산하기를 잘못 여러 번 눌러서 생긴 중복 기록 등을 정리할 때)
  async function deleteSnapshot(id) {
    const { error } = await supabase.from('portfolio_snapshots').delete().eq('id', id);
    if (error) { alert('삭제 실패: ' + error.message); return; }
    setHistory((hs) => hs.filter((h) => h.id !== id));
  }

  async function createPortfolio() {
    if (!user) return;
    if (!isPro && portfolios.length >= 1) {
      promptUpgrade('무료 플랜은 포트폴리오 1개까지만 만들 수 있어요.\nPro로 업그레이드하면 무제한으로 만들 수 있습니다.');
      return;
    }
    const name = prompt('새 포트폴리오 이름을 입력하세요', '새 포트폴리오');
    if (!name || !name.trim()) return;

    const nextOrder = portfolios.length > 0 ? Math.max(...portfolios.map((p) => p.sort_order)) + 1 : 0;

    const { data, error } = await supabase
      .from('portfolios')
      .insert({ user_id: user.id, name: name.trim(), sort_order: nextOrder, new_investment: 0, threshold: 1.5, min_trade_amount: 50000, exchange_rate: exchangeRate })
      .select()
      .single();
    if (error) { alert('생성 실패: ' + error.message); return; }

    await refreshPortfolioList(false);
    setPortfolioId(data.id);
    setNewInvestment(0);
    setThreshold(1.5);
    setMinTradeAmount(50000);
    setFeeRate(0.015);
    setSellTaxRate(0.18);
    setHoldings([emptyHolding(), emptyHolding()]);
    setResult(null);
    setHistory([]);
    setSaveStatus('새 포트폴리오 생성됨 (아직 저장 전)');
  }

  // 바로 옆 포트폴리오와 sort_order를 맞바꿔서 순서를 옮김
  async function movePortfolio(id, direction) {
    const idx = portfolios.findIndex((p) => p.id === id);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= portfolios.length) return;

    const current = portfolios[idx];
    const target = portfolios[targetIdx];

    const { error } = await supabase.from('portfolios').update({ sort_order: target.sort_order }).eq('id', current.id);
    if (error) { alert('순서 변경 실패: ' + error.message); return; }
    const { error: error2 } = await supabase.from('portfolios').update({ sort_order: current.sort_order }).eq('id', target.id);
    if (error2) { alert('순서 변경 실패: ' + error2.message); return; }

    refreshPortfolioList(false);
  }

  async function renamePortfolio(id, currentName) {
    const name = prompt('새 이름을 입력하세요', currentName);
    if (!name || !name.trim() || name.trim() === currentName) return;
    const { error } = await supabase.from('portfolios').update({ name: name.trim() }).eq('id', id);
    if (error) { alert('이름 변경 실패: ' + error.message); return; }
    refreshPortfolioList(false);
  }

  async function deletePortfolio(id) {
    if (!confirm('이 포트폴리오를 삭제할까요? 저장된 종목도 함께 삭제되며 되돌릴 수 없습니다.')) return;
    const { error } = await supabase.from('portfolios').delete().eq('id', id);
    if (error) { alert('삭제 실패: ' + error.message); return; }

    const remaining = await refreshPortfolioList(false);
    if (id === portfolioId) {
      if (remaining.length > 0) {
        loadPortfolio(remaining[0].id);
      } else {
        setPortfolioId(null);
        setHoldings([emptyHolding(), emptyHolding()]);
        setNewInvestment(0);
        setThreshold(1.5);
        setMinTradeAmount(50000);
        setFeeRate(0.015);
        setSellTaxRate(0.18);
        setResult(null);
        setHistory([]);
        setSaveStatus('');
      }
    }
  }

  // 환율은 로그인 여부와 무관하게 페이지 열리면 바로 한 번 조회
  useEffect(() => {
    fetchExchangeRate();
  }, []);

  async function fetchExchangeRate() {
    setFxLoading(true);
    try {
      const res = await fetch('/api/fx');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '환율 조회 실패');
      setExchangeRate(data.rate);
      const timeStr = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
      setFxStatus(`${timeStr} 기준${data.cached ? ' · 캐시됨' : ''}`);
    } catch (e) {
      setFxStatus('환율 조회 실패, 직접 입력해주세요');
    } finally {
      setFxLoading(false);
    }
  }

  function updateHolding(key, field, value) {
    setHoldings((hs) => hs.map((h) => (h.key === key ? { ...h, [field]: value } : h)));
  }
  function addHolding() {
    setHoldings((hs) => [...hs, emptyHolding()]);
  }
  function removeHolding(key) {
    setHoldings((hs) => hs.filter((h) => h.key !== key));
  }

  const weightSum = holdings.reduce((s, h) => s + (parseFloat(h.weight) || 0), 0);

  function normalizeWeights() {
    if (weightSum <= 0) return;
    setHoldings((hs) => hs.map((h) => ({ ...h, weight: (((parseFloat(h.weight) || 0) / weightSum) * 100).toFixed(1) })));
  }

  // 시세 조회는 ticker(정확한 심볼) 기준으로 호출 — name은 화면 표시용일 뿐
  async function fetchPrice(key) {
    const h = holdings.find((x) => x.key === key);
    if (!h || !h.ticker.trim()) return;
    if (!user) {
      promptLogin('실시간 시세 조회는 로그인 후 이용할 수 있어요.');
      return;
    }
    if (!isPro) {
      promptUpgrade('실시간 시세 자동 조회는 Pro 전용 기능입니다.\n무료 플랜에서는 현재가를 직접 입력해주세요.');
      return;
    }
    setPriceLoadingKey(key);
    try {
      const res = await fetch(`/api/prices?market=${h.market}&ticker=${encodeURIComponent(h.ticker.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '조회 실패');
      updateHolding(key, 'price', data.price);

      // 배당 정보는 현재 해외(US) 종목만 지원 — 실패해도 시세 자체는 이미 반영됐으니 조용히 무시
      if (h.market === 'US') {
        try {
          const dres = await fetch(`/api/dividends?ticker=${encodeURIComponent(h.ticker.trim())}`);
          const ddata = await dres.json();
          if (dres.ok) updateHolding(key, 'dividendPerShare', ddata.ttmDividend);
        } catch (e) {
          // 배당 조회 실패는 무시 (시세만 있어도 계산엔 지장 없음)
        }
      }
    } catch (e) {
      alert(`${h.ticker} 시세 조회 실패: ${e.message}`);
    } finally {
      setPriceLoadingKey(null);
    }
  }

  function downloadCsvTemplate() {
    const csv = [
      '시장,기업명,티커,수량,현재가,목표비중',
      '국내,삼성전자,005930,10,71000,25',
      '해외,애플,AAPL,5,228,25',
    ].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }); // 앞의 BOM은 엑셀에서 한글 깨짐 방지용
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '리밸런서_템플릿.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCsvUpload(event) {
    const file = event.target.files[0];
    event.target.value = ''; // 같은 파일을 다시 선택해도 onChange가 또 발생하도록 초기화
    if (!file) return;

    if (!user) {
      promptLogin('CSV 업로드는 로그인 후 이용할 수 있어요.');
      return;
    }
    if (!isPro) {
      promptUpgrade('CSV 일괄 업로드는 Pro 전용 기능입니다.');
      return;
    }

    const text = await file.text();
    Papa.parse(text, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const rows = results.data
          .map((row) => {
            const marketRaw = (row['시장'] || row['market'] || '').trim();
            const market = marketRaw === '해외' || marketRaw.toUpperCase() === 'US' ? 'US' : 'KR';
            rowCounter += 1;
            return {
              key: rowCounter,
              market,
              name: (row['기업명'] || row['name'] || '').trim(),
              ticker: (row['티커'] || row['ticker'] || '').trim(),
              shares: row['수량'] || row['shares'] || '',
              price: row['현재가'] || row['price'] || '',
              weight: row['목표비중'] || row['weight'] || '',
            };
          })
          .filter((r) => r.ticker); // 티커 없는 행은 무시

        if (rows.length === 0) {
          alert('불러올 종목이 없습니다. "템플릿 다운로드"로 형식을 확인해주세요.');
          return;
        }
        setHoldings(rows);
        setResult(null);
        setSaveStatus(`CSV에서 ${rows.length}개 종목 불러옴 (아직 저장 전)`);
      },
      error: (err) => {
        alert('CSV 파일을 읽는 중 오류가 발생했습니다: ' + err.message);
      },
    });
  }

  async function calculate() {
    const r = calculateRebalancing(holdings, { newInvestment, threshold, minTradeAmount, exchangeRate, feeRate, sellTaxRate });
    setResult(r);

    if (!user) {
      // 로그인 안 한 상태에서도 계산 자체는 자유롭게 가능 — 저장만 못 하는 것뿐이라 조용히 안내만
      setSaveStatus('로그인하면 이 결과가 자동으로 저장됩니다');
      return;
    }

    const pid = await saveToSupabase(); // 정산과 동시에 지금 입력 상태를 자동 저장
    if (pid) {
      const { error } = await supabase.from('portfolio_snapshots').insert({
        portfolio_id: pid,
        total_value: r.totalValue,
        snapshot: r.results.map((x) => ({
          name: x.name,
          ticker: x.ticker,
          market: x.market,
          currentWeight: x.currentWeight,
          targetWeight: x.weight,
          action: x.action,
          tradeShares: x.tradeShares,
        })),
      });
      if (error) console.error('스냅샷 저장 실패:', error);
      loadHistory(pid);
    }
  }

  async function saveToSupabase() {
    if (!user) {
      promptLogin('저장하려면 로그인이 필요합니다.');
      return null;
    }
    setSaving(true);
    setSaveStatus('저장 중...');
    try {
      let pid = portfolioId;

      if (!pid) {
        const { data, error } = await supabase
          .from('portfolios')
          .insert({
            user_id: user.id,
            name: '내 포트폴리오',
            new_investment: newInvestment,
            threshold,
            min_trade_amount: minTradeAmount,
            fee_rate: feeRate,
            sell_tax_rate: sellTaxRate,
            exchange_rate: exchangeRate,
          })
          .select()
          .single();
        if (error) throw error;
        pid = data.id;
        setPortfolioId(pid);
      } else {
        const { error } = await supabase
          .from('portfolios')
          .update({ new_investment: newInvestment, threshold, min_trade_amount: minTradeAmount, fee_rate: feeRate, sell_tax_rate: sellTaxRate, exchange_rate: exchangeRate })
          .eq('id', pid);
        if (error) throw error;
      }

      const { error: delError } = await supabase.from('holdings').delete().eq('portfolio_id', pid);
      if (delError) throw delError;

      const rows = holdings
        .filter((h) => h.ticker.trim())
        .map((h, i) => ({
          portfolio_id: pid,
          market: h.market,
          name: h.name.trim() || null,
          ticker: h.ticker.trim(),
          shares: parseFloat(h.shares) || 0,
          price: parseFloat(h.price) || 0,
          target_weight: parseFloat(h.weight) || 0,
          sort_order: i,
        }));

      if (rows.length > 0) {
        const { error: insError } = await supabase.from('holdings').insert(rows);
        if (insError) throw insError;
      }

      setSaveStatus(`저장됨 (${new Date().toLocaleTimeString('ko-KR')})`);
      refreshPortfolioList(false);
      return pid; // calculate()에서 방금 저장된 portfolioId를 바로 쓸 수 있도록 반환
    } catch (e) {
      console.error(e);
      setSaveStatus('저장 실패: ' + e.message);
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  if (user === undefined) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#F1F3ED]">
        <p className={`${mono.className} text-xs text-[#5B6B72]`}>확인 중...</p>
      </main>
    );
  }

  const isSaveError = saveStatus.includes('실패');

  return (
    <main className="min-h-screen bg-[#F1F3ED] text-[#1C2A33] px-4 py-10">
      <div className="max-w-4xl mx-auto">

        <div className="flex justify-between items-center border-b-2 border-[#1C2A33] pb-4 mb-8 flex-wrap gap-3">
          <h1 className={`${fraunces.className} text-3xl flex items-center gap-2`}>
            리밸런서
            {user && (
              isPro ? (
                <span className={`${mono.className} text-[10px] tracking-wide px-2 py-0.5 rounded-full align-middle bg-[#A6813C] text-[#F1F3ED]`}>
                  PRO
                </span>
              ) : (
                <Link
                  href="/upgrade"
                  className={`${mono.className} text-[10px] tracking-wide px-2 py-0.5 rounded-full align-middle bg-[#EDEEE8] text-[#5B6B72] hover:bg-[#A6813C] hover:text-[#F1F3ED] transition-colors`}
                >
                  무료 플랜
                </Link>
              )
            )}
          </h1>
          <div className="flex items-center gap-4">
            {user && (
              <Link
                href="/overview"
                className={`${mono.className} text-xs border border-[#A6813C] text-[#A6813C] rounded-sm px-3 py-1.5 hover:bg-[#A6813C] hover:text-[#F1F3ED] transition-colors`}
              >
                전체 보기 →
              </Link>
            )}
            {user ? (
              <div className={`${mono.className} text-right text-[11px] text-[#5B6B72]`}>
                <div>{user.email}</div>
                <button onClick={handleSignOut} className="underline underline-offset-2 hover:text-[#1C2A33]">
                  로그아웃
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className={`${mono.className} text-xs border border-[#9BA398] text-[#5B6B72] rounded-sm px-3 py-1.5 hover:border-[#1C2A33] hover:text-[#1C2A33] transition-colors`}
              >
                로그인
              </Link>
            )}
          </div>
        </div>

        {/* 포트폴리오 선택 — 계정이 있어야 의미가 있는 기능이라 로그인 안 했을 땐 숨김 */}
        {user && (
        <section className="mb-8">
          <div className="flex items-center gap-3 mb-3">
            <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>포트폴리오</span>
            <span className="flex-1 h-px bg-[#CBCFC2]" />
          </div>
          <div className={`${mono.className} flex flex-wrap gap-2 items-center text-xs`}>
            {portfolios.map((p, i) => (
              <div
                key={p.id}
                className={`group flex items-center gap-1 rounded-full border pl-1 pr-1.5 py-1 ${
                  p.id === portfolioId ? 'border-[#1C2A33] bg-[#1C2A33] text-[#F1F3ED]' : 'border-[#9BA398] text-[#5B6B72] hover:border-[#1C2A33] hover:text-[#1C2A33]'
                }`}
              >
                <button
                  onClick={() => movePortfolio(p.id, -1)}
                  disabled={i === 0}
                  title="왼쪽으로 이동"
                  className={`px-1 opacity-0 group-hover:opacity-100 disabled:!opacity-0 ${p.id === portfolioId ? 'text-[#F1F3ED]' : 'text-[#5B6B72]'}`}
                >
                  ‹
                </button>
                <button onClick={() => loadPortfolio(p.id)} disabled={switching} className="px-1">
                  {p.name}
                </button>
                <button
                  onClick={() => movePortfolio(p.id, 1)}
                  disabled={i === portfolios.length - 1}
                  title="오른쪽으로 이동"
                  className={`px-1 opacity-0 group-hover:opacity-100 disabled:!opacity-0 ${p.id === portfolioId ? 'text-[#F1F3ED]' : 'text-[#5B6B72]'}`}
                >
                  ›
                </button>
                <button
                  onClick={() => renamePortfolio(p.id, p.name)}
                  title="이름 변경"
                  className={`opacity-0 group-hover:opacity-100 ${p.id === portfolioId ? 'text-[#F1F3ED]' : 'text-[#5B6B72]'}`}
                >
                  ✎
                </button>
                <button
                  onClick={() => deletePortfolio(p.id)}
                  title="삭제"
                  className={`opacity-0 group-hover:opacity-100 ${p.id === portfolioId ? 'text-[#F1F3ED]' : 'text-[#5B6B72]'} hover:!text-[#C23B3B]`}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              onClick={createPortfolio}
              className="rounded-full border border-dashed border-[#9BA398] text-[#5B6B72] hover:border-[#A6813C] hover:text-[#A6813C] px-3 py-1"
            >
              + 새 포트폴리오
            </button>
          </div>
        </section>
        )}

        {!user && (
          <p className={`${mono.className} text-[11px] text-[#5B6B72] -mt-4 mb-8`}>
            <Link href="/login" className="text-[#A6813C] underline underline-offset-2">로그인</Link>하면 여러 포트폴리오를 저장하고 관리할 수 있어요.
          </p>
        )}

        {/* 보유 종목 */}
        <section className="mb-8">
          <div className="flex items-center gap-3 mb-3">
            <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>보유 종목</span>
            <span className="flex-1 h-px bg-[#CBCFC2]" />
          </div>

          <div className="overflow-x-auto">
            <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm min-w-[700px]">
              {/* 헤더 라벨 */}
              <div className="grid grid-cols-[56px_1.2fr_0.9fr_0.7fr_0.8fr_0.7fr_46px_20px] gap-2 px-2.5 pt-2.5 pb-1.5 border-b border-[#9BA398]">
                <span className={labelCls}>시장</span>
                <span className={labelCls}>기업명</span>
                <span className={labelCls}>티커</span>
                <span className={labelCls}>수량</span>
                <span className={labelCls}>현재가</span>
                <span className={labelCls}>목표%</span>
                <span />
                <span />
              </div>

              <div className="divide-y divide-[#CBCFC2]">
                {holdings.map((h) => (
                  <div key={h.key} className="grid grid-cols-[56px_1.2fr_0.9fr_0.7fr_0.8fr_0.7fr_46px_20px] gap-2 items-center p-2.5">
                    <select
                      value={h.market}
                      onChange={(e) => updateHolding(h.key, 'market', e.target.value)}
                      className={`${mono.className} bg-transparent border-0 border-b border-[#CBCFC2] focus:border-[#A6813C] outline-none text-xs py-1`}
                    >
                      <option value="KR">국내</option>
                      <option value="US">해외</option>
                    </select>
                    <input
                      value={h.name}
                      onChange={(e) => updateHolding(h.key, 'name', e.target.value)}
                      placeholder="예: 삼성전자"
                      className={inputCls}
                    />
                    <input
                      value={h.ticker}
                      onChange={(e) => updateHolding(h.key, 'ticker', e.target.value)}
                      placeholder="예: 005930 / AAPL"
                      className={inputCls}
                    />
                    <input type="number" value={h.shares} onChange={(e) => updateHolding(h.key, 'shares', e.target.value)} placeholder="0" className={`${inputCls} text-right`} />
                    <input type="number" value={h.price} onChange={(e) => updateHolding(h.key, 'price', e.target.value)} placeholder="0" className={`${inputCls} text-right`} />
                    <input type="number" value={h.weight} onChange={(e) => updateHolding(h.key, 'weight', e.target.value)} placeholder="0" className={`${inputCls} text-right`} />
                    <button
                      onClick={() => fetchPrice(h.key)}
                      disabled={priceLoadingKey === h.key}
                      className={`${mono.className} text-[10px] border border-[#9BA398] rounded-sm px-1.5 py-1 text-[#5B6B72] hover:border-[#A6813C] hover:text-[#A6813C] disabled:opacity-40`}
                    >
                      {priceLoadingKey === h.key ? '···' : '시세'}
                    </button>
                    <button onClick={() => removeHolding(h.key)} className="text-[#9BA398] hover:text-[#C23B3B] text-lg leading-none">×</button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={`${mono.className} flex flex-wrap justify-between items-center gap-2 mt-2.5 text-[11px] text-[#5B6B72]`}>
            <div className="flex items-center gap-3">
              <button onClick={addHolding} className="underline underline-offset-2 hover:text-[#1C2A33]">+ 종목 추가</button>
              <label className="underline underline-offset-2 hover:text-[#1C2A33] cursor-pointer">
                CSV 업로드
                <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
              </label>
              <button onClick={downloadCsvTemplate} className="underline underline-offset-2 hover:text-[#1C2A33]">템플릿 다운로드</button>
            </div>
            <span className={Math.abs(weightSum - 100) > 0.1 && weightSum > 0 ? 'text-[#C23B3B]' : ''}>
              목표 비중 합계: <b className="text-[#1C2A33]">{weightSum.toFixed(1)}%</b>
              {Math.abs(weightSum - 100) > 0.1 && weightSum > 0 && (
                <button onClick={normalizeWeights} className="ml-2 border border-[#C23B3B] text-[#C23B3B] rounded-full px-2 py-0.5 text-[10px] hover:bg-[#F6E4E1]">
                  100%로 맞추기
                </button>
              )}
            </span>
          </div>
        </section>

        {/* 설정 */}
        <section className="mb-8">
          <div className="flex items-center gap-3 mb-3">
            <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>설정</span>
            <span className="flex-1 h-px bg-[#CBCFC2]" />
          </div>
          <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm grid grid-cols-2 sm:grid-cols-4 divide-x divide-y divide-[#CBCFC2]">
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>추가 투입 금액</label>
              <input type="number" value={newInvestment} onChange={(e) => setNewInvestment(e.target.value)} className={`${mono.className} w-full bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
              <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>현금 없이 종목 간 교환만 할 경우 0</p>
            </div>
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>임계값(%p)</label>
              <input type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} className={`${mono.className} w-full bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
              <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>현재 비중과 목표 비중 차이가 이보다 작으면 매매하지 않음</p>
            </div>
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>최소 매매금액</label>
              <input type="number" value={minTradeAmount} onChange={(e) => setMinTradeAmount(e.target.value)} className={`${mono.className} w-full bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
              <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>계산된 매매 금액이 이보다 작으면 건너뜀</p>
            </div>
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>매매 수수료율(%)</label>
              <input type="number" step="0.001" value={feeRate} onChange={(e) => setFeeRate(e.target.value)} className={`${mono.className} w-full bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
              <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>매수·매도 모두 적용, 증권사별로 다름</p>
            </div>
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>국내 매도세율(%)</label>
              <input type="number" step="0.01" value={sellTaxRate} onChange={(e) => setSellTaxRate(e.target.value)} className={`${mono.className} w-full bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
              <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>국내 매도에만 적용 (증권거래세)</p>
            </div>
            <div className="p-4">
              <label className={`${labelCls} block mb-1.5`}>USD/KRW 환율</label>
              <div className="flex items-center gap-2">
                <input type="number" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className={`${mono.className} flex-1 bg-transparent border-0 border-b border-transparent focus:border-[#A6813C] outline-none text-lg font-medium`} />
                <button
                  onClick={fetchExchangeRate}
                  disabled={fxLoading}
                  title="실시간 환율 다시 불러오기"
                  className="w-6 h-6 rounded-full border border-[#9BA398] text-[#5B6B72] hover:border-[#A6813C] hover:text-[#A6813C] disabled:opacity-40 flex items-center justify-center text-xs shrink-0"
                >
                  ↻
                </button>
              </div>
              {fxStatus && <p className={`${mono.className} text-[10px] text-[#5B6B72] mt-1`}>{fxStatus}</p>}
            </div>
          </div>
        </section>

        <div className="flex gap-3 mb-2">
          <button
            onClick={calculate}
            disabled={saving}
            className={`${fraunces.className} flex-1 bg-[#1C2A33] hover:bg-[#2C3E49] text-[#F1F3ED] rounded-sm py-3 text-base disabled:opacity-50`}
          >
            {saving ? '저장 중...' : '정산하기 →'}
          </button>
          <button onClick={saveToSupabase} disabled={saving} className={`${mono.className} border border-[#9BA398] hover:border-[#1C2A33] rounded-sm px-5 text-sm disabled:opacity-50`}>
            저장
          </button>
        </div>
        {saveStatus && (
          <p className={`${mono.className} flex items-center gap-1.5 text-[11px] mb-8 ${isSaveError ? 'text-[#C23B3B]' : 'text-[#5B6B72]'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${isSaveError ? 'bg-[#C23B3B]' : 'bg-[#A6813C]'}`} />
            {saveStatus}
          </p>
        )}

        {result && (
          <section className="mt-10">
            <div className="flex items-center gap-3 mb-4">
              <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>정산 결과</span>
              <span className="flex-1 h-px bg-[#CBCFC2]" />
            </div>
            <p className={`${mono.className} text-sm text-[#5B6B72] mb-4`}>
              기준 총 자산 <b className="text-[#1C2A33] text-base">{fmtKRW(result.totalValue)}</b>
              {(() => {
                const annualDividendKRW = result.results.reduce((sum, r) => {
                  if (!r.dividendPerShare) return sum;
                  const perShareKRW = r.market === 'US' ? r.dividendPerShare * exchangeRate : r.dividendPerShare;
                  return sum + r.shares * perShareKRW;
                }, 0);
                if (annualDividendKRW <= 0) return null;
                return (
                  <span className="ml-4">
                    예상 연간 배당금 <b className="text-[#1C2A33]">{fmtKRW(annualDividendKRW)}</b>
                  </span>
                );
              })()}
              {(() => {
                const totalCost = result.results.reduce((sum, r) => sum + (r.feeAmount || 0) + (r.taxAmount || 0), 0);
                if (totalCost <= 0) return null;
                return (
                  <span className="ml-4">
                    예상 수수료·세금 <b className="text-[#C23B3B]">−{fmtKRW(totalCost)}</b>
                  </span>
                );
              })()}
            </p>

            {(() => {
              const colorMap = {};
              result.results.forEach((r, i) => { colorMap[r.key] = DONUT_COLORS[i % DONUT_COLORS.length]; });
              const currentSlices = result.results
                .filter((r) => r.currentWeight > 0.01)
                .map((r) => ({ label: r.name.trim() || r.ticker, value: r.currentWeight, color: colorMap[r.key] }));
              const targetSlices = result.results
                .filter((r) => r.weight > 0.01)
                .map((r) => ({ label: r.name.trim() || r.ticker, value: r.weight, color: colorMap[r.key] }));

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                  <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm p-5">
                    <p className={`${mono.className} text-[10px] tracking-wide uppercase text-[#5B6B72] text-center mb-4`}>현재 구성</p>
                    <div className="flex items-center justify-center gap-5 flex-wrap">
                      <Donut slices={currentSlices} />
                      <DonutLegend slices={currentSlices} monoClassName={mono.className} />
                    </div>
                  </div>
                  <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm p-5">
                    <p className={`${mono.className} text-[10px] tracking-wide uppercase text-[#5B6B72] text-center mb-4`}>목표 구성</p>
                    <div className="flex items-center justify-center gap-5 flex-wrap">
                      <Donut slices={targetSlices} />
                      <DonutLegend slices={targetSlices} monoClassName={mono.className} />
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm divide-y divide-[#CBCFC2]">
              {result.results.map((r) => (
                <div key={r.key} className="p-4">
                  <div className="flex justify-between items-baseline mb-1 flex-wrap gap-2">
                    <span className={`${fraunces.className} text-base`}>
                      {r.name.trim() || r.ticker}
                      <span className={`${mono.className} text-[10px] text-[#5B6B72] ml-2`}>{r.ticker}</span>
                      <span className={`${mono.className} text-[10px] text-[#5B6B72] border border-[#9BA398] rounded-full px-2 py-0.5 ml-2 align-middle`}>
                        {r.market === 'KR' ? '국내' : '해외'}
                      </span>
                    </span>
                    <span
                      className={`${mono.className} text-[11px] font-semibold px-2 py-1 rounded-sm ${
                        r.action === 'buy' ? 'bg-[#F6E4E1] text-[#C23B3B]' : r.action === 'sell' ? 'bg-[#E3ECF3] text-[#2F5E8C]' : 'bg-[#EDEEE8] text-[#5B6B72]'
                      }`}
                    >
                      {r.action === 'buy' ? '매수' : r.action === 'sell' ? '매도' : '유지'}
                      {r.tradeShares ? ` · ${r.tradeShares}주` : ''}
                    </span>
                  </div>

                  <div className="relative h-3 rounded-full bg-[#E7E9E0] mt-3 mb-2">
                    <div
                      className={`absolute inset-y-0 left-0 rounded-full ${
                        r.action === 'buy' ? 'bg-[#C23B3B]' : r.action === 'sell' ? 'bg-[#2F5E8C]' : 'bg-[#A6813C]'
                      }`}
                      style={{ width: `${Math.min(Math.max(r.currentWeight, 0), 100)}%` }}
                    />
                    <div className="absolute -top-1 w-0.5 h-5 bg-[#1C2A33]" style={{ left: `${Math.min(Math.max(r.weight, 0), 100)}%` }} />
                  </div>

                  <div className={`${mono.className} text-[11px] text-[#5B6B72] flex gap-4 flex-wrap`}>
                    <span>현재 {r.currentWeight.toFixed(1)}%</span>
                    <span>목표 {r.weight.toFixed(1)}%</span>
                    <span className={r.weightError >= 0 ? 'text-[#C23B3B]' : 'text-[#2F5E8C]'}>
                      오차 {r.weightError >= 0 ? '+' : ''}{r.weightError.toFixed(2)}%p
                    </span>
                    {!!r.dividendPerShare && r.priceRaw > 0 && (
                      <span className="text-[#A6813C]">배당 {((r.dividendPerShare / r.priceRaw) * 100).toFixed(2)}%</span>
                    )}
                    {r.tradeShares > 0 && (
                      <span className="text-[#1C2A33] font-medium">
                        {r.market === 'US' ? fmtUSD(r.tradeAmountDisplay) : fmtKRW(r.tradeAmountDisplay)}
                      </span>
                    )}
                    {r.tradeShares > 0 && (r.feeAmount > 0 || r.taxAmount > 0) && (
                      <span className="text-[#5B6B72]">
                        (실질 {fmtKRW(r.netAmountKRW)}
                        {r.taxAmount > 0 ? ', 세금 포함' : ''})
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 리밸런싱 이력 */}
        {portfolioId && (
          <section className="mt-10">
            <div className="flex items-center gap-3 mb-3">
              <span className={`${mono.className} text-[11px] tracking-wider uppercase text-[#A6813C] font-semibold`}>리밸런싱 이력</span>
              <span className="flex-1 h-px bg-[#CBCFC2]" />
              {history.length > 0 && (
                <button onClick={resetHistory} className={`${mono.className} text-[11px] text-[#5B6B72] underline underline-offset-2 hover:text-[#C23B3B]`}>
                  초기화
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <p className={`${mono.className} text-xs text-[#5B6B72]`}>
                아직 정산 이력이 없습니다. "정산하기"를 누르면 여기에 기록됩니다.
              </p>
            ) : (
              <div className="bg-[#FAFBF7] border border-[#CBCFC2] rounded-sm divide-y divide-[#CBCFC2]">
                {history.map((h, i) => {
                  const prev = history[i + 1];
                  const changePct = prev && prev.total_value > 0 ? ((h.total_value - prev.total_value) / prev.total_value) * 100 : null;
                  return (
                    <div key={h.id} className={`${mono.className} group flex justify-between items-center px-4 py-2.5 text-xs`}>
                      <span className="text-[#5B6B72]">
                        {new Date(h.created_at).toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="flex items-center gap-2">
                          <b className="text-[#1C2A33] text-sm">{fmtKRW(h.total_value)}</b>
                          {changePct !== null && (
                            <span className={changePct >= 0 ? 'text-[#C23B3B]' : 'text-[#2F5E8C]'}>
                              {changePct >= 0 ? '+' : ''}{changePct.toFixed(1)}%
                            </span>
                          )}
                        </span>
                        <button
                          onClick={() => deleteSnapshot(h.id)}
                          title="이 기록만 삭제"
                          className="opacity-0 group-hover:opacity-100 text-[#9BA398] hover:text-[#C23B3B] text-sm leading-none"
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <AdSlot slot="0000000000" isPro={isPro} />
      </div>
    </main>
  );
}