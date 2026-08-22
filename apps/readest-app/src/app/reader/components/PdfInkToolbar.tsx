import clsx from 'clsx';
import { MdBrush, MdClose, MdDeleteSweep, MdRedo, MdUndo } from 'react-icons/md';
import { PiEraser } from 'react-icons/pi';

import type { InkTool } from '@/types/ink';

interface PdfInkToolbarProps {
  enabled: boolean;
  tool: InkTool;
  color: string;
  width: number;
  canUndo: boolean;
  canRedo: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onToolChange: (tool: InkTool) => void;
  onColorChange: (color: string) => void;
  onWidthChange: (width: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearPage: () => void;
}

const toolButtonClass = (active = false) =>
  clsx('btn btn-ghost h-8 min-h-8 w-8 p-0', active && 'bg-base-300');

const PdfInkToolbar = ({
  enabled,
  tool,
  color,
  width,
  canUndo,
  canRedo,
  onEnabledChange,
  onToolChange,
  onColorChange,
  onWidthChange,
  onUndo,
  onRedo,
  onClearPage,
}: PdfInkToolbarProps) => {
  if (!enabled) return null;

  return (
    <div
      role='toolbar'
      aria-label='PDF drawing tools'
      className='bg-base-100/95 pointer-events-auto absolute left-1/2 top-14 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg px-2 py-1 shadow-md'
    >
      <button
        type='button'
        title='Pen'
        aria-label='Pen'
        className={toolButtonClass(tool === 'pen')}
        onClick={() => onToolChange('pen')}
      >
        <MdBrush size={18} />
      </button>
      <button
        type='button'
        title='Eraser'
        aria-label='Eraser'
        className={toolButtonClass(tool === 'eraser')}
        onClick={() => onToolChange('eraser')}
      >
        <PiEraser size={18} />
      </button>
      <input
        type='color'
        title='Pen color'
        aria-label='Pen color'
        className='h-7 w-8 cursor-pointer border-0 bg-transparent p-0'
        value={color}
        onChange={(event) => onColorChange(event.target.value)}
      />
      <input
        type='range'
        title={`Pen width: ${width}px`}
        aria-label='Pen width'
        className='range range-xs w-20'
        min={1}
        max={12}
        step={1}
        value={width}
        onChange={(event) => onWidthChange(Number(event.target.value))}
      />
      <button
        type='button'
        title='Undo (Ctrl+Z)'
        aria-label='Undo'
        className={toolButtonClass()}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <MdUndo size={18} />
      </button>
      <button
        type='button'
        title='Redo (Ctrl+Y)'
        aria-label='Redo'
        className={toolButtonClass()}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <MdRedo size={18} />
      </button>
      <button
        type='button'
        title='Clear current page'
        aria-label='Clear current page'
        className={toolButtonClass()}
        onClick={onClearPage}
      >
        <MdDeleteSweep size={18} />
      </button>
      <button
        type='button'
        title='Close drawing tools'
        aria-label='Close drawing tools'
        className={toolButtonClass()}
        onClick={() => onEnabledChange(false)}
      >
        <MdClose size={18} />
      </button>
    </div>
  );
};

export default PdfInkToolbar;
