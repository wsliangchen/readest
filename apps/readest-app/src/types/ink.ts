export type InkTool = 'pen' | 'eraser';

export interface InkPoint {
  x: number;
  y: number;
}

export interface InkStroke {
  id: string;
  color: string;
  width: number;
  points: InkPoint[];
}

export interface InkHistoryEntry {
  page: number;
  before: InkStroke[];
  after: InkStroke[];
}
