// 编号只绑定屏幕正在展示的一轮。标题重复时优先取当前轮。
export function references(text, rounds, active, selected) {
  const found = [];
  const number = (s) => Number(s) || "零一二三四五六七八九十".indexOf(s);
  for (const match of text.matchAll(
    /(?:(上|前|第([一二三四五六七八九十]|\d+))轮的?)?(?:第([一二三]|\d+)(?:个|条|种|份|案)|方案\s*([一二三]|\d+))/g,
  )) {
    const [, which, round, index, plan] = match;
    const batch = round
      ? rounds[number(round) - 1]
      : which
        ? rounds[rounds.indexOf(active) - 1]
        : active;
    const idea = batch?.ideas[number(index ?? plan) - 1];
    if (!idea) throw new Error("找不到「" + match[0] + "」，请在左侧点选方案");
    found.push([match.index, idea.id]);
  }
  // 较长的衍生标题可能完整包含原案标题，只解析一个匹配区间一次。
  const titles = [active, ...rounds.slice().reverse()]
    .flatMap((r) => r?.ideas ?? [])
    .sort((a, b) => b.title.length - a.title.length);
  for (let at = 0; at < text.length; at++) {
    const match = titles.find((i) => text.startsWith(i.title, at));
    if (!match) continue;
    found.push([at, match.id]);
    at += match.title.length - 1;
  }
  if (!found.length) {
    if (
      active?.ideas.length > 1 &&
      /融合|合并|结合|混合/.test(text) &&
      (/全部|所有|都|[三3]个/.test(text) || (!selected.length && /这几|几个方案/.test(text)))
    )
      return active.ideas.map((i) => i.id);
    return selected;
  }
  const ids = [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, id]) => id))];
  if (ids.length === 1 && /融合|合并|结合|混合/.test(text)) return [...new Set([...selected, ...ids])];
  return ids;
}

export function wantsExploration(text) {
  if (/(?:不想|不要|别|不用|无需|取消|删除|去掉)[^，。！？]{0,10}(?:支线|分支|探索|衍生)/.test(text))
    return false;
  return /(?:加|写|设计|来|给|想|探索|衍生|发展|看看|做|开)[^，。！？]{0,12}(?:支线|剧情分支)|支线(?:方案|走向)|衍生剧情|有哪些发展|怎么发展|多[种样]发展|深度探索/.test(
    text,
  );
}
