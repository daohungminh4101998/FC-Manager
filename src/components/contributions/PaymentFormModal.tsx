import React, { useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input, MoneyInput, Select } from '../ui/FormControls';
import { ImagePicker } from '../ui/ImagePicker';
import { Modal } from '../ui/Modal';
import { useProofUrl } from './useProofUrl';
import { methodLabels } from '../../utils/contribution';
import type { ImageChange, PaymentFormData, PaymentMethod } from '../../types';

const methodOptions = Object.entries(methodLabels).map(([value, label]) => ({ value, label }));

interface PaymentFormModalProps {
  title: string;
  submitLabel: string;
  initialValues: PaymentFormData;
  /** The payment's saved proof, when editing one that has it. */
  proofPath?: string | null;
  /** The form stays locked until this settles. Closing it on success is up to the caller. */
  onSubmit: (values: PaymentFormData, proof: ImageChange) => Promise<void>;
  onClose: () => void;
}

/** Records a payment or edits one. Mount it only while open: it reads `initialValues` once. */
export const PaymentFormModal: React.FC<PaymentFormModalProps> = ({
  title,
  submitLabel,
  initialValues,
  proofPath = null,
  onSubmit,
  onClose,
}) => {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<{ amount?: string; paidAt?: string }>({});
  const [isSaving, setIsSaving] = useState(false);
  const [proof, setProof] = useState<ImageChange>(undefined);
  const savedProof = useProofUrl(proofPath);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const formErrors = {
      amount: values.amount > 0 ? undefined : 'Số tiền phải lớn hơn 0',
      paidAt: values.paidAt ? undefined : 'Vui lòng chọn ngày thu',
    };
    setErrors(formErrors);
    if (formErrors.amount || formErrors.paidAt) return;

    setIsSaving(true);
    try {
      await onSubmit(values, proof);
    } finally {
      setIsSaving(false);
    }
  };

  // Closing while saving would look like a cancel, but the payment is already on its way.
  const handleClose = () => {
    if (!isSaving) onClose();
  };

  return (
    <Modal isOpen onClose={handleClose} title={title} size="md">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
        <Select
          label="Hình thức thanh toán"
          name="method"
          value={values.method}
          onChange={(e) => setValues({ ...values, method: e.target.value as PaymentMethod })}
          required
          options={methodOptions}
        />
        <Input
          label="Ngày thu (yyyy-mm-dd)"
          name="paidAt"
          type="date"
          value={values.paidAt}
          onChange={(e) => {
            setErrors({ ...errors, paidAt: undefined });
            setValues({ ...values, paidAt: e.target.value });
          }}
          error={errors.paidAt}
          required
        />
        <Input
          label="Ghi chú (tùy chọn)"
          name="note"
          type="text"
          value={values.note}
          onChange={(e) => setValues({ ...values, note: e.target.value })}
        />
        <ImagePicker
          label="Ảnh chứng minh"
          value={proof}
          onChange={setProof}
          hasSaved={!!proofPath}
          savedUrl={savedProof.url}
          renderPreview={(url) =>
            url ? (
              <img src={url} alt="Ảnh chứng minh" className="w-16 h-20 shrink-0 rounded-lg object-cover border border-white/10" />
            ) : (
              <span className="w-16 h-20 shrink-0 rounded-lg border border-dashed border-white/15 flex items-center justify-center text-white/30">
                <ReceiptText className="w-6 h-6" />
              </span>
            )
          }
          disabled={isSaving}
        />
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
