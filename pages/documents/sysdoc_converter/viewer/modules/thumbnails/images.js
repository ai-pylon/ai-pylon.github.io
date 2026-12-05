import {_rasterCache} from "./cache.js";

export const _canvasPool = [];

export function _acquireCanvas() { return _canvasPool.pop() || document.createElement('canvas'); }

export function _releaseCanvas(cv) { if (_canvasPool.length < 8) _canvasPool.push(cv); }

export let _thumbType = null;

export function _thumbMime() {
    if (_thumbType) return _thumbType;
    const cv = document.createElement('canvas'); cv.width = cv.height = 2;
    _thumbType = cv.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
    return _thumbType;
  }

export function _canvasToBlob(cv, type, quality) {
    return new Promise(resolve => {
      if (cv.toBlob) cv.toBlob(b => resolve(b), type, quality);
      else { // very old fallback: data-URI → Blob
        const uri = cv.toDataURL(type, quality); const bin = atob(uri.split(',')[1]);
        const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], {type}));
      }
    });
  }

export const XHTML_NS = 'http://www.w3.org/1999/xhtml';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function _shrinkImage(srcImg, maxW, type, quality) {
    const scale = Math.min(1, maxW / (srcImg.naturalWidth || maxW));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round((srcImg.naturalWidth || maxW) * scale));
    cv.height = Math.max(1, Math.round((srcImg.naturalHeight || maxW) * scale));
    cv.getContext('2d').drawImage(srcImg, 0, 0, cv.width, cv.height);
    return cv.toDataURL(type || 'image/jpeg', quality == null ? 0.72 : quality);
  }

export function _shrinkCached(srcImg, maxW, type, quality) {
    const key = (srcImg.currentSrc || srcImg.src || '') + '|' + maxW + '|' + (type || 'j');
    if (key.length < 200000) {   // only cache reasonably-sized keys
      const hit = _rasterCache.get(key);
      if (hit) return hit;
      const out = _shrinkImage(srcImg, maxW, type, quality);
      _rasterCache.set(key, out);
      return out;
    }
    return _shrinkImage(srcImg, maxW, type, quality);
  }
