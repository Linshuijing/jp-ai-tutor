export function seededShuffle<T>(list: T[], seed: number): T[];

/** 返回原始下标数组（选项的展示顺序） */
export function optionOrder(id: string, count: number, seed: number): number[];

export function spreadByGroup(
  ids: string[],
  byId: Map<string, any> | Record<string, any>,
  keyOf?: (q: any) => string,
  seed?: number,
): string[];
