export function clipSummary(data) {
 if (data.summary?.trim()) return data.summary.trim();
 return (data.content || '').split('\n').map(s=>s.trim()).filter(s=>s&&!s.startsWith('【')&&!/^\d+[-—]\d+/.test(s)).slice(0,2).join(' ').replace(/[△▲]/g,'').trim() || '待补充剧情概要';
}
export function playableVideo(value) {
 if(typeof value!=='string')return '';
 return /^(https?:\/\/|\/[^/])/.test(value.trim()) ? value.trim() : '';
}
