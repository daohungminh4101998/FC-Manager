import React from 'react';
import clsx from 'clsx';
import { formatMoney } from '../../utils/contribution';
import type { FundSummary } from '../../types';

const cardClass = 'bg-gray-900/60 border border-white/10 rounded-2xl p-3 sm:p-4 min-w-0';
const labelClass = 'text-xs sm:text-sm font-medium text-white/40';
const amountClass = 'text-lg sm:text-xl xl:text-2xl font-bold break-words';

interface FundTotalsProps {
  summary: FundSummary;
  /** Side by side with thin lines between them, for inside a card. Otherwise each is its own card. */
  flat?: boolean;
}

/** The team's whole fund. The balance is negative when someone paid out of their own pocket. */
export const FundTotals: React.FC<FundTotalsProps> = ({ summary, flat = false }) => {
  const amount = clsx(amountClass, flat ? 'mt-0.5 sm:mt-1' : 'mt-1 sm:mt-2');
  const spentClass = flat ? 'min-w-0 border-l border-white/10 pl-4 md:pl-5' : cardClass;
  const balanceClass = flat
    ? 'min-w-0 border-t border-white/10 pt-3 md:border-t-0 md:pt-0 md:border-l md:pl-5'
    : cardClass;

  return (
    <div className={clsx('grid grid-cols-2 md:grid-cols-3', flat ? 'gap-y-3' : 'gap-3 sm:gap-4')}>
      <div className={flat ? 'min-w-0 pr-3' : cardClass}>
        <h3 className={labelClass}>Tổng đã đóng</h3>
        <p className={clsx(amount, 'text-emerald-400')}>{formatMoney(summary.totalPaid)}</p>
      </div>
      <div className={spentClass}>
        <h3 className={labelClass}>Tổng đã chi</h3>
        <p className={clsx(amount, 'text-amber-400')}>{formatMoney(summary.totalSpent)}</p>
      </div>
      <div className={clsx(balanceClass, 'col-span-2 md:col-span-1')}>
        <h3 className={labelClass}>Quỹ còn lại</h3>
        <p className={clsx(amount, summary.balance < 0 ? 'text-red-400' : 'text-white')}>
          {formatMoney(summary.balance)}
        </p>
      </div>
    </div>
  );
};
