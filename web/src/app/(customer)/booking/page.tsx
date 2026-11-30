'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Clock,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  ArrowRight,
} from 'lucide-react';
import { RevealSection } from '@/components/RevealSection';
import { revealOrder } from '@/components/reveal-order';
import { BOOKING_CONFIG } from '@/constants/booking';

// DBから取得するメニューの型
interface DbMenu {
  id: string;
  name: string;
  categoryId: string;
  price: number;
  priceVariable: boolean; // 価格変動あり
  duration: number;
  lastBookingTime: string;
  displayOrder: number;
  category: {
    id: string;
    name: string;
    nameEn: string;
    color: string;
    displayOrder: number;
  };
}

// DBから取得するカテゴリの型
interface DbCategory {
  id: string;
  name: string;
  nameEn: string;
  color: string;
  displayOrder: number;
}

interface TimeSlot {
  time: string;
  available: boolean;
}

interface AvailabilityData {
  date: string;
  dayOfWeek: number;
  isClosed: boolean;
  slots: TimeSlot[];
  totalDuration?: number;
  totalPrice?: number;
  // SB連携でその日の空きを確かめられない時のお知らせ
  sbNotice?: string;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// カテゴリーイニシャル（エレガントなタイポグラフィ）
const CATEGORY_INITIALS: Record<string, string> = {
  "カット": "C",
  "カラー": "Co",
  "パーマ": "P",
  "トリートメント": "Tr",
  "縮毛矯正": "St",
  "スパ・トリートメント": "Sp",
  "シャンプー＆セット": "S",
  "メンズシェービング": "Sv",
  "その他": "+",
};

// カテゴリの文字色を取得
const getCategoryTextColor = (categoryName: string): string => {
  const textColors: Record<string, string> = {
    "カット": "#FFFFFF",
    "カラー": "#FFFFFF",
    "パーマ": "#1F2937",
    "縮毛矯正": "#1F2937",
    "スパ・トリートメント": "#FFFFFF",
    "シャンプー＆セット": "#1F2937",
    "メンズシェービング": "#1F2937",
  };
  return textColors[categoryName] || "#FFFFFF";
};

type DayMark = 'plenty' | 'available' | 'limited' | 'full' | 'closed' | 'unavailable' | 'unknown';

// 空き状況の印（SOGAの予約カレンダーと同じ ◎○△×）。休業日・受付期間外は日付自体を選べなくしている。
const DAY_MARKS: Partial<Record<DayMark, { symbol: string; label: string; className: string }>> = {
  plenty: { symbol: '◎', label: '余裕あり', className: 'text-accent-light' },
  available: { symbol: '○', label: '空きあり', className: 'text-sky-300' },
  limited: { symbol: '△', label: '残りわずか', className: 'text-amber-300' },
  full: { symbol: '×', label: '空きなし', className: 'text-rose-300' },
  unknown: { symbol: '－', label: '確認中', className: 'text-text-muted' },
};
const DAY_MARK_LEGEND = ['plenty', 'available', 'limited', 'full'] as const;

export default function BookingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [availability, setAvailability] = useState<AvailabilityData | null>(null);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<Array<{ date: string; startTime: string | null; endTime: string | null }>>([]);
  const [closedDays, setClosedDays] = useState<number[]>([1]); // デフォルトは月曜日
  const [specialOpenDays, setSpecialOpenDays] = useState<string[]>([]);
  // カレンダーの各日の空き状況の印（選んだメニューの所要時間で決まる）
  const [dayMarks, setDayMarks] = useState<Record<string, DayMark>>({});

  // DBから取得したメニューとカテゴリ
  const [menus, setMenus] = useState<DbMenu[]>([]);
  const [categories, setCategories] = useState<DbCategory[]>([]);
  const [isLoadingMenus, setIsLoadingMenus] = useState(true);

