import type { ContributionFormData, ContributionPaymentStatus, PaymentMethod } from '../types';

export const methodLabels: Record<PaymentMethod, string> = {
  cash: 'Tiền mặt',
  bank_transfer: 'Chuyển khoản',
  other: 'Khác',
};

/** For a <Select>. */
export const methodOptions = Object.entries(methodLabels).map(([value, label]) => ({ value, label }));

export const statusLabels: Record<ContributionPaymentStatus, string> = {
  paid: 'Đã đóng',
  partial: 'Đóng một phần',
  exempt: 'Miễn giảm',
  unpaid: 'Chưa đóng',
};

export const formatMoney = (amount: number) => `${amount.toLocaleString()} vnđ`;

export type ContributionFormErrors = Partial<Record<'name' | 'default_amount' | 'due_date', string>>;

/** Shared by the create and edit forms. An empty result means the form can be saved. */
export function validateContribution(form: Partial<ContributionFormData>): ContributionFormErrors {
  const errors: ContributionFormErrors = {};
  if (!form.name?.trim()) errors.name = 'Vui lòng nhập tên đợt thu';
  if (!form.default_amount || form.default_amount <= 0) errors.default_amount = 'Số tiền phải lớn hơn 0';
  if (!form.due_date) errors.due_date = 'Vui lòng chọn hạn đóng';
  return errors;
}
