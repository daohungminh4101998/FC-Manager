import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { ChevronRight, Download, Upload } from 'lucide-react';
import { contributionService } from '../services/contributionService';
import { expenseService } from '../services/expenseService';
import { fundService } from '../services/fundService';
import { imageService } from '../services/imageService';
import { ExpenseFormModal } from '../components/contributions/ExpenseFormModal';
import { ExpenseList } from '../components/contributions/ExpenseList';
import { FundImportModal } from '../components/contributions/FundImportModal';
import { FundTotals } from '../components/contributions/FundTotals';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { Input, MoneyInput } from '../components/ui/FormControls';
import { Textarea } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useTeamId } from '../contexts/TeamContext';
import { useNavigate } from 'react-router-dom';
import { validateContribution } from '../utils/contribution';
import { downloadCsv } from '../utils/download';
import { ImageError } from '../utils/image';
import type { ContributionFormErrors } from '../utils/contribution';
import type { Expense, ExpenseFormData, FundImportPreview, FundSummary, ImageChange } from '../types';
// import { Contribution } from '../types';
interface Contribution {
  id: string;
  name: string;
  default_amount: number;
  due_date: string; // ISO string
  description?: string | null;
  createdAt: string;
}

type Tab = 'contributions' | 'expenses';

const formatDueDate = (date?: string | null) => (date ? dayjs(date).format('DD/MM/YYYY') : '—');

