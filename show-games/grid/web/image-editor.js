import { showMessage } from './shared.js';

const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const maximumUpload = 20 * 1024 * 1024;
const maximumEncodedImage = Math.ceil(700 * 1024 / 3) * 4;
const webpPrefix = 'data:image/webp;base64,';

function readSlotFrame(preview, id) {
  const tile = preview.contentDocument?.querySelector(`.tile[data-slot="${id}"]`);
  const result = tile?.querySelector('.tile-result');
  if (!result) return;
  const view = preview.contentWindow;
  const size = view.getComputedStyle(result);
  const width = parseFloat(size.width);
  const height = parseFloat(size.height);
  if (!width || !height) return;
  const face = tile.querySelector('.tile-face');
  if (face) {
    const outline = view.getComputedStyle(face).clipPath.match(/^path\("(.*)"\)$/)?.[1];
    if (outline) return { width, height, outline: new Path2D(outline) };
    return;
  }
  const style = view.getComputedStyle(tile);
  const radius = Math.max(0, parseFloat(style.borderTopLeftRadius) - parseFloat(style.borderTopWidth));
  const outline = new Path2D();
  outline.roundRect(0, 0, width, height, radius);
  return { width, height, outline };
}

function encodeWebp(canvas) {
  for (const quality of [.88, .78, .65]) {
    const data = canvas.toDataURL('image/webp', quality);
    if (data.startsWith(webpPrefix) && data.length - webpPrefix.length <= maximumEncodedImage) return data;
  }
  throw new Error('Не удалось подготовить WebP размером до 700 КБ.');
}

export function createImageEditor(root, preview, onChange) {
  const find = id => root.querySelector('#grid-' + id);
  const input = find('image');
  const tools = find('image-tools');
  const crop = find('crop-enabled');
  const canvas = find('crop-canvas');
  const frameLabel = find('frame-label');
  const controls = find('crop-controls');
  const zoom = find('crop-zoom');
  const horizontal = find('crop-x');
  const vertical = find('crop-y');
  const status = find('image-status');
  const error = find('image-error');
  const context = canvas.getContext('2d');
  let saved;
  let upload;
  let slot;
  let frame;
  let loading = false;
  let revision = 0;
  let drag;

  function clearUpload() {
    upload?.close();
    upload = undefined;
    drag = undefined;
    crop.checked = false;
    zoom.value = 100;
    horizontal.value = vertical.value = 50;
  }

  function setSlot(id) {
    slot = id;
    drag = undefined;
    updateFrame();
    if (!frame) requestAnimationFrame(() => { if (slot === id) updateFrame(); });
  }

  function updateFrame() {
    frame = readSlotFrame(preview, slot);
    if (frame) {
      const scale = 768 / Math.max(frame.width, frame.height);
      canvas.width = Math.round(frame.width * scale);
      canvas.height = Math.round(frame.height * scale);
      tools.style.setProperty('--crop-width', `${frame.width}px`);
      frameLabel.textContent = `Ячейка ${slot} · ${Math.round(frame.width)} × ${Math.round(frame.height)} px в Full HD`;
    }
    paint();
    onChange();
  }

  function reset(savedImage, id) {
    revision++;
    loading = false;
    clearUpload();
    saved = undefined;
    slot = undefined;
    frame = undefined;
    input.value = '';
    showMessage(status, '');
    showMessage(error, '');
    paint();
    if (!savedImage) return;
    setSlot(id);
    const image = new Image();
    saved = image;
    image.src = savedImage;
    void image.decode().then(() => {
      if (saved === image) paint();
    }).catch(() => {
      if (saved === image && !upload && !loading) showMessage(error, 'Не удалось открыть текущую картинку.');
    });
  }

  function currentPhoto() {
    return upload ?? (saved?.naturalWidth ? saved : undefined);
  }

  function cropGeometry(photo) {
    const sourceWidth = photo.naturalWidth ?? photo.width;
    const sourceHeight = photo.naturalHeight ?? photo.height;
    const coverage = Math.max(frame.width / sourceWidth, frame.height / sourceHeight);
    const scale = coverage * (crop.checked ? Number(zoom.value) / 100 : 1);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    return {
      width, height,
      overflowX: Math.max(0, width - frame.width),
      overflowY: Math.max(0, height - frame.height),
    };
  }

  function drawPhoto(target, photo, geometry) {
    const { width, height, overflowX, overflowY } = geometry;
    const x = crop.checked ? Number(horizontal.value) / 100 : .5;
    const y = crop.checked ? Number(vertical.value) / 100 : .5;
    target.drawImage(photo, -overflowX * x, -overflowY * y, width, height);
  }

  function paint() {
    const photo = currentPhoto();
    tools.hidden = !frame || !photo;
    if (tools.hidden) return;
    controls.hidden = !crop.checked;
    tools.dataset.crop = String(crop.checked);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.scale(canvas.width / frame.width, canvas.height / frame.height);
    context.clip(frame.outline);
    context.fillStyle = '#082f45';
    context.fillRect(0, 0, frame.width, frame.height);
    const geometry = cropGeometry(photo);
    drawPhoto(context, photo, geometry);
    if (crop.checked) {
      horizontal.disabled = geometry.overflowX < .01;
      vertical.disabled = geometry.overflowY < .01;
      context.strokeStyle = '#fff7';
      context.lineWidth = 1;
      context.beginPath();
      for (const fraction of [1 / 3, 2 / 3]) {
        context.moveTo(frame.width * fraction, 0);
        context.lineTo(frame.width * fraction, frame.height);
        context.moveTo(0, frame.height * fraction);
        context.lineTo(frame.width, frame.height * fraction);
      }
      context.stroke();
    }
    context.restore();
  }

  preview.addEventListener('load', () => { if (slot) setSlot(slot); });
  input.addEventListener('change', async () => {
    const request = ++revision;
    const file = input.files[0];
    clearUpload();
    loading = Boolean(file);
    showMessage(status, loading ? 'Открываем картинку…' : '');
    showMessage(error, '');
    paint();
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
      upload = bitmap;
      paint();
    } catch (failure) {
      if (request !== revision) return;
      clearUpload();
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
    const photo = currentPhoto();
    if (!photo || !frame || !crop.checked || !event.isPrimary || event.button !== 0) return;
    const bounds = canvas.getBoundingClientRect();
    const { overflowX, overflowY } = cropGeometry(photo);
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      left: Number(horizontal.value), top: Number(vertical.value),
      xScale: overflowX > .01 ? frame.width * 100 / (bounds.width * overflowX) : 0,
      yScale: overflowY > .01 ? frame.height * 100 / (bounds.height * overflowY) : 0,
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
    const photo = currentPhoto();
    if (!photo || (!crop.checked && !upload)) return undefined;
    const output = document.createElement('canvas');
    const target = output.getContext('2d');
    if (crop.checked) {
      if (!frame) throw new Error('Дождитесь загрузки предпросмотра ячейки.');
      // Save the rectangular photograph so it can also be moved to another slot.
      output.width = canvas.width;
      output.height = canvas.height;
      target.scale(output.width / frame.width, output.height / frame.height);
      drawPhoto(target, photo, cropGeometry(photo));
    } else {
      const scale = Math.min(1, 768 / Math.max(upload.width, upload.height));
      output.width = Math.max(1, Math.round(upload.width * scale));
      output.height = Math.max(1, Math.round(upload.height * scale));
      target.drawImage(upload, 0, 0, output.width, output.height);
    }
    return encodeWebp(output);
  }

  return { reset, setSlot, imageForSave, get loading() { return loading || Boolean((upload || crop.checked) && !frame); } };
}
