import { account, studyStore } from "../account/store";
import { useEffect, useState } from "react";
import { reasons, type ExamRecords } from "./exam";

const KEY = "jp203.exam-review.v1";

function readRecords(): ExamRecords {
  const records = JSON.parse(studyStore.getItem(KEY) ?? "{}") as ExamRecords;
  const clean: ExamRecords = {};
  for (const [id, row] of Object.entries(records)) {
    if (!row || !["right", "wrong", "marked"].includes(row.result)) continue;
    if (![0, 1, 2].includes(row.streak) || !Number.isSafeInteger(row.failures) || row.failures < 0) continue;
    if (row.reason && !Object.hasOwn(reasons, row.reason)) delete row.reason;
    clean[id] = row;
  }
  return clean;
}

export function useExamRecords() {
  const [records, setRecords] = useState<ExamRecords>(() => {
    try { return readRecords(); } catch { return {}; }
  });
  const [temporary, setTemporary] = useState(false);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (account) return;
      if (temporary || (event.key !== null && event.key !== KEY)) return;
      try { setRecords(readRecords()); } catch { setTemporary(true); }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [temporary]);

  function update(change: (next: ExamRecords) => void) {
    let next = { ...records };
    if (!temporary) {
      try { next = readRecords(); } catch { setTemporary(true); }
    }
    change(next);
    setRecords(next);
    try {
      studyStore.setItem(KEY, JSON.stringify(next));
      setTemporary(false);
    } catch { setTemporary(true); }
  }

  return { records, update, temporary };
}

export type ExamStore = ReturnType<typeof useExamRecords>;
