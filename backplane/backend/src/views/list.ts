type Raw = Record<string, any>;

/** Sorts, pages and wraps list items the way the list endpoints always have (PaginatedResponse in shared/types.ts). */
export function paginate<T extends Raw>(items: T[], query: Raw, stats: Raw) {
  const { sort, order } = query;
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 50);
  if (sort) {
    items.sort((a, b) => {
      let x = a[sort]; let y = b[sort];
      if (typeof x === 'string') { x = x.toLowerCase(); y = String(y ?? '').toLowerCase(); }
      return order === 'desc' ? (y > x ? 1 : -1) : (x > y ? 1 : -1);
    });
  }
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize, totalPages: Math.ceil(items.length / pageSize), stats };
}

export const countBy = <T>(items: T[], key: (item: T) => string) =>
  items.reduce<Record<string, number>>((acc, item) => { const k = key(item); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
