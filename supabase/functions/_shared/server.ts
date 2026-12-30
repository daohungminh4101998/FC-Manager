// Phần dùng chung của các Edge Function: kết nối bằng secret key, thông báo lỗi và xóa ảnh.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const IMAGE_BUCKETS = ['avatars', 'payment-proofs'];

/** Lỗi có thông báo hiển thị được cho người dùng. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function getKey(newName: string, oldName: string): string {
  const keys = Deno.env.get(newName);
  const key = (keys ? JSON.parse(keys).default : undefined) ?? Deno.env.get(oldName);
  if (!key) throw new Error(`Missing ${newName}`);
  return key;
}

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const AUTH_OPTIONS = { persistSession: false, autoRefreshToken: false };

/** Bỏ qua mọi quyền trong database: phải tự kiểm tra người gọi trước khi dùng. */
export const admin = createClient(SUPABASE_URL, getKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), {
  auth: AUTH_OPTIONS,
});

/** Kết nối bằng phiên của người gọi: database tự áp dụng quyền của họ. */
export const callerClient = (req: Request) =>
  createClient(SUPABASE_URL, getKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
    auth: AUTH_OPTIONS,
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });

/** Xóa các file có đường dẫn bắt đầu bằng `prefix` mà không còn dòng nào trong database dùng tới. */
export async function removeUnusedImages(bucket: string, prefix: string): Promise<void> {
  // Mỗi lượt API trả tối đa 1000 file, nên lặp tới khi hết.
  while (true) {
    const { data: names, error } = await admin.rpc('get_unused_images', { p_bucket: bucket, p_prefix: prefix });
    if (error) throw error;
    if (names.length === 0) return;

    const { data: removed, error: removeError } = await admin.storage.from(bucket).remove(names);
    if (removeError) throw removeError;
    // Thường là một yêu cầu khác vừa xóa trước. Dừng để không lặp mãi.
    if (removed.length === 0) return;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

/** Trả về { data }, hoặc { error } với thông báo tiếng Việt. */
export function serve(handler: (req: Request) => Promise<unknown>): void {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });

    try {
      return json({ data: (await handler(req)) ?? null });
    } catch (err) {
      if (err instanceof UserError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Có lỗi xảy ra, vui lòng thử lại!' }, 500);
    }
  });
}
