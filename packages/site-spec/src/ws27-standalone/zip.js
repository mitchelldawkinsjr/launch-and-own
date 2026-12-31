// WS27 deterministic ZIP writer/reader for store-only archives (pure ESM).
//
// The writer emits a standard unencrypted ZIP with method 0 (store), UTF-8
// names (flag 0x0800), fixed DOS timestamp and no extra fields/comments, so
// identical input bytes always produce identical archive bytes. The static
// artifact is parsed by the existing onboarding/website-zip.mjs
// extractWebsiteZip contract; this module only packages/reads bytes and is not
// a publish implementation.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const DOS_TIME = 0;
const DOS_DATE = 0x0021; // 1980-01-01
const VERSION_NEEDED = 20;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function assertZipPath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.length > 240) {
    throw new TypeError('invalid_zip_path');
  }
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0') ||
    path.includes('%') || /[\u0000-\u001f\u007f]/.test(path)) {
    throw new TypeError('invalid_zip_path');
  }
  const parts = path.split('/');
  if (parts.some(part => part.length === 0 || part === '.' || part === '..' || part.startsWith('.') ||
    !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new TypeError('invalid_zip_path');
  }
  return path;
}

function toBytes(content) {
  if (typeof content === 'string') return encoder.encode(content);
  if (content instanceof Uint8Array) return content;
  throw new TypeError('zip_content_must_be_string_or_uint8array');
}

function writeU16(view, offset, value) {
  view.setUint16(offset, value, true);
}

function writeU32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

export function writeStoreZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new TypeError('zip_entries_required');
  if (entries.length > 0xffff) throw new TypeError('too_many_zip_entries');
  const prepared = entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError('invalid_zip_entry');
    }
    const path = assertZipPath(entry.path);
    const nameBytes = encoder.encode(path);
    if (nameBytes.length > 0xffff) throw new TypeError('invalid_zip_path');
    const bytes = toBytes(entry.content);
    if (bytes.length > 0xffffffff) throw new TypeError('zip_entry_too_large');
    return {
      path,
      nameBytes,
      bytes,
      crc: crc32Bytes(bytes),
      offset: 0,
      index
    };
  });
  prepared.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  for (let index = 1; index < prepared.length; index += 1) {
    if (prepared[index].path === prepared[index - 1].path) throw new TypeError('duplicate_zip_path');
  }
  let offset = 0;
  for (const entry of prepared) {
    entry.offset = offset;
    offset += 30 + entry.nameBytes.length + entry.bytes.length;
  }
  const centralOffset = offset;
  let centralSize = 0;
  for (const entry of prepared) {
    centralSize += 46 + entry.nameBytes.length;
  }
  const total = centralOffset + centralSize + 22;
  const output = new Uint8Array(total);
  const view = new DataView(output.buffer);
  let cursor = 0;
  for (const entry of prepared) {
    writeU32(view, cursor, LOCAL_SIGNATURE);
    writeU16(view, cursor + 4, VERSION_NEEDED);
    writeU16(view, cursor + 6, FLAG_UTF8);
    writeU16(view, cursor + 8, 0);
    writeU16(view, cursor + 10, DOS_TIME);
    writeU16(view, cursor + 12, DOS_DATE);
    writeU32(view, cursor + 14, entry.crc);
    writeU32(view, cursor + 18, entry.bytes.length);
    writeU32(view, cursor + 22, entry.bytes.length);
    writeU16(view, cursor + 26, entry.nameBytes.length);
    writeU16(view, cursor + 28, 0);
    output.set(entry.nameBytes, cursor + 30);
    output.set(entry.bytes, cursor + 30 + entry.nameBytes.length);
    cursor += 30 + entry.nameBytes.length + entry.bytes.length;
  }
  for (const entry of prepared) {
    writeU32(view, cursor, CENTRAL_SIGNATURE);
    writeU16(view, cursor + 4, VERSION_NEEDED);
    writeU16(view, cursor + 6, VERSION_NEEDED);
    writeU16(view, cursor + 8, FLAG_UTF8);
    writeU16(view, cursor + 10, 0);
    writeU16(view, cursor + 12, DOS_TIME);
    writeU16(view, cursor + 14, DOS_DATE);
    writeU32(view, cursor + 16, entry.crc);
    writeU32(view, cursor + 20, entry.bytes.length);
    writeU32(view, cursor + 24, entry.bytes.length);
    writeU16(view, cursor + 28, entry.nameBytes.length);
    writeU16(view, cursor + 30, 0);
    writeU16(view, cursor + 32, 0);
    writeU16(view, cursor + 34, 0);
    writeU16(view, cursor + 36, 0);
    writeU32(view, cursor + 38, 0);
    writeU32(view, cursor + 42, entry.offset);
    output.set(entry.nameBytes, cursor + 46);
    cursor += 46 + entry.nameBytes.length;
  }
  writeU32(view, cursor, END_SIGNATURE);
  writeU16(view, cursor + 4, 0);
  writeU16(view, cursor + 6, 0);
  writeU16(view, cursor + 8, prepared.length);
  writeU16(view, cursor + 10, prepared.length);
  writeU32(view, cursor + 12, centralSize);
  writeU32(view, cursor + 16, centralOffset);
  writeU16(view, cursor + 20, 0);
  return output;
}

