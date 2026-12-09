export async function request(path, method = "GET", body, headers) {
  const response = await fetch("/api/projects" + path, {
    method,
    headers: body ? { "Content-Type": "application/json", ...headers } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(
      new Error(result.message || result.error || result.code || "请求失败"),
      { status: response.status, result },
    );
  return result;
}

export async function streamRun(path, body, onEvent, signal) {
  const response = await fetch("/api/projects" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const failure = await response.json();
    throw new Error(failure.message || failure.error || "运行请求失败");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "",
    ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop();
      for (const frame of frames) {
        if (!frame.startsWith("data:")) continue;
        const event = JSON.parse(frame.slice(5));
        onEvent(event);
        if (event.type === "run_end") ended = true;
      }
    }
    if (!ended) throw new Error("连接已断开，正在恢复对话");
  } finally {
    reader.releaseLock();
  }
}
