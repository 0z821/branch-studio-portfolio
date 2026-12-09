export function initialAssets(project) {
  const records = Object.values(project.results || {}).flatMap(r => (r.groups || []).flatMap(g => ['characters','scenes','items'].flatMap((key,i) => (g[key] || []).map(a => ({...a,type:['角色','场景','物品'][i],detail:a.description || ''})))));
  const seen = new Set();
  return records.filter(a => a.name && !seen.has(a.type+a.name) && seen.add(a.type+a.name)).map((a,i) => ({
    id:a.id || `asset-${i}`, name:a.name, type:a.type, detail:a.detail || '', parentId:null,
    candidates:[],
    selectedImage:'',
    links:project.nodes.filter(n => n.data.kind !== 'choice' && (n.data.content || '').includes(a.name)).map(n=>({nodeId:n.id,state:'根据正文提及匹配，状态待确认'})),
  }));
}
export function projectAssets(project) { return Array.isArray(project.assets) ? project.assets : initialAssets(project); }
export function selectedAssetImage(asset) { return asset.candidates?.find(c=>c.id===asset.selectedImage); }