export function readStoreZip(bytes, { maxFiles = 256, maxTotalBytes = 8 * 1024 * 1024 } = {}) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('invalid_archive');
  if (bytes.length < 22) throw new TypeError('invalid_archive');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const minimum = Math.max(0, bytes.length - 22 - 65535);
  for (let position = bytes.length - 22; position >= minimum; position -= 1) {
    if (view.getUint32(position, true) === END_SIGNATURE &&
      position + 22 + view.getUint16(position + 20, true) === bytes.length) {
      end = position;
      break;
    }
  }
  if (end < 0) throw new TypeError('invalid_archive');
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) {
    throw new TypeError('invalid_archive');
  }
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  const centralOffset = view.getUint32(end + 16, true);
  if (view.getUint16(end + 8, true) !== count || count === 0 || count > maxFiles ||
    centralOffset + centralSize !== end) {
    throw new TypeError('invalid_archive');
  }
  const entries = [];
  const seen = new Set();
  let cursor = centralOffset;
  let declaredTotal = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
      throw new TypeError('invalid_archive');
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const packed = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > end || extraLength !== 0 || commentLength !== 0 || method !== 0 ||
      (flags & ~FLAG_UTF8) !== 0 || packed !== size) {
      throw new TypeError('invalid_archive');
    }
    let path;
    try {
      path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
      assertZipPath(path);
    } catch {
      throw new TypeError('invalid_archive');
    }
    if (seen.has(path)) throw new TypeError('invalid_archive');
    seen.add(path);
    if (declaredTotal + size > maxTotalBytes) throw new TypeError('archive_too_large');
    declaredTotal += size;
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      throw new TypeError('invalid_archive');
    }
    if (view.getUint16(localOffset + 6, true) !== flags ||
      view.getUint16(localOffset + 8, true) !== method ||
      view.getUint32(localOffset + 14, true) !== crc ||
      view.getUint32(localOffset + 18, true) !== size ||
      view.getUint32(localOffset + 22, true) !== size ||
      view.getUint16(localOffset + 26, true) !== nameLength ||
      view.getUint16(localOffset + 28, true) !== 0) {
      throw new TypeError('invalid_archive');
    }
    const dataStart = localOffset + 30 + nameLength;
    if (dataStart + size > centralOffset) throw new TypeError('invalid_archive');
    for (let offset = 0; offset < nameLength; offset += 1) {
      if (bytes[localOffset + 30 + offset] !== bytes[cursor + 46 + offset]) {
        throw new TypeError('invalid_archive');
      }
    }
    const data = bytes.slice(dataStart, dataStart + size);
    if (crc32Bytes(data) !== crc) throw new TypeError('invalid_archive');
    entries.push(Object.freeze({ path, bytes: data }));
    cursor = next;
  }
  if (cursor !== end) throw new TypeError('invalid_archive');
  return Object.freeze(entries.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}
