import React from 'react';
import {
  Plane, Clapperboard, ShoppingBag, ShoppingBasket, UtensilsCrossed, House, Car, HeartPulse,
  GraduationCap, Gift, Zap, Landmark, Users, TrendingUp, Banknote, Sofa, ArrowLeftRight, ArrowDownLeft
} from 'lucide-react';

// One place for category colour + icon. Unknown categories fall back to a
// neutral tile so user-created categories still look intentional.
const META = {
  'Food & Dining': [UtensilsCrossed, '#FFEDD5', '#C2410C'],
  'Groceries': [ShoppingBasket, '#DCFCE7', '#15803D'],
  'Transport': [Car, '#E2E8F0', '#334155'],
  'Shopping': [ShoppingBag, '#F3E8FF', '#7E22CE'],
  'Bills & Utilities': [Zap, '#FEF3C7', '#A16207'],
  'Entertainment': [Clapperboard, '#FCE7F3', '#BE185D'],
  'Health': [HeartPulse, '#FEE2E2', '#B91C1C'],
  'Travel': [Plane, '#E0ECFF', '#1D4ED8'],
  'Education': [GraduationCap, '#CCFBF1', '#0F766E'],
  'Rent': [House, '#EDE9FE', '#6D28D9'],
  'Family & Personal': [Users, '#FFE4E6', '#BE123C'],
  'EMI & Loans': [Landmark, '#E2E8F0', '#475569'],
  'Gifts & Donations': [Gift, '#FCE7F3', '#BE185D'],
  'Investments': [TrendingUp, '#DCFCE7', '#166534'],
  'Cash Withdrawal': [Banknote, '#ECFCCB', '#4D7C0F'],
  'Home': [Sofa, '#FEF3C7', '#92400E'],
  'Other': [ArrowLeftRight, '#F1F5F9', '#475569']
};
const INCOME = [ArrowDownLeft, '#DCFCE7', '#15803D'];

export function categoryMeta(category, type) {
  const [Icon, bg, fg] = type === 'income' ? INCOME : (META[category] || META.Other);
  return { Icon, bg, fg };
}

export function CategoryIcon({ category, type, size = 36 }) {
  const { Icon, bg, fg } = categoryMeta(category, type);
  return <span className="sw-cat-icon" style={{ width: size, height: size, background: bg, color: fg }} aria-hidden="true"><Icon size={Math.round(size * 0.48)} strokeWidth={2}/></span>;
}

export function CategoryPill({ category }) {
  const { bg, fg } = categoryMeta(category);
  return <span className="sw-pill" style={{ background: bg, color: fg }}>{category || 'Other'}</span>;
}
