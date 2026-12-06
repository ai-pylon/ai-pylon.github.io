// Key by the actual image AND its question/cues, so changed context is never reused.
export async function frameAnalysisKey(dataUrl, question) {
  const bytes = new TextEncoder().encode('video-frame-v1\n' + dataUrl + '\n' + question);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createFrameAnalysisCache({lookup, save, describe, limit = 32}) {
  const memory = new Map();
  return async function analyze({src, dataUrl, question, t}) {
    const key = await frameAnalysisKey(dataUrl, question);
    const id = src + '\n' + key;
    if (memory.has(id)) return {description: memory.get(id), cached: true};
    if (src) {
      try {
        const saved = await lookup({src, key});
        if (saved?.cached && saved.record?.description) {
          if (memory.size >= limit) memory.delete(memory.keys().next().value);
          memory.set(id, saved.record.description);
          return {description: saved.record.description, cached: true};
        }
      } catch (_error) { /* cache availability must not block analysis */ }
    }
    const result = await describe({data_url: dataUrl, question});
    if (!result?.ok || !result.description) throw new Error(result?.error || 'No image description returned');
    if (memory.size >= limit) memory.delete(memory.keys().next().value);
    memory.set(id, result.description);
    if (src && result.description.length <= 16000) {
      try { await save({src, key, description: result.description, t, confirm: true}); }
      catch (_error) { /* a read-only folder still gets an in-memory cache */ }
    }
    return {description: result.description, cached: false};
  };
}
