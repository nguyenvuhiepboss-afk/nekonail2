const supported = ['image/jpeg', 'image/webp', 'image/png'];
export class PhotoError extends Error {}

export function validatePhoto(file: File) {
  if (!supported.includes(file.type) || !file.size) {
    throw new PhotoError(
      'Chọn ảnh JPEG, WebP hoặc PNG. Nếu ảnh HEIC, hãy chuyển sang JPEG.',
    );
  }
  if (file.size > 25_000_000) throw new PhotoError('Ảnh gốc vượt 25 MB.');
}

export async function preparePhoto(file: File): Promise<Blob> {
  validatePhoto(file);
  const source = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = source;
    try {
      await photo.decode();
    } catch {
      throw new PhotoError('Không đọc được ảnh. Hãy chọn ảnh khác.');
    }
    const scale = Math.min(
      1,
      1600 / Math.max(photo.naturalWidth, photo.naturalHeight),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const context = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new PhotoError('Thiết bị không thể xử lý ảnh.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.76, 0.62]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (
        blob &&
        (blob.size <= 500_000 || (quality === 0.62 && blob.size <= 5_000_000))
      ) {
        return stripJpegMetadata(blob);
      }
    }
    throw new PhotoError(
      'Chưa thể nén ảnh xuống dưới 5 MB. Hãy chọn ảnh khác.',
    );
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function stripJpegMetadata(blob: Blob) {
  const bytes = await blob.arrayBuffer();
  const view = new DataView(bytes);
  const parts = [bytes.slice(0, 2)];
  // Canvas pixels are already in sRGB. Chromium may still emit an ICC APP2 segment.
  for (let start = 2; start + 4 <= view.byteLength;) {
    if (view.getUint8(start) !== 0xff) break;
    const marker = view.getUint8(start + 1);
    if (marker === 0xda) {
      parts.push(bytes.slice(start));
      return new Blob(parts, { type: 'image/jpeg' });
    }
    const length = view.getUint16(start + 2);
    const end = start + 2 + length;
    if (length < 2 || end > view.byteLength) break;
    const metadata =
      (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (!metadata) parts.push(bytes.slice(start, end));
    start = end;
  }
  throw new PhotoError('Thiết bị không tạo được ảnh JPEG hợp lệ.');
}
