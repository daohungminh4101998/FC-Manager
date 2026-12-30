// Tải ảnh lên và xóa ảnh không dùng nữa: avatar cầu thủ, ảnh chứng minh đóng quỹ.
//
// Đây là đường duy nhất để file vào Storage, vì app không có quyền ghi thẳng. Hàm này không
// gắn ảnh vào cầu thủ hay giao dịch: app tự lưu đường dẫn, theo quyền trong database.
//
// Deploy với verify_jwt = false (supabase/config.jsonc), nên mọi thao tác phải gọi
// allowedFolder() trước.
import { admin, callerClient, IMAGE_BUCKETS, removeUnusedImages, serve, UserError } from '../_shared/server.ts';

const MAX_BYTES = 1024 * 1024;
// Phần thừa của một yêu cầu tải lên ngoài chính file ảnh.
const MAX_REQUEST_BYTES = MAX_BYTES + 10 * 1024;
// App thu ảnh về tối đa 1600 px.
const MAX_EDGE = 2000;
const TOO_LARGE = 'Ảnh quá lớn, tối đa 1 MB sau khi nén';

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const IMAGE_PATH = new RegExp(`^(${UUID})/${UUID}/${UUID}\\.jpg$`);

/** Thư mục người gọi được tải ảnh vào. Báo lỗi nếu họ không có quyền. */
async function allowedFolder(req: Request, bucket: unknown, teamId: unknown): Promise<string> {
  const { data, error, status } = await callerClient(req).rpc('get_image_folder', {
    p_bucket: bucket,
    p_team_id: teamId,
  });
  if (!error) return data;
  if (error.code === '42501' || error.code === '22P02') throw new UserError('Bạn không có quyền tải ảnh này', 403);
  if (status === 401) throw new UserError('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', 401);
  throw error;
}

/**
 * Cạnh dài của ảnh JPEG, hoặc null nếu không phải JPEG. Loại file do bên gửi tự khai nên không
 * tin được: phải đọc nội dung, tới tận đoạn ghi kích thước ảnh.
 */
function jpegLongestEdge(bytes: Uint8Array): number | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      return width && height ? Math.max(width, height) : null;
    }
    // Từ đây là dữ liệu điểm ảnh, mà vẫn chưa thấy kích thước.
    if (marker === 0xda || marker === 0xd9) return null;
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
  return null;
}

async function upload(req: Request): Promise<string> {
  if (Number(req.headers.get('Content-Length')) > MAX_REQUEST_BYTES) throw new UserError(TOO_LARGE, 413);

  const form = await req.formData().catch(() => null);
  const bucket = form?.get('bucket');
  const file = form?.get('file');
  if (typeof bucket !== 'string' || !(file instanceof File)) throw new UserError('Yêu cầu không hợp lệ');

  const folder = await allowedFolder(req, bucket, form?.get('teamId'));
  if (file.size > MAX_BYTES) throw new UserError(TOO_LARGE, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const edge = jpegLongestEdge(bytes);
  if (edge === null) throw new UserError('File này không phải ảnh JPEG', 415);
  if (edge > MAX_EDGE) throw new UserError('Kích thước ảnh quá lớn');

  // Ảnh lần trước tải lên mà không lưu, hoặc đã thay mà chưa xóa được. Nhờ vậy mỗi người chỉ
  // để lại nhiều nhất một file thừa, dù tải lên bao nhiêu lần.
  await removeUnusedImages(bucket, `${folder}/`);

  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  const { error } = await admin.storage.from(bucket).upload(path, bytes, {
    contentType: 'image/jpeg',
    // Ảnh chứng minh không được nằm lại trong bộ nhớ đệm của trình duyệt.
    cacheControl: bucket === 'avatars' ? '86400' : '0',
  });
  if (error) throw error;
  return path;
}

/** Xóa các file được nêu, trừ file nào vẫn đang được dùng. */
async function cleanup(req: Request): Promise<void> {
  const { bucket, paths } = (await req.json().catch(() => null)) ?? {};
  if (!IMAGE_BUCKETS.includes(bucket) || !Array.isArray(paths) || paths.length > 10) {
    throw new UserError('Yêu cầu không hợp lệ');
  }

  for (const path of paths) {
    const teamId = IMAGE_PATH.exec(path)?.[1];
    if (!teamId) throw new UserError('Yêu cầu không hợp lệ');
    await allowedFolder(req, bucket, teamId);
    await removeUnusedImages(bucket, path);
  }
}

serve((req) =>
  req.headers.get('Content-Type')?.startsWith('multipart/form-data') ? upload(req) : cleanup(req)
);
