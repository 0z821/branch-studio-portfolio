import { useEffect, useRef, useState } from "react";
import { request } from "./api.mjs";

// A blur sends the whole document. Serialize local writes and require the
// server revision on which this window's changes were based.
export function useDraft(projectId, kind, server, onError) {
  const saved = server[kind],
    savedTag = server.draftTags[kind];
  const [value, setValue] = useState(saved);
  const latest = useRef(saved),
    tag = useRef(savedTag),
    epoch = useRef(0),
    queue = useRef(Promise.resolve());
  useEffect(() => {
    epoch.current++;
    latest.current = saved;
    tag.current = savedTag;
    setValue(saved);
  }, [saved, savedTag]);
  function save(change) {
    const start = epoch.current,
      next = structuredClone(latest.current);
    change?.(next);
    latest.current = next;
    setValue(next);
    const written = queue.current.then(async () => {
      if (start !== epoch.current) throw Error("草稿已更新，请核对后再保存");
      try {
        const result = await request(
          "/" + encodeURIComponent(projectId) + "/" + kind,
          "PUT",
          next,
          { "If-Match": tag.current },
        );
        if (start !== epoch.current) throw Error("草稿已更新，请核对后再保存");
        tag.current = result.draftTag;
        if (latest.current === next) {
          latest.current = result[kind];
          setValue(result[kind]);
        }
      } catch (e) {
        if (start === epoch.current && e.result?.code === "draft_conflict") {
          epoch.current++;
          tag.current = e.result.draftTag;
          latest.current = e.result.current;
          setValue(e.result.current);
        }
        throw e;
      }
    });
    queue.current = written.catch(onError);
    return written;
  }
  return [value, save];
}