  // メニューとカテゴリをAPIから取得
  useEffect(() => {
    const fetchMenus = async () => {
      try {
        const res = await fetch('/api/menus');
        const data = await res.json();
        setMenus(data.menus || []);
        setCategories(data.categories || []);
      } catch (error) {
        console.error('Failed to fetch menus:', error);
      } finally {
        setIsLoadingMenus(false);
      }
    };
    fetchMenus();
  }, []);

  // 選択されたメニューの合計を計算
  const selectedMenus = selectedMenuIds
    .map(id => menus.find(m => m.id === id))
    .filter((m): m is DbMenu => m !== undefined);

  const totals = selectedMenuIds.length > 0 ? {
    totalPrice: selectedMenus.reduce((sum, m) => sum + m.price, 0),
    totalDuration: selectedMenus.reduce((sum, m) => sum + m.duration, 0),
    menuSummary: selectedMenus.map(m => m.name).join(' + '),
  } : null;

  // 月が変わったら不定休・定休日・特別営業日を取得
  useEffect(() => {
    const fetchHolidays = async () => {
      try {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth() + 1;
        const res = await fetch(`/api/holidays?year=${year}&month=${month}`);
        const data = await res.json();
        setHolidays(data.holidays || []);
        setClosedDays(data.closedDays || [1]);
        setSpecialOpenDays(data.specialOpenDays || []);
      } catch (error) {
        console.error('Failed to fetch holidays:', error);
      }
    };
    fetchHolidays();
  }, [currentMonth]);

