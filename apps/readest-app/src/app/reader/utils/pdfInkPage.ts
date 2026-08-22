interface PdfInkPageCandidates {
  lastKnownPage?: number | null;
  fixedLayoutIndex?: number;
  primaryIndex?: number;
}

export const resolvePdfInkPage = ({
  lastKnownPage,
  fixedLayoutIndex,
  primaryIndex,
}: PdfInkPageCandidates): number | null => {
  for (const candidate of [lastKnownPage, fixedLayoutIndex, primaryIndex]) {
    if (candidate != null && Number.isInteger(candidate) && candidate >= 0) return candidate;
  }
  return null;
};