export const ContributionsPage: React.FC = () => {
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  // null until everything on the page has loaded once.
  const [summary, setSummary] = useState<FundSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const lastLoad = useRef(0);
  const [tab, setTab] = useState<Tab>('contributions');
  const [isAddingExpense, setIsAddingExpense] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errors, setErrors] = useState<ContributionFormErrors>({});
  const { addToast } = useToast();
  const { isAdmin } = useAuth();
  const teamId = useTeamId();
  const navigate = useNavigate();

  const [formData, setFormData] = useState<Partial<Contribution>>({
    name: '',
    default_amount: 0,
    due_date: '',
    description: '',
  });

  // Always all three together, so the lists and the totals never disagree. After a change the page
  // refreshes in place.
  const loadData = async () => {
    const load = ++lastLoad.current;
    try {
      const [contributionRows, expenseRows, fundSummary] = await Promise.all([
        contributionService.getAll(teamId),
        expenseService.getAll(teamId),
        fundService.getSummary(teamId),
      ]);
      if (load !== lastLoad.current) return;
      setContributions(contributionRows);
      setExpenses(expenseRows);
      setSummary(fundSummary);
    } catch (err) {
      console.error('Failed to load fund:', err);
      addToast('Không thể tải dữ liệu quỹ', 'error');
    } finally {
      if (load === lastLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setErrors({});
    setCreateModalOpen(true);
  };

  const handleCreate = async () => {
    const formErrors = validateContribution(formData);
    setErrors(formErrors);
    if (Object.keys(formErrors).length > 0) return;
    setIsCreating(true);
    try {
      await contributionService.create(teamId, {
        name: (formData.name as string).trim(),
        default_amount: Number(formData.default_amount),
        due_date: formData.due_date as string,
        description: formData.description ?? undefined,
      });
      await loadData();
      setCreateModalOpen(false);
      addToast('Contribution created successfully', 'success');
      // reset form
      setFormData({ name: '', default_amount: 0, due_date: '', description: '' });
    } catch (err) {
      console.error('Failed to create contribution:', err);
      addToast('Failed to create contribution', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleAddExpense = async (values: ExpenseFormData, receipt: ImageChange) => {
    try {
      await imageService.save('payment-proofs', teamId, receipt, null, (receiptPath) =>
        expenseService.create(teamId, values, receiptPath)
      );
      await loadData();
      setIsAddingExpense(false);
      addToast('Đã thêm khoản chi', 'success');
    } catch (err) {
      console.error('Failed to create expense:', err);
      addToast(err instanceof ImageError ? err.message : 'Không thể thêm khoản chi', 'error');
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const { fileName, csv, errors: problems } = await fundService.exportCsv(teamId);
      downloadCsv(fileName, csv);
      if (problems.length === 0) {
        addToast(`Đã tải ${fileName}`, 'success');
      } else {
        const { line, message } = problems[0];
        addToast(
          `Đã tải file, nhưng có ${problems.length} chỗ sẽ không import lại được. Đầu tiên: ${line ? `dòng ${line}, ` : ''}${message}`,
          'warning'
        );
      }
    } catch (err) {
      console.error('Failed to export fund:', err);
      addToast('Không thể export quỹ', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImported = async (result: FundImportPreview) => {
    await loadData();
    setIsImportOpen(false);
    addToast(`Đã khôi phục ${result.contributionCount} đợt thu và ${result.expenseCount} khoản chi`, 'success');
  };

  // Importing only restores a fund that is gone; the database refuses anything else as well.
  const isFundEmpty = summary !== null && contributions.length === 0 && expenses.length === 0;

  const handleView = (id: string) => {
    navigate(`/contributions/${id}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-white">Quản lý đóng quỹ đội bóng</h1>
        {isAdmin && (
          <div className="lg:text-right">
            <div className="flex flex-wrap gap-2 lg:justify-end">
              <Button
                variant="secondary"
                className="flex-1 sm:flex-none whitespace-nowrap"
                leftIcon={<Download className="w-4 h-4 shrink-0" />}
                isLoading={isExporting}
                disabled={summary === null || isFundEmpty}
                onClick={handleExport}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                className="flex-1 sm:flex-none whitespace-nowrap"
                leftIcon={<Upload className="w-4 h-4 shrink-0" />}
                disabled={!isFundEmpty}
                onClick={() => setIsImportOpen(true)}
              >
                Import CSV
              </Button>
              {tab === 'contributions' ? (
                <Button onClick={openCreate} variant="primary" className="w-full sm:w-auto whitespace-nowrap">
                  Tạo đợt thu mới
                </Button>
              ) : (
                <Button
                  onClick={() => setIsAddingExpense(true)}
                  variant="primary"
                  className="w-full sm:w-auto whitespace-nowrap"
                  disabled={summary === null}
                >
                  Thêm khoản chi
                </Button>
              )}
            </div>
            {summary !== null && !isFundEmpty && (
              <p className="mt-1.5 text-xs text-white/40">
                Import chỉ dùng để khôi phục, khi đội không còn đợt thu và khoản chi nào.
              </p>
            )}
          </div>
        )}
      </div>

      {summary && <FundTotals summary={summary} />}

      <div role="tablist" className="flex gap-1 bg-white/5 p-1 rounded-xl sm:max-w-md">
        {(
          [
            ['contributions', 'Đợt thu', contributions.length],
            ['expenses', 'Khoản chi', expenses.length],
          ] as const
        ).map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={clsx(
              'flex-1 py-2.5 sm:py-2 rounded-lg text-sm font-medium border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50',
              tab === value
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'
                : 'text-white/50 hover:text-white/80 border-transparent'
            )}
          >
            {label} ({count})
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-center py-8 text-white/50">Đang tải...</p>
      ) : summary === null ? (
        <p className="text-center py-8 text-red-400">Không thể tải dữ liệu quỹ. Vui lòng tải lại trang.</p>
      ) : tab === 'expenses' ? (
        <ExpenseList expenses={expenses} balance={summary.balance} onChanged={loadData} />
      ) : contributions.length === 0 ? (
        <p className="text-center py-8 text-white/50">Chưa có đợt thu nào.</p>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {contributions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleView(c.id)}
                className="w-full flex items-center gap-3 p-4 text-left bg-gray-900/60 border border-white/10 rounded-2xl active:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-white truncate">{c.name}</span>
                    <span className="shrink-0">
                      <Badge variant="blue">Đang mở</Badge>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-white/50">
                    <span>
                      Mỗi người <span className="text-white">{c.default_amount?.toLocaleString()} vnđ</span>
                    </span>
                    <span>
                      Hạn đóng <span className="text-white">{formatDueDate(c.due_date)}</span>
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-white/30 shrink-0" />
              </button>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block bg-gray-900/60 border border-white/10 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/5 whitespace-nowrap">
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Tên đợt thu
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Mỗi người
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Hạn đóng
                    </th>
                    <th className="px-5 py-3.5 text-left text-xs font-medium text-white/40 uppercase tracking-wider">
                      Trạng thái
                    </th>
                    <th className="px-5 py-3.5 text-right text-xs font-medium text-white/40 uppercase tracking-wider">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {contributions.map((c) => (
                    <tr key={c.id} className="hover:bg-white/3 transition-colors">
                      <td className="px-5 py-3.5 font-medium text-white">{c.name}</td>
                      <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">
                        {c.default_amount?.toLocaleString()} vnđ
                      </td>
                      <td className="px-5 py-3.5 text-white/80 whitespace-nowrap">{formatDueDate(c.due_date)}</td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {/* TODO: compute status from summary maybe later */}
                        <Badge variant="blue">Đang mở</Badge>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <Button variant="secondary" size="sm" onClick={() => handleView(c.id)}>
                          Chi tiết
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {isAddingExpense && summary && (
        <ExpenseFormModal
          title="Thêm khoản chi"
          submitLabel="Thêm"
          initialValues={{
            description: '',
            amount: 0,
            method: 'cash',
            spentAt: dayjs().format('YYYY-MM-DD'),
            note: '',
          }}
          available={summary.balance}
          onSubmit={handleAddExpense}
          onClose={() => setIsAddingExpense(false)}
        />
      )}

      {isImportOpen && <FundImportModal onClose={() => setIsImportOpen(false)} onImported={handleImported} />}

      {/* Create Modal */}
      <Modal isOpen={createModalOpen} onClose={() => setCreateModalOpen(false)} title="Tạo đợt thu mới">
        <div className="space-y-4">
          <Input
            label="Tên đợt thu"
            value={formData.name ?? ''}
            onChange={(e) => {
              setErrors({ ...errors, name: undefined });
              setFormData({ ...formData, name: e.target.value });
            }}
            error={errors.name}
            required
          />
          <MoneyInput
            label="Số tiền mặc định (vnđ)"
            value={formData.default_amount ?? 0}
            onValueChange={(default_amount) => {
              setErrors({ ...errors, default_amount: undefined });
              setFormData({ ...formData, default_amount });
            }}
            error={errors.default_amount}
            required
          />
          <Input
            label="Hạn đóng (dd/mm/yyyy)"
            type="date"
            value={formData.due_date ?? ''}
            onChange={(e) => {
              setErrors({ ...errors, due_date: undefined });
              setFormData({ ...formData, due_date: e.target.value });
            }}
            error={errors.due_date}
            required
          />
          <Textarea
            label="Mô tả (tùy chọn)"
            value={formData.description ?? ''}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          />
          <div className="flex gap-3 justify-end pt-2">
            <Button onClick={() => setCreateModalOpen(false)} variant="secondary">
              Hủy
            </Button>
            <Button onClick={handleCreate} variant="primary" isLoading={isCreating}>
              Tạo
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};