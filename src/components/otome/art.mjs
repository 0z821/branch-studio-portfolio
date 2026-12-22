// Keep the sample cast out of other projects, including ones with matching node IDs.
const sampleScenes = {
  n1: "expert", n2: "gallery", n3: "whisper", n4: "press", n5: "ledger",
  n6: "office", n7: "noodles", n8: "camera", n9: "whisper", n10: "heroine",
  n11: "gallery", n12: "expert", n13: "press", n14: "heroine", n15: "harbor",
}
const sampleCards = {
  半只燕子: "swallow", 今晚不做记者: "press", 重返拍卖行: "gallery",
  敲两下就停: "swallow", 合照还缺一个人: "camera", 请留下工号: "gallery",
  借一只手: "swallow", 交换秘密: "secret", 赌一次头版: "camera",
  不许说没事: "press", 绕远一点: "harbor", 巷口的银头盔: "gallery",
  交换的燕子: "paper",
}
const motifs = ["quill", "key", "orbit"]
const nodeArt = { scene: "quill", choice: "key", branch: "key", merge: "orbit", ending: "rose" }

function sampleCard(title) {
  return Object.hasOwn(sampleCards, title) ? sampleCards[title] : null
}

export function ideaArt(idea, index = 0) {
  const image = idea.sample && sampleCard(idea.sample.at(-1))
  return `/otome/${image || motifs[index % motifs.length]}.webp`
}

export function sceneArt(projectId, node) {
  const scene = projectId === "otome-demo" &&
    (sampleCard(node?.data?.title) || sampleScenes[node?.id])
  return `/otome/${scene || nodeArt[node?.data?.kind] || "harbor"}.webp`
}

// A four-shot reference board for each scene, independent of any generated storyboard.
export function filmFrames(projectId, node, text) {
  const neutral = [...motifs, "rose"]
  if (projectId !== "otome-demo") return neutral
  // Only use conditional inserts when the selected arrival actually reveals them.
  const ledger = /第十七页|登记簿/.test(text)
  const boards = {
    n1: ["arrival", "inspection", "gloves", "fog"],
    n2: ["gallery", "heroine", "engraving", "expert"],
    n3: ["whisper", "engraving", "fog", "heroine"],
    n4: ["rider", "heroine", "harbor", "camera"],
    n5: ["archive", "ledger", "engraving", "expert"],
    n6: ["office", "report", text.includes("摩托车") ? "rider" : text.includes("库房") ? "archive" : "fog", ledger ? "ledger" : "expert"],
    n7: ["noodles", "camera", "press", text.includes("明信片") ? "postcard" : text.includes("燕子") ? "swallow" : "gallery"],
    n8: ["press", ledger ? "ledger" : "engraving", "camera", "recorder"],
    n9: ["archive", "whisper", ledger ? "ledger" : "fog", "harbor"],
    n10: ["report", "heroine", "fog", "gallery"],
    n11: ["gallery", "fog", text.includes("顾衍") ? "expert" : text.includes("陆星野") ? "press" : "heroine", "gavel"],
    n12: ["stage", "expert", ledger ? "ledger" : "report", "gloves"],
    n13: ["press", "camera", "gavel", "rider"],
    n14: ["stage", "ledger", "gavel", "postcard"],
    n15: ["gavel", "heroine", "engraving", "harbor"],
  }
  const card = sampleCard(node.data.title)
  if (card) return [card, "rider", "heroine", card === "harbor" ? "camera" : "harbor"]
  return boards[node.id] ?? neutral
}
