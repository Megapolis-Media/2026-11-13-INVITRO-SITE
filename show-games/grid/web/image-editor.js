import { showMessage } from './shared.js';

const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const maximumUpload = 20 * 1024 * 1024;
const maximumEncodedImage = Math.ceil(700 * 1024 / 3) * 4;
const webpPrefix = 'data:image/webp;base64,';

function fittedSize(image, width, height, cover = false) {
  const scale = (cover ? Math.max : Math.min)(width / image.width, height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

function encodeWebp(canvas) {
  for (const quality of [.88, .78, .65]) {
    const data = canvas.toDataURL('image/webp', quality);
    if (data.startsWith(webpPrefix) && data.length - webpPrefix.length <= maximumEncodedImage) return data;
  }
  throw new Error('Не удалось подготовить WebP размером до 700 КБ.');
}

export function createImageEditor(root, onChange) {
  const find = id => root.querySelector('#grid-' + id);
  const input = find('image');
  const preview = find('preview');
  const tools = find('image-tools');
  const crop = find('crop-enabled');
  const canvas = find('crop-canvas');
  const controls = find('crop-controls');
  const zoom = find('crop-zoom');
  const horizontal = find('crop-x');
  const vertical = find('crop-y');
  const status = find('image-status');
  const error = find('image-error');
  const context = canvas.getContext('2d');
  let photo;
  let loading = false;
  let revision = 0;
  let drag;

  function clearDraft() {
    photo?.close();
    photo = undefined;
    drag = undefined;
    crop.checked = false;
    zoom.value = 100;
    horizontal.value = vertical.value = 50;
    tools.hidden = true;
    preview.hidden = false;
  }

  function reset(savedImage) {
    revision++;
    loading = false;
    clearDraft();
    input.value = '';
    if (savedImage) preview.src = savedImage;
    else preview.removeAttribute('src');
    showMessage(status, '');
    showMessage(error, '');
  }

  function cropGeometry() {
    const size = fittedSize(photo, canvas.width, canvas.height, true);
    const scale = Number(zoom.value) / 100;
    const width = size.width * scale;
    const height = size.height * scale;
    return {
      width, height,
      overflowX: Math.max(0, width - canvas.width),
      overflowY: Math.max(0, height - canvas.height),
    };
  }

  function paint() {
    controls.hidden = !crop.checked;
    tools.dataset.crop = String(crop.checked);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (crop.checked) {
      const { width, height, overflowX, overflowY } = cropGeometry();
      horizontal.disabled = overflowX < .01;
      vertical.disabled = overflowY < .01;
      context.drawImage(photo, -overflowX * horizontal.value / 100, -overflowY * vertical.value / 100, width, height);
    } else {
      const { width, height } = fittedSize(photo, canvas.width, canvas.height);
      context.drawImage(photo, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }
  }

  input.addEventListener('change', async () => {
    const request = ++revision;
    const file = input.files[0];
    clearDraft();
    loading = Boolean(file);
    showMessage(status, loading ? 'Открываем картинку…' : '');
    showMessage(error, '');
    onChange();
    if (!file) return;
    try {
      if (!imageTypes.includes(file.type)) throw new Error('Выберите PNG, JPEG или WebP.');
      if (file.size > maximumUpload) throw new Error('Выберите файл размером до 20 МБ.');
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Не удалось открыть выбранное изображение.'); });
      if (request !== revision) {
        bitmap.close();
        return;
      }
      photo = bitmap;
      paint();
      preview.hidden = true;
      tools.hidden = false;
    } catch (failure) {
      if (request !== revision) return;
      clearDraft();
      input.value = '';
      showMessage(error, failure.message);
    } finally {
      if (request === revision) {
        loading = false;
        showMessage(status, '');
        onChange();
      }
    }
  });

  crop.addEventListener('change', paint);
  for (const slider of [zoom, horizontal, vertical]) slider.addEventListener('input', paint);

  canvas.addEventListener('pointerdown', event => {
    if (!crop.checked || !event.isPrimary || event.button !== 0) return;
    const frame = canvas.getBoundingClientRect();
    const { overflowX, overflowY } = cropGeometry();
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      left: Number(horizontal.value), top: Number(vertical.value),
      xScale: overflowX > .01 ? canvas.width * 100 / (frame.width * overflowX) : 0,
      yScale: overflowY > .01 ? canvas.height * 100 / (frame.height * overflowY) : 0,
    };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    horizontal.value = drag.left - (event.clientX - drag.x) * drag.xScale;
    vertical.value = drag.top - (event.clientY - drag.y) * drag.yScale;
    paint();
  });
  canvas.addEventListener('lostpointercapture', () => { drag = undefined; });

  function imageForSave() {
    if (!photo) return undefined;
    if (crop.checked) return encodeWebp(canvas);
    const output = document.createElement('canvas');
    const { width, height } = fittedSize(photo, Math.min(768, photo.width), Math.min(768, photo.height));
    output.width = Math.max(1, Math.round(width));
    output.height = Math.max(1, Math.round(height));
    output.getContext('2d').drawImage(photo, 0, 0, output.width, output.height);
    return encodeWebp(output);
  }

  return { reset, imageForSave, get loading() { return loading; } };
}
