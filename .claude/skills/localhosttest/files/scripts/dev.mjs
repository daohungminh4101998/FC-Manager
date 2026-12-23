// npm run dev                    app nối vào database trong .env (production)
// npm run dev --localhosttest    app nối vào Supabase chạy trên máy, .env không bị đụng tới
//
// Tham số khác được chuyển cho Vite như bình thường, vd: npm run dev -- --host
const FLAG = '--localhosttest';
// Cổng riêng, để không lẫn phiên đăng nhập với app đang nối vào production ở cổng 5173.
const LOCAL_PORT = '5180';

// Không có `--` ở giữa thì npm giữ cờ lại và báo qua biến môi trường; có `--`, hoặc dùng
// yarn, thì cờ nằm trong danh sách tham số.
const index = process.argv.indexOf(FLAG);
if (index !== -1) process.argv.splice(index, 1);

if (index !== -1 || process.env.npm_config_localhosttest) {
  const { prepareLocalDatabase } = await import('./local-db.mjs');
  try {
    const { url, publicKey } = await prepareLocalDatabase();
    // Biến môi trường được Vite ưu tiên hơn mọi file .env.
    process.env.VITE_BASE_URL = url;
    process.env.VITE_PRIVATE_KEY = publicKey;
  } catch (err) {
    console.error(`LỖI: ${err.message}`);
    process.exit(1);
  }
  if (!process.argv.includes('--port')) process.argv.push('--port', LOCAL_PORT, '--strictPort');
}

await import('../node_modules/vite/bin/vite.js');