  // 日時選択の画面では、表示中の月の各日の空き状況の印を取得
  const menuKey = selectedMenuIds.join(',');
  useEffect(() => {
    if (step !== 2 || !menuKey) return;
    const controller = new AbortController();
    const month = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}`;
    setDayMarks({});
    fetch(`/api/availability/calendar?month=${month}&menuIds=${menuKey}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data?.marks) setDayMarks(data.marks); })
      .catch(() => {});
    return () => controller.abort();
  }, [step, currentMonth, menuKey]);

  // 日付選択時に空き状況を取得
  useEffect(() => {
    if (selectedDate && selectedMenuIds.length > 0) {
      fetchAvailability(selectedDate, selectedMenuIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, selectedMenuIds]);

  // ローカル日付をYYYY-MM-DD形式に変換（タイムゾーン問題を回避）
  const formatDateLocal = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const fetchAvailability = async (date: Date, menuIds: string[]) => {
    setIsLoadingSlots(true);
    setSelectedTime(null);
    try {
      const dateStr = formatDateLocal(date);
      const res = await fetch(`/api/availability?date=${dateStr}&menuIds=${menuIds.join(',')}&demand=1`);
      const data = await res.json();
      setAvailability(data);
    } catch (error) {
      console.error('Failed to fetch availability:', error);
    } finally {
      setIsLoadingSlots(false);
    }
  };

  // カレンダー生成
  const generateCalendarDays = () => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const days: (Date | null)[] = [];
    const current = new Date(startDate);

    while (current <= lastDay || current.getDay() !== 0) {
      if (current.getMonth() === month) {
        days.push(new Date(current));
      } else if (current < firstDay) {
        days.push(null);
      } else {
        break;
      }
      current.setDate(current.getDate() + 1);
    }

    return days;
  };

  // 不定休かどうかを確認（全日休業のみ）
  const isHoliday = (date: Date) => {
    const dateStr = formatDateLocal(date);
    return holidays.some(h => h.date === dateStr && !h.startTime && !h.endTime);
  };

  // 時間帯休業があるかを確認
  const hasTimeRangeHoliday = (date: Date) => {
    const dateStr = formatDateLocal(date);
    return holidays.some(h => h.date === dateStr && h.startTime && h.endTime);
  };

  // 特別営業日かどうかを確認
  const isSpecialOpenDay = (date: Date) => {
    const dateStr = formatDateLocal(date);
    return specialOpenDays.includes(dateStr);
  };

  // 定休日かどうかを確認（曜日ベース）
  const isClosedDay = (date: Date) => {
    return closedDays.includes(date.getDay());
  };

  const isDateSelectable = (date: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (date < today) return false;

    // 定休日かつ特別営業日でなければ選択不可
    if (isClosedDay(date) && !isSpecialOpenDay(date)) return false;

    if (isHoliday(date)) return false; // 全日休業のみ選択不可

    const maxDate = new Date(today);
    maxDate.setDate(maxDate.getDate() + BOOKING_CONFIG.bookingAdvanceDays);
    if (date > maxDate) return false;

    return true;
  };

  // メニューの選択/解除を切り替え（同一カテゴリ複数選択可）
  const toggleMenuSelect = (menuId: string) => {
    const menu = menus.find(m => m.id === menuId);
    if (!menu) return;

    if (selectedMenuIds.includes(menuId)) {
      // 既に選択されていたら解除
      setSelectedMenuIds(prev => prev.filter(id => id !== menuId));
    } else {
      // 新規追加（同一カテゴリでも複数選択可能）
      setSelectedMenuIds(prev => [...prev, menuId]);
    }
    setSelectedDate(null);
    setSelectedTime(null);
    // メニュー選択後にアコーディオンを閉じる
    setExpandedCategory(null);
  };

  const handleProceedToDateTime = () => {
    if (selectedMenuIds.length === 0) return;
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDateSelect = (date: Date) => {
    if (!isDateSelectable(date)) return;
    setSelectedDate(date);
    setSelectedTime(null);
  };

  const handleTimeSelect = (time: string) => {
    setSelectedTime(time);
  };

  const handleConfirm = () => {
    if (selectedMenuIds.length === 0 || !selectedDate || !selectedTime) return;

    const dateStr = formatDateLocal(selectedDate);
    const params = new URLSearchParams({
      menuIds: selectedMenuIds.join(','),
      date: dateStr,
      time: selectedTime,
    });
    router.push(`/booking/confirm?${params.toString()}`);
  };

  // カテゴリクリック時
  const handleCategoryClick = (categoryId: string) => {
    setExpandedCategory(expandedCategory === categoryId ? null : categoryId);
  };

  // カテゴリ内の選択済みメニューを取得
  const getSelectedMenuInCategory = (categoryId: string): DbMenu | undefined => {
    return selectedMenus.find(m => m.categoryId === categoryId);
  };

  // ローディング中
  if (isLoadingMenus) {
    return (
      <div className="min-h-screen bg-dark pt-24 md:pt-32 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-text-muted">メニューを読み込み中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-dark pt-24 md:pt-32">
      {/* Hero Header */}
      <section className="container-wide pb-8 md:pb-16">
        <div className="enter-up [--enter-y:30px] [--enter-duration:0.8s] text-center">
          <p className="text-subheading mb-2 md:mb-4">Reservation</p>
          <h1 className="text-2xl md:text-display text-white mb-4 md:mb-6">ご予約</h1>
          <div className="divider-line mx-auto mb-4 md:mb-8" />
          <p className="text-sm md:text-base text-text-secondary max-w-lg mx-auto px-4">
            複数のメニューを組み合わせてご予約いただけます。
          </p>
        </div>
      </section>

      {/* Progress Steps */}
      <div className="bg-dark-lighter py-4 md:py-6 mb-6 md:mb-12 border-y border-glass-border">
        <div className="container-wide">
          <div className="flex items-center justify-center gap-2 md:gap-4">
            {[
              { num: 1, label: 'メニュー', en: 'Select' },
              { num: 2, label: '日時', en: 'Date & Time' },
              { num: 3, label: '確認', en: 'Confirm' },
            ].map((s, i) => (
              <div key={s.num} className="flex items-center">
                <div className="flex flex-col items-center">
                  <div
                    className={`w-8 h-8 md:w-10 md:h-10 rounded-full flex items-center justify-center text-xs md:text-sm font-medium transition-all ${
                      step >= s.num
                        ? 'bg-accent text-white'
                        : 'bg-glass-light text-text-muted border border-glass-border'
                    }`}
                  >
                    {step > s.num ? <Check className="w-4 h-4 md:w-5 md:h-5" /> : s.num}
                  </div>
                  <span className="mt-1 md:mt-2 text-[10px] md:text-xs text-text-muted">
                    {s.label}
                  </span>
                </div>
                {i < 2 && (
                  <div className={`w-8 sm:w-16 md:w-24 h-[2px] mx-2 md:mx-4 transition-all ${
                    step > s.num ? 'bg-accent' : 'bg-glass-border'
                  }`} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Step 1: Menu Selection */}
      {step === 1 && (
        <RevealSection as="div" bottomOffset={50} className="container-wide pb-12 md:pb-20 [--reveal-base:0.1s] [--reveal-step:0.1s]">
          {/* Category Tile Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 md:gap-6 mb-8 md:mb-12">
            {categories.map((category, categoryIndex) => {
              const categoryItems = menus.filter(item => item.categoryId === category.id);
              const categoryColor = category.color || '#888';
              const selectedMenu = getSelectedMenuInCategory(category.id);
              const isExpanded = expandedCategory === category.id;
              const hasSelection = !!selectedMenu;

              return (
                <div
                  key={category.id}
                  data-reveal="up"
                  style={revealOrder(categoryIndex)}
                  className="relative overflow-visible [--reveal-y:20px] [--reveal-duration:0.5s]"
                >
                  {/* Category Tile */}
                  <button
                    onClick={() => handleCategoryClick(category.id)}
                    className={`w-full min-h-[160px] sm:min-h-[170px] md:min-h-[190px] p-3 sm:p-4 md:p-5 border transition-all duration-300 text-left relative group rounded flex flex-col overflow-visible ${
                      hasSelection
                        ? 'bg-dark-lighter border-accent shadow-lg shadow-accent/10'
                        : isExpanded
                          ? 'bg-dark-lighter border-white/30 shadow-xl'
                          : 'bg-dark-lighter border-glass-border hover:border-white/30 hover:shadow-md'
                    }`}
                  >
                    {/* Selection Badge */}
                    {hasSelection && (
                      <div className="absolute top-2 right-2 sm:top-3 sm:right-3">
                        <div
                          className="w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: categoryColor }}
                        >
                          <Check className="w-3 h-3 sm:w-4 sm:h-4 text-white" />
                        </div>
                      </div>
                    )}

                    {/* Initial Badge */}
                    <div className="mb-2 sm:mb-3">
                      <span
                        className="inline-flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-full text-sm sm:text-base font-serif font-light tracking-wide text-white transition-transform group-hover:scale-105"
                        style={{ backgroundColor: categoryColor }}
                      >
                        {CATEGORY_INITIALS[category.name] || category.name.charAt(0)}
                      </span>
                    </div>

                    {/* Category Info */}
                    <div className="mt-auto flex-1 flex flex-col justify-end">
                      <p className="text-[8px] sm:text-[10px] text-text-muted uppercase tracking-[0.12em] sm:tracking-[0.15em] mb-0.5">
                        {category.nameEn}
                      </p>
                      <h3 className="font-medium text-xs sm:text-sm md:text-base text-white leading-tight break-words">{category.name}</h3>

                      {selectedMenu ? (
                        <div className="mt-1.5 sm:mt-2 pt-1.5 sm:pt-2 border-t border-glass-border">
                          <p className="text-[10px] sm:text-xs text-text-secondary leading-snug break-words">{selectedMenu.name}</p>
                          <p className="text-gold font-light text-xs sm:text-sm mt-0.5">
                            ¥{selectedMenu.price.toLocaleString()}{selectedMenu.priceVariable ? '〜' : ''}
                          </p>
                        </div>
                      ) : (
                        <p className="text-[9px] sm:text-[10px] text-text-muted mt-1">
                          {categoryItems.length}メニュー
                        </p>
                      )}
                    </div>

                    {/* Bottom accent */}
                    <div
                      className="absolute bottom-0 left-0 right-0 h-1 transition-opacity group-hover:opacity-100 rounded-b"
                      style={{ backgroundColor: categoryColor, opacity: hasSelection || isExpanded ? 1 : 0 }}
                    />
                  </button>

                  {/* Expanded Menu List */}
                    {isExpanded && (
                      <div className="enter-up [--enter-y:-10px] [--enter-duration:0.2s] absolute left-0 right-0 top-full z-20 mt-1 sm:mt-2">
                        <div className="bg-dark-lighter border border-glass-border shadow-xl rounded overflow-hidden max-h-[60vh] overflow-y-auto">
                          {categoryItems.map((menu, idx) => {
                            const isSelected = selectedMenuIds.includes(menu.id);
                            return (
                              <button
                                key={menu.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleMenuSelect(menu.id);
                                }}
                                className={`w-full p-3 sm:p-4 text-left transition-colors ${
                                  idx !== categoryItems.length - 1 ? 'border-b border-glass-border' : ''
                                } ${
                                  isSelected
                                    ? 'bg-accent/20'
                                    : 'hover:bg-glass-light'
                                }`}
                              >
                                <div className="flex items-start gap-2.5 sm:gap-3">
                                  <div
                                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all flex-shrink-0 mt-0.5 ${
                                      isSelected
                                        ? 'border-accent bg-accent'
                                        : 'border-text-muted'
                                    }`}
                                  >
                                    {isSelected && <Check className="w-3 h-3 text-white" />}
                                  </div>
                                  <div className="flex-1">
                                    <p className="font-medium text-sm sm:text-base text-white leading-snug mb-1">{menu.name}</p>
                                    <div className="flex items-center gap-3 text-xs sm:text-sm">
                                      <span className="text-gold font-medium">¥{menu.price.toLocaleString()}{menu.priceVariable ? '〜' : ''}</span>
                                      <span className="text-text-muted">約{menu.duration}分</span>
                                    </div>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </div>
              );
            })}
          </div>

          {/* Selected Summary */}
            {selectedMenuIds.length > 0 && totals && (
              <div className="enter-up [--enter-y:30px] [--enter-duration:0.4s] bg-dark-lighter border border-accent/50 rounded p-4 sm:p-6 md:p-8 mb-8 md:mb-12">
                <div className="flex justify-between items-start sm:items-center mb-4 sm:mb-6">
                  <div>
                    <p className="text-[10px] sm:text-xs text-text-muted uppercase tracking-wider mb-0.5 sm:mb-1">
                      Selected Menu
                    </p>
                    <h3 className="text-base sm:text-lg font-medium text-white">選択中のメニュー</h3>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedMenuIds([]);
                      setExpandedCategory(null);
                    }}
                    className="text-xs sm:text-sm text-text-muted hover:text-red-400 flex items-center gap-1 transition-colors"
                  >
                    <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    クリア
                  </button>
                </div>

                {/* Selected Menus List */}
                <div className="space-y-2 sm:space-y-3 mb-4 sm:mb-6">
                  {selectedMenus.map((menu, index) => (
                    <div
                      key={menu.id}
                      className="flex items-start justify-between py-2.5 sm:py-3 border-b border-glass-border gap-3"
                    >
                      <div className="flex items-start gap-2.5 sm:gap-4 min-w-0 flex-1">
                        <span
                          className="w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-medium flex-shrink-0 mt-0.5"
                          style={{
                            backgroundColor: menu.category.color,
                            color: getCategoryTextColor(menu.category.name)
                          }}
                        >
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-sm sm:text-base text-white break-words leading-snug">{menu.name}</p>
                          <p className="text-[10px] sm:text-xs text-text-muted">
                            {menu.category.name} / 約{menu.duration}分
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 sm:gap-4 flex-shrink-0">
                        <span className="text-gold font-light text-sm sm:text-lg whitespace-nowrap">
                          ¥{menu.price.toLocaleString()}{menu.priceVariable ? '〜' : ''}
                        </span>
                        <button
                          onClick={() => toggleMenuSelect(menu.id)}
                          className="text-text-muted hover:text-red-400 transition-colors p-1"
                        >
                          <X className="w-4 h-4 sm:w-5 sm:h-5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Totals */}
                <div className="flex justify-between items-end pt-3 sm:pt-4 border-t border-accent/50">
                  <div>
                    <p className="text-xs sm:text-sm text-text-muted">合計所要時間</p>
                    <p className="text-base sm:text-lg font-medium text-white">約{totals.totalDuration}分</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs sm:text-sm text-text-muted">合計金額</p>
                    <p className="text-xl sm:text-2xl font-light text-gold">
                      ¥{totals.totalPrice.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            )}

          {/* Next Button */}
          <div className="flex justify-center">
            <button
              onClick={handleProceedToDateTime}
              disabled={selectedMenuIds.length === 0}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 sm:gap-3 px-8 sm:px-12 py-3.5 sm:py-4 bg-accent text-white text-sm tracking-[0.15em] sm:tracking-[0.2em] uppercase transition-all duration-500 hover:bg-accent-light disabled:opacity-40 disabled:cursor-not-allowed"
            >
              日時を選択
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </RevealSection>
      )}

      {/* Step 2: Date & Time Selection */}
      {step === 2 && selectedMenuIds.length > 0 && totals && (
        <RevealSection as="div" bottomOffset={50} className="container-narrow pb-12 md:pb-20 [--reveal-base:0.1s] [--reveal-step:0.1s]">
          {/* Selected Menu Summary */}
          <div
            data-reveal="up"
            style={revealOrder(0)}
            className="bg-dark-lighter border border-glass-border rounded p-4 sm:p-6 mb-6 sm:mb-8"
          >
            <div className="flex flex-wrap gap-2 sm:gap-3 mb-3 sm:mb-4">
              {selectedMenus.map((menu, index) => (
                <span
                  key={menu.id}
                  className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-sm text-white bg-glass-light rounded"
                  style={{
                    borderLeft: `3px solid ${menu.category.color}`,
                  }}
                >
                  <span
                    className="w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[10px] sm:text-xs flex-shrink-0"
                    style={{
                      backgroundColor: menu.category.color,
                      color: getCategoryTextColor(menu.category.name)
                    }}
                  >
                    {index + 1}
                  </span>
                  <span className="truncate">{menu.name}</span>
                </span>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 sm:gap-0 pt-3 sm:pt-4 border-t border-glass-border">
              <span className="font-medium text-sm sm:text-base text-gold">
                ¥{totals.totalPrice.toLocaleString()}
                <span className="text-xs sm:text-sm text-text-muted ml-2">
                  （約{totals.totalDuration}分）
                </span>
              </span>
              <button
                onClick={() => setStep(1)}
                className="text-xs sm:text-sm px-4 py-2 bg-accent hover:bg-accent-light text-white border border-accent-light hover:border-accent rounded transition-all self-start sm:self-auto"
              >
                メニューを変更
              </button>
            </div>
          </div>

          {/* Calendar */}
          <div
            data-reveal="up"
            style={revealOrder(1)}
            className="bg-dark-lighter border border-glass-border rounded p-3 sm:p-4 mb-4 sm:mb-6 max-w-sm mx-auto"
          >
            <div className="flex items-center justify-between mb-2 sm:mb-3">
              <button
                onClick={() =>
                  setCurrentMonth(
                    new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1)
                  )
                }
                className="p-1 hover:bg-glass-light transition-colors rounded text-white"
                aria-label="前の月"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm sm:text-lg font-medium flex items-center gap-1.5 sm:gap-2 text-white">
                <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-accent-light" />
                {currentMonth.getFullYear()}年{currentMonth.getMonth() + 1}月
              </div>
              <button
                onClick={() =>
                  setCurrentMonth(
                    new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1)
                  )
                }
                className="p-1 hover:bg-glass-light transition-colors rounded text-white"
                aria-label="次の月"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-0.5 mb-0.5">
              {WEEKDAYS.map((day, i) => (
                <div
                  key={day}
                  className={`text-center text-[10px] sm:text-xs py-1 font-medium ${
                    i === 0
                      ? 'text-red-400'
                      : i === 6
                        ? 'text-blue-400'
                        : 'text-text-muted'
                  }`}
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-0.5">
              {generateCalendarDays().map((date, i) => {
                if (!date) {
                  return <div key={i} className="aspect-square" />;
                }
                const isSelectable = isDateSelectable(date);
                const isSelected = selectedDate?.toDateString() === date.toDateString();
                const isClosed = isClosedDay(date) && !isSpecialOpenDay(date);
                const holiday = isHoliday(date);
                const hasTimeHoliday = hasTimeRangeHoliday(date);
                const mark = isSelectable ? DAY_MARKS[dayMarks[formatDateLocal(date)]] : undefined;

                const getTitle = () => {
                  if (isClosed) return '定休日';
                  if (holiday) return '臨時休業';
                  if (hasTimeHoliday) return mark ? `一部時間帯休業・${mark.label}` : '一部時間帯休業';
                  return mark?.label;
                };

                return (
                  <button
                    key={i}
                    onClick={() => handleDateSelect(date)}
                    disabled={!isSelectable}
                    title={getTitle()}
                    aria-label={`${date.getMonth() + 1}月${date.getDate()}日${getTitle() ? ` ${getTitle()}` : ''}`}
                    className={`aspect-square flex flex-col items-center justify-center gap-0.5 text-[11px] sm:text-xs font-medium transition-all rounded relative ${
                      isSelected
                        ? 'bg-accent text-white'
                        : isSelectable
                          ? 'text-white hover:bg-glass-light'
                          : 'text-text-muted/30 cursor-not-allowed'
                    } ${isClosed || holiday ? 'text-text-muted/30' : ''} ${
                      date.getDay() === 0 && isSelectable ? 'text-red-400' : ''
                    } ${date.getDay() === 6 && isSelectable ? 'text-blue-400' : ''}`}
                  >
                    <span className="leading-none">{date.getDate()}</span>
                    {mark && (
                      <span
                        aria-hidden="true"
                        className={`text-[9px] sm:text-[10px] leading-none ${isSelected ? 'text-white' : mark.className}`}
                      >
                        {mark.symbol}
                      </span>
                    )}
                    {hasTimeHoliday && isSelectable && (
                      <span className="absolute bottom-0.5 right-0.5 w-1 h-1 bg-yellow-400 rounded-full" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[9px] sm:text-[10px] text-text-muted">
              {DAY_MARK_LEGEND.map((key) => DAY_MARKS[key] && (
                <span key={key} className="inline-flex items-center gap-1">
                  <span aria-hidden="true" className={DAY_MARKS[key]!.className}>{DAY_MARKS[key]!.symbol}</span>
                  {DAY_MARKS[key]!.label}
                </span>
              ))}
            </div>

            {closedDays.length > 0 && (
              <p className="text-[9px] sm:text-[10px] text-text-muted mt-2 text-center">
                ※ {closedDays.map(d => WEEKDAYS[d]).join('・')}曜日は定休日です
              </p>
            )}
          </div>

          {/* Time Slots */}
          {selectedDate && (
            <div className="enter-up [--enter-duration:0.4s] bg-dark-lighter border border-glass-border rounded p-4 sm:p-6 md:p-8">
              <div className="text-sm sm:text-lg font-medium mb-4 sm:mb-6 flex items-center gap-2 sm:gap-3 text-white">
                <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-accent-light" />
                <span>
                  {selectedDate.getMonth() + 1}月{selectedDate.getDate()}日（
                  {WEEKDAYS[selectedDate.getDay()]}）の空き状況
                </span>
              </div>

              {isLoadingSlots ? (
                <div className="text-center py-8 sm:py-12 text-text-muted">
                  <div className="inline-block w-6 h-6 sm:w-8 sm:h-8 border-2 border-accent border-t-transparent rounded-full animate-spin mb-2 sm:mb-3" />
                  <p className="text-sm sm:text-base">読み込み中...</p>
                </div>
              ) : availability?.isClosed ? (
                <div className="text-center py-8 sm:py-12 text-text-muted text-sm sm:text-base">
                  定休日です
                </div>
              ) : availability?.sbNotice ? (
                <div className="text-center py-8 sm:py-12 text-text-muted text-sm sm:text-base">
                  {availability.sbNotice}
                </div>
              ) : availability?.slots.length === 0 ? (
                <div className="text-center py-8 sm:py-12 text-text-muted text-sm sm:text-base">
                  予約可能な時間がありません
                </div>
              ) : (
                <div className="space-y-3 sm:space-y-4">
                  {(() => {
                    // 時間帯ごとにグループ化
                    const slotsByHour: Record<string, TimeSlot[]> = {};
                    availability?.slots.forEach((slot) => {
                      const hour = slot.time.split(':')[0];
                      if (!slotsByHour[hour]) {
                        slotsByHour[hour] = [];
                      }
                      slotsByHour[hour].push(slot);
                    });

                    // 時間順にソート
                    const sortedEntries = Object.entries(slotsByHour).sort(
                      ([a], [b]) => parseInt(a) - parseInt(b)
                    );

                    return sortedEntries.map(([hour, slots]) => (
                      <div key={hour} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                        <span className="text-xs sm:text-sm text-text-muted font-medium sm:w-14 sm:flex-shrink-0">
                          {parseInt(hour)}時
                        </span>
                        <div className="grid grid-cols-6 gap-1.5 sm:gap-2 flex-1">
                          {slots.map((slot) => (
                            <button
                              key={slot.time}
                              onClick={() => slot.available && handleTimeSelect(slot.time)}
                              disabled={!slot.available}
                              className={`py-2 sm:py-2.5 text-xs sm:text-sm font-medium border transition-all rounded ${
                                selectedTime === slot.time
                                  ? 'bg-accent text-white border-accent'
                                  : slot.available
                                    ? 'border-glass-border text-white hover:border-accent'
                                    : 'border-glass-border bg-glass-light/30 text-text-muted/50 cursor-not-allowed'
                              }`}
                            >
                              {slot.time}
                            </button>
                          ))}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row justify-between gap-3 sm:gap-4 mt-6 sm:mt-10">
            <button
              onClick={() => setStep(1)}
              className="order-2 sm:order-1 w-full sm:w-auto px-6 sm:px-8 py-3 sm:py-4 text-xs sm:text-sm tracking-[0.15em] sm:tracking-[0.2em] uppercase border border-glass-border text-white hover:bg-glass-light transition-colors rounded"
            >
              戻る
            </button>
            <button
              onClick={handleConfirm}
              disabled={!selectedTime}
              className="order-1 sm:order-2 w-full sm:w-auto inline-flex items-center justify-center gap-2 sm:gap-3 px-6 sm:px-8 py-3 sm:py-4 bg-accent text-white text-xs sm:text-sm tracking-[0.15em] sm:tracking-[0.2em] uppercase transition-all duration-500 hover:bg-accent-light disabled:opacity-40 disabled:cursor-not-allowed rounded"
            >
              予約内容を確認
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </RevealSection>
      )}
    </div>
  );
}
