import clsx from 'clsx';
import { MdBrush } from 'react-icons/md';

import { useBookDataStore } from '@/store/bookDataStore';
import { usePdfInkStore } from '@/store/pdfInkStore';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';

const PdfInkToggler = ({ bookKey }: { bookKey: string }) => {
  const bookData = useBookDataStore((state) => state.getBookData(bookKey));
  const enabled = usePdfInkStore((state) => !!state.enabledBooks[bookKey]);
  const setEnabled = usePdfInkStore((state) => state.setEnabled);
  const iconSize18 = useResponsiveSize(18);

  if (bookData?.book?.format !== 'PDF') return null;

  return (
    <button
      type='button'
      title={enabled ? 'Disable PDF drawing' : 'Draw on PDF'}
      aria-label={enabled ? 'Disable PDF drawing' : 'Draw on PDF'}
      className={clsx(
        'btn btn-ghost h-8 min-h-8 w-8 p-0',
        enabled && 'bg-base-300/50 text-primary',
      )}
      onClick={() => setEnabled(bookKey, !enabled)}
    >
      <MdBrush size={iconSize18} />
    </button>
  );
};

export default PdfInkToggler;
