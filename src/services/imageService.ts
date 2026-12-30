import type { ImageBucket, ImageChange } from '../types';
import { supabaseClient } from '../apis/common';
import { invokeFunction } from '../apis/functions';
import { compressImage, ImageError } from '../utils/image';

// Avatars show at 64 px at most, and /players loads one per player: larger files leave blank
// squares while scrolling.
const LONGEST_EDGE: Record<ImageBucket, number> = { avatars: 256, 'payment-proofs': 1600 };

async function upload(bucket: ImageBucket, teamId: string, file: File): Promise<string> {
  try {
    const form = new FormData();
    form.append('bucket', bucket);
    form.append('teamId', teamId);
    form.append('file', await compressImage(file, LONGEST_EDGE[bucket]), 'image.jpg');
    return await invokeFunction<string>('images', form);
  } catch (err) {
    console.error('Failed to upload image', err);
    throw new ImageError(`Chưa lưu vì lỗi ảnh. ${err instanceof Error ? err.message : ''}`);
  }
}

// Files only enter and leave storage through the "images" Edge Function
// (supabase/functions/images); the app can't write there directly. The database stores paths.
export const imageService = {
  /**
   * Uploads the new image, lets `write` store its path together with the rest of the form, then
   * deletes the file left unused: the old one, or the new one if `write` failed. `write` gets
   * undefined when the image is to be left alone, and never runs when the upload fails.
   */
  save: async <T>(
    bucket: ImageBucket,
    teamId: string,
    change: ImageChange,
    currentPath: string | null | undefined,
    write: (path: string | null | undefined) => Promise<T>
  ): Promise<T> => {
    if (change === undefined) return write(undefined);

    const newPath = change && (await upload(bucket, teamId, change));
    try {
      return await write(newPath);
    } finally {
      await imageService.cleanup(bucket, currentPath, newPath);
    }
  },

  /**
   * Deletes those files that no player or payment uses any more; the server checks. Never throws:
   * a file left behind is deleted the next time its uploader uploads something.
   */
  cleanup: async (bucket: ImageBucket, ...paths: (string | null | undefined)[]): Promise<void> => {
    const candidates = paths.filter((path) => !!path);
    if (candidates.length === 0) return;
    try {
      await invokeFunction('images', { bucket, paths: candidates });
    } catch (err) {
      console.error('Failed to delete unused images', candidates, err);
    }
  },

  getAvatarUrl: (path: string | null | undefined): string | null =>
    path ? supabaseClient.storage.from('avatars').getPublicUrl(path).data.publicUrl : null,

  // Downloaded with the user's own session rather than through a signed link, which would open
  // for anyone who gets hold of it.
  downloadProof: async (path: string): Promise<Blob> => {
    const { data, error } = await supabaseClient.storage.from('payment-proofs').download(path);
    if (!error) return data;

    console.error('Failed to download payment proof', error);
    const isMissing = 'status' in error && Number(error.status) >= 400 && Number(error.status) < 500;
    throw new ImageError(isMissing ? 'Không tìm thấy ảnh này.' : 'Không tải được ảnh. Vui lòng thử lại!');
  },
};
