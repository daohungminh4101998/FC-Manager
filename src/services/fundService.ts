import type { FundExport, FundFileError, FundImport, FundImportPreview, FundSummary } from '../types';
import { supabaseClient } from '../apis/common';
import { buildFundCsv, getFundFileName, parseFundCsv } from '../utils/fundCsv';

// 42501 and 22023 are raised by the functions themselves, with a message for the user.
function toFundError(error: { code?: string; message: string }): unknown {
  return error.code === '42501' || error.code === '22023' ? new Error(error.message) : error;
}

async function runImport(teamId: string, data: FundImport, isDryRun: boolean): Promise<FundImportPreview> {
  const { data: result, error } = await supabaseClient.rpc('import_fund', {
    p_team_id: teamId,
    p_data: data,
    p_dry_run: isDryRun,
  });

  if (error) throw toFundError(error);
  return result;
}

// Everything here is worked out by the database (supabase/sql/12_fund_expenses.sql). Adding up
// rows in the app would go wrong unnoticed: the API returns at most 1000 of them.
export const fundService = {
  getSummary: async (teamId: string): Promise<FundSummary> => {
    const { data, error } = await supabaseClient.rpc('get_fund_summary', { p_team_id: teamId });

    if (error) throw error;
    return data;
  },

  /**
   * The team's whole fund as a CSV file. `errors` lists what an import would refuse in this very
   * file, so an odd value in old data shows up now rather than when the backup is needed.
   */
  exportCsv: async (teamId: string): Promise<{ fileName: string; csv: string; errors: FundFileError[] }> => {
    const { data, error } = await supabaseClient.rpc('export_fund', { p_team_id: teamId });

    if (error) throw toFundError(error);
    const fund = data as FundExport;
    const csv = buildFundCsv(fund);
    return { fileName: getFundFileName(fund), csv, errors: parseFundCsv(csv, teamId).errors };
  },

  /** Checks the data against the database and tells what an import would add. Writes nothing. */
  previewImport: (teamId: string, data: FundImport): Promise<FundImportPreview> => runImport(teamId, data, true),

  /**
   * Adds everything or nothing: it is one transaction, and nothing is written if the result has
   * errors. Refused by the database unless the team has no contributions and no expenses.
   */
  importData: (teamId: string, data: FundImport): Promise<FundImportPreview> => runImport(teamId, data, false),
};
