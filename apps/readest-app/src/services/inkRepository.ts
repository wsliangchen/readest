import type { DatabaseRow, DatabaseService } from '@/types/database';
import type { InkStroke } from '@/types/ink';
import type { AppService } from '@/types/system';

const INK_DATABASE_PATH = 'ink.db';

interface InkPageRow extends DatabaseRow {
  strokes: string;
}

const repositories = new WeakMap<AppService, Promise<InkRepository>>();

const parseStrokes = (value: string): InkStroke[] => {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error('Invalid PDF ink data: strokes must be an array');
  }
  return parsed as InkStroke[];
};

export class InkRepository {
  constructor(private readonly db: DatabaseService) {}

  async loadPage(bookHash: string, page: number): Promise<InkStroke[]> {
    const rows = await this.db.select<InkPageRow>(
      'SELECT strokes FROM ink_pages WHERE book_hash = ? AND page = ?',
      [bookHash, page],
    );
    const row = rows[0];
    return row ? parseStrokes(row.strokes) : [];
  }

  async savePage(bookHash: string, page: number, strokes: InkStroke[]): Promise<void> {
    if (strokes.length === 0) {
      await this.db.execute('DELETE FROM ink_pages WHERE book_hash = ? AND page = ?', [
        bookHash,
        page,
      ]);
      return;
    }

    await this.db.execute(
      `INSERT INTO ink_pages (book_hash, page, strokes, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(book_hash, page) DO UPDATE SET
         strokes = excluded.strokes,
         updated_at = excluded.updated_at`,
      [bookHash, page, JSON.stringify(strokes), Date.now()],
    );
  }
}

export const getInkRepository = (appService: AppService): Promise<InkRepository> => {
  const existing = repositories.get(appService);
  if (existing) return existing;

  const opening = appService
    .openDatabase('ink', INK_DATABASE_PATH, 'Data')
    .then((db) => new InkRepository(db));
  repositories.set(appService, opening);
  return opening;
};
