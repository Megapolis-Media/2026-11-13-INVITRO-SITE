const editorTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/mpeg']);
const signatures = {
  'image/png': b => b.subarray(0,8).toString('hex') === '89504e470d0a1a0a',
  'image/jpeg': b => b[0] === 255 && b[1] === 216 && b[2] === 255,
  'image/webp': b => b.toString('latin1',0,4) === 'RIFF' && b.toString('latin1',8,12) === 'WEBP',
  'audio/mpeg': b => b.toString('latin1',0,3) === 'ID3' || (b[0] === 255 && (b[1] & 224) === 224),
  'audio/ogg': b => b.toString('latin1',0,4) === 'OggS',
  'audio/wav': b => b.toString('latin1',0,4) === 'RIFF' && b.toString('latin1',8,12) === 'WAVE',
  'video/webm': b => b.readUInt32BE(0) === 0x1a45dfa3,
  'video/mp4': b => b.toString('latin1',4,8) === 'ftyp',
};
signatures['audio/webm'] = signatures['video/webm'];
signatures['audio/mp4'] = signatures['video/mp4'];
signatures['video/quicktime'] = b => ['ftyp','moov','mdat','wide'].includes(b.toString('latin1',4,8));

export function validType(bytes, type, editor) {
  return bytes.length >= 4 && Object.hasOwn(signatures, type) && signatures[type](bytes) &&
    (!editor || editorTypes.has(type));
}
