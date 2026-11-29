/** Decide whether a stored assessment proves a breaking change with a consumer. */
export function decideMergeCheck(assessment, note) {
  if (!assessment) {
    return {
      success: true,
      message: note || 'These commits have not been analysed by Parallax; allowing the merge.',
    };
  }
  const finding = (assessment.findings ?? []).find(
    (item) => item.class === 'Verified' && item.compat === 'Breaking' && item.affectedDistinct > 0,
  );
  if (!finding)
    return { success: true, message: 'No proven breaking change with a consumer was found.' };
  return {
    success: false,
    message: `Parallax proved a breaking change at ${finding.endpoint} with ${finding.affectedDistinct} consumer${finding.affectedDistinct === 1 ? '' : 's'}.`,
  };
}
