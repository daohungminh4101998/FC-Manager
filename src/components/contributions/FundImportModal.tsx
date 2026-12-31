import React, { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useFileDrop } from '../ui/useFileDrop';
import { FundTotals } from './FundTotals';
import { useTeamId } from '../../contexts/TeamContext';
import { fundService } from '../../services/fundService';
import { decodeFundFile, FundFileProblem, parseFundCsv } from '../../utils/fundCsv';
import type { FundFileError, FundImport, FundImportPreview } from '../../types';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_LISTED = 100;

type Step =
  | { name: 'pick' }
  | { name: 'checking' }
  | { name: 'refused'; errors: FundFileError[] }
  | { name: 'preview'; data: FundImport; preview: FundImportPreview; warnings: string[]; error?: string };

const toErrors = (err: unknown): FundFileError[] => [
  { line: null, message: err instanceof Error ? err.message : 'Không kiểm tra được file. Vui lòng thử lại!' },
];

interface FundImportModalProps {
  onClose: () => void;
  /** The data is in: reload the page behind and close this. */
  onImported: (preview: FundImportPreview) => Promise<void>;
}

/**
 * Restores the fund from an exported file: pick it, see what is wrong with it or what it would
 * add, then confirm. Nothing is written before that.
 */
export const FundImportModal: React.FC<FundImportModalProps> = ({ onClose, onImported }) => {
  const teamId = useTeamId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [isImporting, setIsImporting] = useState(false);

  const checkFile = async (file: File) => {
    setFileName(file.name);
    setStep({ name: 'checking' });
    try {
      if (!/\.csv$/i.test(file.name)) {
        throw new FundFileProblem(
          'Đây không phải file CSV. Hãy dùng file tải từ nút "Export CSV"; nếu đã lưu thành file Excel thì lưu lại kiểu "CSV UTF-8".'
        );
      }
      if (file.size > MAX_FILE_BYTES) throw new FundFileProblem('File quá lớn, tối đa 10 MB.');
      const { data, errors, warnings } = parseFundCsv(decodeFundFile(await file.arrayBuffer()), teamId);
      if (errors.length > 0) {
        setStep({ name: 'refused', errors });
        return;
      }
      const preview = await fundService.previewImport(teamId, data);
      if (preview.errors.length > 0) setStep({ name: 'refused', errors: preview.errors });
      else setStep({ name: 'preview', data, preview, warnings });
    } catch (err) {
      if (!(err instanceof FundFileProblem)) console.error('Failed to check fund file', err);
      setStep({ name: 'refused', errors: toErrors(err) });
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Otherwise picking the same file again, after fixing it, would not fire a change.
    e.target.value = '';
    if (file) checkFile(file);
  };

  const { canDrop, dropProps } = useFileDrop((files) => {
    if (files.length === 1) {
      checkFile(files[0]);
      return;
    }
    setFileName('');
    setStep({ name: 'refused', errors: [{ line: null, message: 'Chỉ thả một file thôi.' }] });
  }, isImporting || step.name === 'checking');

  const handleImport = async () => {
    if (step.name !== 'preview') return;
    setIsImporting(true);
    try {
      const result = await fundService.importData(teamId, step.data);
      if (result.errors.length > 0) setStep({ name: 'refused', errors: result.errors });
      else await onImported(result);
    } catch (err) {
      console.error('Failed to import fund', err);
      const reason = err instanceof Error ? ` ${err.message}.` : '';
      setStep({ ...step, error: `Import không thành công, chưa có gì được ghi.${reason}` });
    } finally {
      setIsImporting(false);
    }
  };

  // Closing while importing would look like a cancel, but the data is already on its way.
  const handleClose = () => {
    if (!isImporting) onClose();
  };

  return (
    <Modal isOpen onClose={handleClose} title="Import quỹ từ file CSV" size="lg">
      <div className="space-y-4 text-sm">
        <p className="text-white/60">
          Khôi phục đợt thu, lịch sử đóng và khoản chi từ file CSV đã export của đội này. Ảnh chứng minh và ảnh hóa đơn
          không nằm trong file nên không khôi phục được.
        </p>

        <div className="space-y-1.5">
          <div
            {...dropProps}
            className={`flex flex-wrap items-center gap-3 p-3 rounded-xl border border-dashed transition-colors duration-200
              ${canDrop ? 'border-emerald-500 bg-emerald-500/10' : 'border-white/15'}`}
          >
            <Button
              type="button"
              variant="secondary"
              leftIcon={<FileUp className="w-4 h-4 shrink-0" />}
              isLoading={step.name === 'checking'}
              disabled={isImporting}
              onClick={() => inputRef.current?.click()}
            >
              {step.name === 'pick' ? 'Chọn file' : 'Chọn file khác'}
            </Button>
            {fileName && <span className="text-white/70 break-all">{fileName}</span>}
          </div>
          <p className="text-xs text-white/40">
            <span className="hidden pointer-fine:inline">Kéo thả file vào khung hoặc bấm để chọn. </span>
            File CSV, tối đa 10 MB.
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          aria-label="File CSV"
          tabIndex={-1}
          className="hidden"
          onChange={handleInput}
        />

        {step.name === 'refused' && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
            <p className="font-medium text-red-400">File có {step.errors.length} lỗi. Chưa có gì được ghi.</p>
            <ul className="mt-2 space-y-1 max-h-72 overflow-y-auto text-white/80">
              {step.errors.slice(0, MAX_LISTED).map((error, index) => (
                <li key={index} className="break-words">
                  {error.line !== null && <span className="font-medium text-white">Dòng {error.line}: </span>}
                  {error.message}
                </li>
              ))}
            </ul>
            {step.errors.length > MAX_LISTED && (
              <p className="mt-2 text-white/50">Và {step.errors.length - MAX_LISTED} lỗi nữa.</p>
            )}
          </div>
        )}

        {step.name === 'preview' && (
          <>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <p className="font-medium text-white">Sẽ thêm mới</p>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-2">
                {[
                  ['Đợt thu', step.preview.contributionCount],
                  ['Người trong các đợt', step.preview.playerCount],
                  ['Lần đóng', step.preview.paymentCount],
                  ['Khoản chi', step.preview.expenseCount],
                ].map(([label, count]) => (
                  <div key={label}>
                    <dt className="text-xs text-white/40">{label}</dt>
                    <dd className="mt-0.5 text-lg font-bold text-white">{count}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-white/50">Quỹ đang trống nên không có dòng nào bị cập nhật hay bỏ qua.</p>
            </div>

            <div>
              <p className="mb-2 font-medium text-white">Số quỹ sau khi import, tính lại từ chi tiết</p>
              <FundTotals summary={step.preview} />
            </div>

            {step.preview.newPlayers.length > 0 && (
              <p className="text-amber-400">
                {step.preview.newPlayers.length} cầu thủ không còn trong đội sẽ được tạo lại, ở trạng thái vô hiệu hóa:{' '}
                {step.preview.newPlayers.join(', ')}.
              </p>
            )}
            {step.warnings.length > 0 && (
              <div className="text-amber-400">
                <p>Số tổng trong file không khớp với chi tiết, có thể file đã bị sửa. App dùng số tính từ chi tiết:</p>
                <ul className="mt-1 list-disc pl-5 max-h-40 overflow-y-auto">
                  {step.warnings.slice(0, MAX_LISTED).map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
            {step.error && (
              <p role="alert" className="text-red-400">
                {step.error}
              </p>
            )}
          </>
        )}

        <div className="flex gap-3 justify-end pt-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isImporting}>
            Hủy
          </Button>
          {step.name === 'preview' && (
            <Button type="button" onClick={handleImport} isLoading={isImporting}>
              Xác nhận import
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
