/** Any picture (a phone photo is several MB) is cut to passport shape and made small before it is sent. */
export async function toPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This file is not a picture the browser can read.'));
      el.src = url;
    });
    // 4:5, taken from the middle; for a tall picture a little above the middle, where the face is.
    const width = Math.min(img.naturalWidth, img.naturalHeight * 0.8);
    const height = width / 0.8;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 400;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 320, 400);
    g.drawImage(img, (img.naturalWidth - width) / 2, (img.naturalHeight - height) * 0.3, width, height, 0, 0, 320, 400);
    for (const quality of [0.85, 0.7, 0.55]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length * 0.75 <= 150 * 1024) return data;
    }
    throw new Error('This picture is too detailed to use. Choose another one.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
