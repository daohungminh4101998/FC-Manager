// Supabase Auth chỉ định danh bằng email hoặc số điện thoại, còn app đăng nhập bằng
// tên đăng nhập. Tên đăng nhập có thể có dấu cách, chữ hoa và dấu tiếng Việt nên không
// ghép thẳng thành email được: băm ra một địa chỉ cố định mà người dùng không bao giờ thấy.
//
// Dùng chung cho app, Edge Function "accounts" và scripts/migrate-accounts.mjs. ĐỔI CÁCH
// TÍNH Ở ĐÂY LÀ KHÔNG AI ĐĂNG NHẬP ĐƯỢC NỮA.
//
// Phân biệt hoa thường. Chỉ chuẩn hóa NFC, vì cùng một chữ có dấu gõ trên các máy khác
// nhau có thể ra hai chuỗi byte khác nhau.
export async function usernameToEmail(username: string): Promise<string> {
  const bytes = new TextEncoder().encode(username.normalize('NFC'));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  // .invalid là tên miền dành riêng, không bao giờ tồn tại: không thư nào gửi đi được.
  return `${hex.slice(0, 40)}@fcmanager.invalid`;
}
