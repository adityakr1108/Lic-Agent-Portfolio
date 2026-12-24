let library;
function loadLibrary() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!library) library = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/ocr-assets/tesseract.min.js';
    script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Scanner could not load.'));
    script.onerror = () => { library = null; reject(new Error('Scanner could not load.')); };
    document.head.append(script);
  });
  return library;
}

export async function recognizeImage(file, progress = () => {}) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP image smaller than 12 MB.');
  }
  let image;
  if (typeof createImageBitmap === 'function') image = await createImageBitmap(file);
  else {
    const url = URL.createObjectURL(file);
    try {
      image = new Image();
      image.src = url;
      await image.decode();
    } finally { URL.revokeObjectURL(url); }
  }
  const scale = Math.min(1, 2600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();
  const Tesseract = await loadLibrary();
  let worker;
  try {
    progress('Loading scanner');
    worker = await Tesseract.createWorker('eng', 1, {
      workerPath: '/ocr-assets/worker.min.js', corePath: '/ocr-assets/tesseract-core-lstm.wasm.js',
      langPath: '/ocr-assets', workerBlobURL: false, cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') progress('Reading image · ' + Math.round(m.progress * 100) + '%'); }
    });
    const result = await worker.recognize(canvas);
    return { text: result.data.text.slice(0, 60000), confidence: result.data.confidence };
  } finally {
    if (worker) await worker.terminate();
    canvas.width = canvas.height = 0;
  }
}
