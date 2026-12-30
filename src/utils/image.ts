const SOURCE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
// The Edge Function "images" and the storage buckets reject anything larger.
const MAX_OUTPUT_BYTES = 1024 * 1024;
const JPEG_QUALITIES = [0.85, 0.7, 0.5, 0.3];

/** For a file input. Leaving HEIC out is what makes iPhones hand over a JPEG instead. */
export const IMAGE_ACCEPT = SOURCE_TYPES.join(',');

/** Something is wrong with the image itself or its upload; the message can be shown to the user. */
export class ImageError extends Error {}

/** Why this file can't be used, or null if it looks fine. */
export function getImageProblem(file: File): string | null {
  if (/^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
    return 'Chưa hỗ trợ ảnh HEIC. Hãy chọn ảnh ngay trên iPhone, hoặc đổi ảnh sang JPG trước.';
  }
  if (!SOURCE_TYPES.includes(file.type)) return 'Chỉ nhận ảnh JPG, PNG hoặc WebP.';
  if (file.size > MAX_SOURCE_BYTES) return 'Ảnh quá lớn, tối đa 10 MB.';
  return null;
}

/** Shrinks an image and turns it into a JPEG, which also drops its metadata (GPS position, device). */
export async function compressImage(file: File, longestEdge: number): Promise<Blob> {
  const problem = getImageProblem(file);
  if (problem) throw new ImageError(problem);

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new ImageError('Không đọc được ảnh này, file có thể bị hỏng.');
    }

    const scale = Math.min(1, longestEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

    const context = canvas.getContext('2d');
    if (!context) throw new ImageError('Trình duyệt này không xử lý được ảnh.');
    context.imageSmoothingQuality = 'high';
    // JPEG has no transparency: without this, transparent areas turn black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of JPEG_QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_OUTPUT_BYTES) return blob;
    }
    throw new ImageError('Không nén được ảnh này xuống dưới 1 MB.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
