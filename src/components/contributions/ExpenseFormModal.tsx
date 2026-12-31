import React, { useState } from 'react';
import { Button } from '../ui/Button';
import { Input, MoneyInput, Select } from '../ui/FormControls';
import { Modal } from '../ui/Modal';
import { ProofPicker } from './ProofPicker';
import { formatMoney, methodOptions } from '../../utils/contribution';
import type { ExpenseFormData, ImageChange, PaymentMethod } from '../../types';

interface ExpenseFormModalProps {
  title: string;
  submitLabel: string;
  initialValues: ExpenseFormData;
  /** The expense's saved receipt, when editing one that has it. */
  receiptPath?: string | null;
  /** What the fund holds without this expense, to warn when it isn't enough. */
  available: number;
  /** The form stays locked until this settles. Closing it on success is up to the caller. */
  onSubmit: (values: ExpenseFormData, receipt: ImageChange) => Promise<void>;
  onClose: () => void;
}

/** Records an expense or edits one. Mount it only while open: it reads `initialValues` once. */
export const ExpenseFormModal: React.FC<ExpenseFormModalProps> = ({
  title,
  submitLabel,
  initialValues,
  receiptPath = null,
  available,
  onSubmit,
  onClose,
}) => {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<{ description?: string; amount?: string; spentAt?: string }>({});
  const [isSaving, setIsSaving] = useState(false);
  const [receipt, setReceipt] = useState<ImageChange>(undefined);
  const balanceAfter = available - values.amount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const formErrors = {
      description: values.description.trim() ? undefined : 'Vui lòng nhập nội dung chi',
      amount: values.amount > 0 ? undefined : 'Số tiền phải lớn hơn 0',
      spentAt: values.spentAt ? undefined : 'Vui lòng chọn ngày chi',
    };
    setErrors(formErrors);
    if (formErrors.description || formErrors.amount || formErrors.spentAt) return;

    setIsSaving(true);
    try {
      await onSubmit(values, receipt);
    } finally {
      setIsSaving(false);
    }
  };

  // Closing while saving would look like a cancel, but the expense is already on its way.
  const handleClose = () => {
    if (!isSaving) onClose();
  };

  return (
    <Modal isOpen onClose={handleClose} title={title} size="md">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Input
          label="Nội dung"
          name="description"
          type="text"
          placeholder="Ví dụ: Thuê sân"
          value={values.description}
          onChange={(e) => {
            setErrors({ ...errors, description: undefined });
            setValues({ ...values, description: e.target.value });
          }}
          error={errors.description}
          required
        />
        <div className="space-y-1.5">
          <MoneyInput
            label="Số tiền (vnđ)"
            name="amount"
            value={values.amount}
            onValueChange={(amount) => {
              setErrors({ ...errors, amount: undefined });
              setValues({ ...values, amount });
            }}
            error={errors.amount}
            required
          />
          {values.amount > 0 && balanceAfter < 0 && (
            <p role="status" className="text-xs text-amber-400">
              Quỹ đang có {formatMoney(available)}. Lưu khoản này thì quỹ còn {formatMoney(balanceAfter)}. Bạn vẫn lưu
              được, ví dụ khi có người ứng tiền trước.
            </p>
          )}
        </div>
        <Input
          label="Ngày chi (yyyy-mm-dd)"
          name="spentAt"
          type="date"
          value={values.spentAt}
          onChange={(e) => {
            setErrors({ ...errors, spentAt: undefined });
            setValues({ ...values, spentAt: e.target.value });
          }}
          error={errors.spentAt}
          required
        />
        <Select
          label="Hình thức thanh toán"
          name="method"
          value={values.method}
          onChange={(e) => setValues({ ...values, method: e.target.value as PaymentMethod })}
          required
          options={methodOptions}
        />
        <Input
          label="Ghi chú (tùy chọn)"
          name="note"
          type="text"
          value={values.note}
          onChange={(e) => setValues({ ...values, note: e.target.value })}
        />
        <ProofPicker label="Ảnh hóa đơn" savedPath={receiptPath} value={receipt} onChange={setReceipt} disabled={isSaving} />
        <div className="flex gap-3 justify-end pt-2">
          <Button type="button" onClick={handleClose} variant="secondary" disabled={isSaving}>
            Hủy
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
